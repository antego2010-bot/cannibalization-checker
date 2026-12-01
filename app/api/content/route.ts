import { fetchText, FetchError } from "@/lib/http";
import { parseHtml } from "@/lib/parse";
import { json, fail, body, isMock } from "@/lib/api";

export const runtime = "nodejs";
export const maxDuration = 30;

// Content check: reads a live page or a link-shared Google Doc and returns its title, headings and body text.
// Drafts pasted or uploaded in the page never come here: they're read in the browser.
type Out = { source: string; url: string; title: string; description: string; published: string; headings: { level: number; text: string }[]; body: string; words: number };

function shape(html: string, url: string, source: string): Out {
  const p = parseHtml(html, url);
  const headings = p.blocks.filter(b => /^h[1-4]$/.test(b.k)).map(b => ({ level: Number(b.k[1]), text: b.text })).slice(0, 120);
  const body = p.blocks.filter(b => !/^h/.test(b.k) && b.text).map(b => b.text).join("\n").slice(0, 300_000);
  const h1 = headings.find(h => h.level === 1);
  return { source, url, title: (h1 && h1.text) || p.title, description: p.description, published: p.published, headings, body, words: p.words };
}

export async function POST(req: Request) {
  try {
    const { url, doc } = await body<{ url?: string; doc?: string }>(req);
    if (isMock()) {
      const html = `<html><head><title>Mock page</title></head><body><article><h1>How to fix keyword cannibalization</h1><p>Keyword cannibalization happens when several pages target the same query.</p><h2>What is link building</h2><p>Link building earns backlinks and internal links help too.</p></article></body></html>`;
      return json(shape(html, url || "https://example.com/mock", doc ? "Google Doc" : "Live URL"));
    }
    // Same light gate as site indexing: requests come from people using the tool with their own key.
    if (!req.headers.get("x-moz-token")) return json({ error: { message: "Add your Moz API token in Settings first.", code: "no_token" } }, 401);

    if (doc) {
      const id = String(doc).trim();
      if (!/^[a-zA-Z0-9_-]{20,}$/.test(id)) return json({ error: { message: "That doesn't look like a Google Doc link.", code: "bad_doc" } }, 400);
      const exportUrl = `https://docs.google.com/document/d/${id}/export?format=html`;
      let r;
      try { r = await fetchText(exportUrl, { timeoutMs: 20000, maxBytes: 8_000_000 }); }
      catch (e) {
        const st = e instanceof FetchError ? e.status : 0;
        if (st === 401 || st === 403 || st === 404) return json({ error: { message: "Google wouldn't share that Doc. In the Doc, click Share → General access → \"Anyone with the link\" (Viewer), then try again. Or download it as .docx and use Upload.", code: "doc_private" } }, 403);
        throw e;
      }
      if (/accounts\.google\.com|ServiceLogin/i.test(r.url) || !/html/i.test(r.contentType)) {
        return json({ error: { message: "That Doc isn't shared publicly. In the Doc, click Share → General access → \"Anyone with the link\" (Viewer), then try again. Or download it as .docx and use Upload.", code: "doc_private" } }, 403);
      }
      const out = shape(r.text, `https://docs.google.com/document/d/${id}`, "Google Doc");
      return json(out);
    }

    if (url) {
      let target = String(url).trim();
      if (!/^https?:\/\//i.test(target)) target = "https://" + target;
      const r = await fetchText(target, { timeoutMs: 15000, maxBytes: 5_000_000 });
      if (!/html|xml/i.test(r.contentType)) return json({ error: { message: "That URL isn't a web page (it returned " + (r.contentType || "an unknown type") + "). For a PDF or Word file, download it and use Upload.", code: "not_html" } }, 400);
      return json(shape(r.text, r.url, "Live URL"));
    }
    return json({ error: { message: "Send a url or a doc.", code: "bad_request" } }, 400);
  } catch (e) {
    if (e instanceof FetchError) return json({ error: { message: e.message + ". The site may block automated requests: paste the page text or upload it instead.", code: "fetch_failed" } }, 502);
    return fail(e);
  }
}
