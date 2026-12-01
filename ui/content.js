// ---------- CONTENT CHECK (Vercel) ----------
// Live URLs and Google Docs are read by this app's server (/api/content); pasted text and uploads are read in the browser.
const LIBS = {
  mammoth: "https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js",
  pdf: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js",
  pdfWorker: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js",
};
const CC = { src: "url", last: null, file: null, checks: [], showAllKw: false, busy: false };
const libLoads = new Map();
function loadLib(src) {
  if (!libLoads.has(src)) libLoads.set(src, new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = src; s.async = true;
    s.onload = ok; s.onerror = () => { libLoads.delete(src); no(new Error("The file reader didn't load. Check your connection and try again, or paste the text instead.")); };
    document.body.appendChild(s);
  }));
  return libLoads.get(src);
}
const seq = (s) => " " + String(s || "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean).map(stem).join(" ") + " ";
const words = (s) => String(s || "").trim().split(/\s+/).filter(Boolean).length;
function countOcc(hay, needle) { let n = 0, i = hay.indexOf(needle); while (i !== -1 && n < 50) { n++; i = hay.indexOf(needle, i + needle.length - 1); } return n; }

// ----- turning sources into {title, headings, body} -----
function fromHtml(html, label, source) {
  const d = new DOMParser().parseFromString(html, "text/html");
  d.querySelectorAll("script,style,noscript,nav,footer,aside,form,svg").forEach(n => n.remove());
  const hs = [...d.querySelectorAll("h1,h2,h3,h4")].map(h => ({ level: Number(h.tagName[1]), text: h.textContent.replace(/\s+/g, " ").trim() })).filter(h => h.text).slice(0, 80);
  const blocks = [...d.body.querySelectorAll("p,li,h1,h2,h3,h4,h5,h6,td,th,blockquote,pre")].filter(n => !n.querySelector("p,li")).map(n => n.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);
  const body = blocks.length ? blocks.join("\n") : d.body.textContent.replace(/\s+/g, " ").trim();
  const firstP = blocks.find(b => b.length < 150) || "";
  const title = (hs.find(h => h.level === 1) || {}).text || (d.title || "").trim() || (hs[0] || {}).text || firstP;
  return { source, label, title, headings: hs, body };
}
function fromText(raw, label, source) {
  const lines = String(raw || "").replace(/\r/g, "").split("\n");
  let hs = [];
  for (const L of lines) { const m = L.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/); if (m) hs.push({ level: Math.min(4, m[1].length), text: m[2].replace(/[*_`\[\]]/g, "").trim() }); }
  if (!hs.length) {
    // No markdown markers: treat short stand-alone lines without end punctuation as headings.
    lines.forEach((L, i) => {
      const t = L.trim(), prev = (lines[i - 1] || "").trim();
      if (t && t.length <= 100 && words(t) >= 2 && !/[.,;:!?)"”]$/.test(t) && !/^([-*•]|\d+[.)])\s/.test(t) && (!prev || /[.!?:"”)]$/.test(prev)) && i < lines.length - 1) hs.push({ level: 2, text: t, guessed: true });
    });
    hs = hs.slice(0, 60);
  }
  const firstLine = (lines.find(l => l.trim()) || "").replace(/^#+\s*/, "").trim();
  const title = (hs.find(h => h.level === 1) || {}).text || (firstLine.length <= 150 ? firstLine : "");
  if (hs.length && hs[0].guessed && hs[0].text === title) hs[0].level = 1;
  const body = lines.map(l => l.replace(/^\s{0,3}#{1,6}\s+/, "").replace(/[*_`]/g, "")).join("\n");
  return { source, label, title, headings: hs, body };
}
async function readUpload(f) {
  const ext = (f.name.split(".").pop() || "").toLowerCase();
  if (f.size > 20e6) throw new Error("That file is over 20 MB. Upload a smaller export, or paste the text.");
  if (ext === "docx") {
    await loadLib(LIBS.mammoth);
    const r = await window.mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() }, { styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => p:fresh"] });
    return fromHtml(r.value, f.name, "Upload");
  }
  if (ext === "pdf") {
    await loadLib(LIBS.pdf);
    const lib = window.pdfjsLib; lib.GlobalWorkerOptions.workerSrc = LIBS.pdfWorker;
    const doc = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
    const parts = [];
    for (let p = 1; p <= Math.min(doc.numPages, 80); p++) {
      const tc = await (await doc.getPage(p)).getTextContent();
      parts.push(tc.items.map(i => i.str + (i.hasEOL ? "\n" : " ")).join(""));
    }
    return fromText(parts.join("\n\n"), f.name, "Upload");
  }
  if (ext === "html" || ext === "htm") return fromHtml(await f.text(), f.name, "Upload");
  if (["txt", "md", "markdown"].includes(ext)) return fromText(await f.text(), f.name, "Upload");
  if (ext === "doc") throw new Error("Old .doc files can't be read here. Save it as .docx, or put it in Google Drive and use the Google Doc option.");
  throw new Error("Upload a .docx, .pdf, .txt, .md or .html file.");
}
function driveId(s) {
  const t = String(s || "").trim();
  const m = t.match(/\/d\/([a-zA-Z0-9_-]{20,})/) || t.match(/[?&]id=([a-zA-Z0-9_-]{20,})/) || t.match(/^([a-zA-Z0-9_-]{25,})$/);
  return m ? m[1] : null;
}
const fromServer = (d) => ({ source: d.source, label: d.url, title: d.title || "", headings: Array.isArray(d.headings) ? d.headings : [], body: d.body || "", link: d.source === "Google Doc" ? d.url : "" });
async function readDoc(raw) {
  const id = driveId(raw);
  if (!id) throw new Error("That doesn't look like a Google Doc link. Copy it from the Doc's address bar or Share button.");
  if (/drive\.google\.com\/file\//.test(raw)) throw new Error("That's a Drive file, not a Google Doc. Download it and use Upload instead.");
  return fromServer(await api("content", { doc: id }));
}
// Finds the library row for a URL on the user's own site (ignores www, trailing slash and case).
function ownUrl(u) {
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (!siteDomain() || host !== siteDomain()) return null;
  const path = u.pathname.replace(/\/+$/, "") || "";
  for (const h of [u.hostname, host, "www." + host]) { const k = norm(`https://${h}${path}`); const r = invFor(k); if (r) return norm(r["URL"]); }
  return norm(`https://${u.hostname}${path}`);
}
function invFor(u) {
  if (!u) return null;
  if (S.invByUrl.has(u)) return S.invByUrl.get(u);
  if (!S.invLower || S.invLowerFor !== S.loadedAt) { S.invLower = new Map(S.inv.map(r => [norm(r["URL"]).toLowerCase(), r])); S.invLowerFor = S.loadedAt; }
  return S.invLower.get(u.toLowerCase()) || null;
}

// ----- analysis -----
function ccPrep() {
  if (!S.kwByKey || S.kwByKeyFor !== S.loadedAt) {
    tcIndex = null;
    S.kwByKey = new Map(S.kwGroups.map(g => [g.keyword.toLowerCase(), g]));
    S.libSeq = S.libRows.map(r => { const k = String(r["Keyword"] || "").trim(); return { r, k, ks: seq(k), kt: toks(k), stems: seq(k).trim().split(" ") }; }).filter(x => x.k && x.k.includes(" ") && x.kt.length);
    S.kuByUrl = new Map(); (S.ku || []).forEach(r => { const u = norm(r["URL"]); if (!S.kuByUrl.has(u)) S.kuByUrl.set(u, []); S.kuByUrl.get(u).push(r); });
    S.kwByKeyFor = S.loadedAt;
  }
  if (!tcIndex) buildIndex();
}
// "Shared query" = this page and another rank for the same keyword within 5 positions of each other.
const WHERE_W = { "Title": 5, "Heading": 3, "Shared query": 3, "Heading (reworded)": 2 };
function riskOf(p) {
  const strong = p.kws.some(k => WHERE_W[k.where] >= 3 && k.pos != null && k.pos <= 10);
  if (strong || p.topic >= 0.75 || (p.kws.length >= 5 && p.kws.some(k => WHERE_W[k.where]))) return "High";
  if (p.kws.some(k => WHERE_W[k.where]) || p.kws.length >= 3 || p.topic >= 0.45) return "Medium";
  return "Low";
}
const RISK_RANK = { High: 0, Medium: 1, Low: 2 };
function topicScores(q, selfUrl) {
  const out = new Map(); if (!q.length) return out;
  for (const d of tcIndex.docs) { const u = norm(d.r["URL"]); if (u === selfUrl) continue; const s = scorePage(q, d); if (s >= 0.45) out.set(u, s); }
  return out;
}
function finishPages(pages, topic, selfUrl) {
  for (const [u] of topic) { if (!pages.has(u)) pages.set(u, { url: u, kws: [], score: 0 }); }
  return [...pages.values()].filter(p => p.url && p.url !== selfUrl).map(p => {
    p.inv = invFor(p.url) || {}; p.topic = topic.get(p.url) || 0;
    p.score += p.topic * 6; p.risk = riskOf(p);
    p.kws.sort((a, b) => (WHERE_W[b.where] || 0) - (WHERE_W[a.where] || 0) || (b.vol || 0) - (a.vol || 0));
    return p;
  }).sort((a, b) => RISK_RANK[a.risk] - RISK_RANK[b.risk] || b.score - a.score).slice(0, 15);
}
const pageOf = (pages, url) => { if (!pages.has(url)) pages.set(url, { url, kws: [], score: 0 }); return pages.get(url); };
// Keywords the URL itself ranks for, and which other pages rank for the same ones.
function addSelfQueries(u, kws, pages) {
  const qs = new Map();
  for (const r of S.libRows) if (norm(r["Top URL"]) === u) qs.set(String(r["Keyword"]).toLowerCase(), { k: r["Keyword"], vol: num(r["Search volume"]) || 0, pos: num(r["Top URL position"]), cann: r["Cannibalized?"] === "Yes", sev: r["Severity"] || "" });
  for (const r of (S.kuByUrl.get(u) || [])) { const key = String(r["Keyword"]).toLowerCase(); if (!qs.has(key)) qs.set(key, { k: r["Keyword"], vol: num(r["Search volume"]) || 0, pos: num(r["Position"]), cann: true, sev: r["Severity"] || "" }); }
  const byKey = new Map(kws.map(k => [k.k.toLowerCase(), k]));
  for (const [key, q] of qs) {
    const g = S.kwByKey.get(key);
    const others = g ? g.urls.filter(x => x.url !== u).map(x => ({ url: x.url, pos: x.pos })) : [];
    const have = byKey.get(key);
    if (have) { have.selfPos = q.pos; }
    else kws.push({ k: q.k, vol: q.vol, where: "Ranks here", count: 0, selfPos: q.pos, owners: others, cann: q.cann || others.length > 0, sev: q.sev, w: others.length ? 2 : 0 });
    for (const o of others) {
      const p = pageOf(pages, o.url);
      if (p.kws.some(x => x.k.toLowerCase() === key)) { p.kws.find(x => x.k.toLowerCase() === key).selfPos = q.pos; continue; }
      const close = o.pos != null && q.pos != null && Math.abs(o.pos - q.pos) <= 5;
      p.kws.push({ k: q.k, where: close ? "Shared query" : "Shared query (far apart)", count: 0, pos: o.pos, vol: q.vol, selfPos: q.pos });
      p.score += (close ? 3 : 1) * (1 + Math.log10(1 + q.vol) / 2);
    }
  }
  return qs.size;
}
function analyzeContent(c, selfUrl) {
  ccPrep();
  const titleSeq = seq(c.title), headSeqs = c.headings.map(h => seq(h.text)), bodySeq = seq(c.body + "\n" + c.title);
  const present = new Set(bodySeq.trim().split(" "));
  const headSets = [c.title, ...c.headings.map(h => h.text)].map(t => new Set(toks(t)));
  const kws = [], pages = new Map();
  for (const x of S.libSeq) {
    if (!x.stems.every(t => present.has(t))) continue;
    let where = "";
    if (titleSeq.includes(x.ks)) where = "Title";
    else if (headSeqs.some(h => h.includes(x.ks))) where = "Heading";
    const count = countOcc(bodySeq, x.ks);
    if (!where && x.kt.length >= 2 && headSets.some(s => x.kt.every(t => s.has(t)))) where = "Heading (reworded)";
    if (!where && !count) continue;
    const r = x.r, vol = num(r["Search volume"]) || 0;
    const g = S.kwByKey.get(x.k.toLowerCase());
    const owners = g ? g.urls.map(u => ({ url: u.url, pos: u.pos })) : [{ url: norm(r["Top URL"]), pos: num(r["Top URL position"]) }];
    const others = owners.filter(o => o.url && o.url !== selfUrl);
    const selfPos = selfUrl ? (owners.find(o => o.url === selfUrl) || {}).pos : undefined;
    if (!others.length) continue;
    const w = (WHERE_W[where] || 0) + Math.min(count, 4) * 0.6;
    kws.push({ k: x.k, vol, where, count, owners: others, selfPos, cann: r["Cannibalized?"] === "Yes", sev: r["Severity"] || "", w });
    for (const o of others) {
      const posF = o.pos == null ? 1 : o.pos <= 3 ? 1.5 : o.pos <= 10 ? 1.25 : 1;
      const p = pageOf(pages, o.url); p.kws.push({ k: x.k, where, count, pos: o.pos, vol, selfPos }); p.score += w * posF * (1 + Math.log10(1 + vol) / 2);
    }
  }
  const nq = selfUrl ? addSelfQueries(selfUrl, kws, pages) : 0;
  kws.sort((a, b) => b.w - a.w || b.vol - a.vol);
  const q = [...new Set(toks(c.title || (c.headings[0] || {}).text || ""))];
  const out = { mode: "content", content: c, selfUrl, nq, kws, pages: finishPages(pages, topicScores(q, selfUrl), selfUrl) };
  out.verdict = contentVerdict(out);
  return out;
}
// Library-only check for a URL on the user's site when the page itself couldn't be fetched.
function analyzeUrl(u, why) {
  ccPrep();
  const inv = invFor(u);
  const kws = [], pages = new Map();
  const nq = addSelfQueries(u, kws, pages);
  kws.sort((a, b) => b.owners.length - a.owners.length || b.vol - a.vol);
  const c = { source: "Live URL (library data only)", label: u, title: inv ? (inv["Page title"] || short(u)) : short(u), headings: [], body: "", inv, why };
  const q = [...new Set(toks([inv && inv["Page title"], inv && inv["Primary topic"], inv && inv["Target keyword"]].filter(Boolean).join(" ") || short(u)))];
  const out = { mode: "url", content: c, selfUrl: u, nq, kws, pages: finishPages(pages, topicScores(q, u), u) };
  out.verdict = urlVerdict(out);
  return out;
}
function contentVerdict(res) {
  const top = res.pages[0];
  const lead = res.kws.find(k => WHERE_W[k.where]);
  if (top && top.risk === "High") {
    const k = top.kws.find(x => WHERE_W[x.where]) || top.kws[0];
    let text;
    if (!k) text = `${top.url} covers this topic closely (${Math.round(top.topic * 100)}% match). Update it, or take a clearly different angle and link to it.`;
    else if (k.where === "Shared query") text = `This page and ${top.url} both rank for "${k.k}" (#${fmt(k.selfPos)} vs #${fmt(k.pos)}, ${fmt(k.vol)} searches/mo). Decide which page should own it, then de-optimize or merge the other.`;
    else text = `Your ${k.where === "Title" ? "title targets" : "headings target"} "${k.k}", which ${top.url} already ranks #${fmt(k.pos)} for (${fmt(k.vol)} searches/mo). Refresh that page instead, or rework this piece around a different primary keyword and link to it.`;
    return { cls: "v-exists", label: "High risk", title: `Likely to compete with ${short(top.url)}`, text };
  }
  if (top && top.risk === "Medium") return { cls: "v-partial", label: "Some overlap", title: "Overlaps existing pages: differentiate", text: `${lead && lead.owners[0] ? `"${lead.k}" appears in your ${lead.where === "Ranks here" ? "rankings" : lead.where.toLowerCase()} and already ranks for ${short(lead.owners[0].url)}. ` : ""}Keep this piece on its own primary keyword, avoid the other pages' main keywords in the title and H2s, and link to them.` };
  if (res.kws.length) return { cls: "v-gap", label: "Low risk", title: "Only passing mentions of ranking keywords", text: "Keywords your site ranks for appear in the body, but not in the title or headings. That's normal supporting coverage. Link those mentions to the ranking pages." };
  return { cls: "v-gap", label: "No conflicts", title: "No ranking keyword conflicts found", text: `Nothing in this content matches a keyword ${siteDomain()} already ranks for, and no page covers the topic closely. Looks safe to publish.` };
}
function urlVerdict(res) {
  const c = res.content;
  if (!c.inv && !res.kws.length) return { cls: "v-partial", label: "Not in library", title: "Couldn't read this page, and it isn't in your library", text: (c.why ? c.why + " " : "") + "Paste the page text or upload it to check its content instead." };
  const shared = res.kws.filter(k => k.owners.length);
  const top = res.pages[0];
  if (top && top.risk === "High") return { cls: "v-exists", label: "Cannibalized", title: `Competes with ${short(top.url)}`, text: `${shared.length} of this page's ${res.kws.length} ranking queries also rank another of your URLs${shared[0] ? `, including "${shared[0].k}" (${fmt(shared[0].vol)} searches/mo)` : ""}.` };
  if (shared.length || (top && top.risk === "Medium")) return { cls: "v-partial", label: "Some overlap", title: `${shared.length} shared ranking quer${shared.length === 1 ? "y" : "ies"}`, text: shared.length ? `Other pages also rank for ${shared.slice(0, 3).map(k => `"${k.k}"`).join(", ")}. Check whether they serve a different intent; if not, consolidate or de-optimize the weaker page.` : `${short(top.url)} covers a similar topic but doesn't share ranking queries yet. Keep their focus distinct and link between them.` };
  return { cls: "v-gap", label: "No conflicts", title: "No other page shares its queries", text: res.kws.length ? `This page ranks for ${res.kws.length} quer${res.kws.length === 1 ? "y" : "ies"} in the library and no other URL ranks for the same ones.` : "The library has this page but no ranking queries for it, so there's no keyword overlap to report." };
}

// ----- rendering -----
const whereLabel = (k) => k.where === "Ranks here" ? `This page ranks #${fmt(k.selfPos)}` : /^Shared query/.test(k.where) ? `they #${fmt(k.pos)} · this page #${fmt(k.selfPos)}` : `${k.where || "Body ×" + k.count} · they rank #${fmt(k.pos)}`;
function ccRender(res) {
  CC.last = res; CC.showAllKw = false;
  $("cc-ask").disabled = !res || !SAMPLE;
  if (!res) return;
  const c = res.content, v = res.verdict;
  $("cc-verdicts").innerHTML = `<div class="verdict ${v.cls}"><span class="label">Library match · ${esc(v.label)}</span><h2>${esc(v.title)}</h2><div>${linkify(v.text)}</div></div><div id="cc-claude" style="margin-top:10px"></div>`;
  const inv = c.inv || (res.selfUrl ? invFor(res.selfUrl) : null);
  const textRead = res.mode === "content";
  $("cc-readmeta").textContent = c.source + (textRead ? ` · ${words(c.body).toLocaleString()} words` : "");
  const hs = c.headings.slice(0, 40);
  const where = c.link ? `<a href="${esc(c.link)}" target="_blank" rel="noopener">${esc(c.label)}</a>` : (safeUrl(c.label) ? link(c.label, c.label) : esc(c.label));
  $("cc-read").innerHTML = `<div class="read">
    <div><b>${esc(c.title || "(no title found)")}</b><div class="small muted">${where}${res.selfUrl && c.source !== "Live URL" && res.mode === "content" ? ` · updating ${link(res.selfUrl)}` : ""}</div></div>
    ${inv ? `<div class="small muted">${[inv["Section"], inv["Topic cluster"], inv["Primary topic"] && "Topic: " + inv["Primary topic"], inv["Target keyword"] && "Target: " + inv["Target keyword"], inv["Ranking status"]].filter(Boolean).map(esc).join(" · ")}${num(inv["Clicks (3 mo)"]) != null ? ` · ${fmtS(num(inv["Clicks (3 mo)"]))} clicks` : ""}</div>` : ""}
    ${res.selfUrl && res.nq ? `<div class="small muted">Includes the ${res.nq.toLocaleString()} quer${res.nq === 1 ? "y" : "ies"} this URL ranks for.</div>` : ""}
    ${c.why ? `<div class="small" style="color:var(--warn)">${esc(c.why)} Showing library data for this URL only.</div>` : ""}
    ${hs.length ? `<ol>${hs.map(h => `<li class="l${h.level}"><span class="lv">H${h.level}</span>${esc(h.text)}</li>`).join("")}</ol>${c.headings.length > hs.length ? `<span class="small muted">+${c.headings.length - hs.length} more headings</span>` : ""}` : (textRead ? '<span class="small muted">No headings found. Only the title and body text were matched.</span>' : "")}
    ${textRead && words(c.body) < 60 ? '<span class="small" style="color:var(--warn)">Very little text was read. If this is wrong, paste the text instead.</span>' : ""}
  </div>`;
  $("cc-pcount").textContent = res.pages.length ? `${res.pages.length} shown` : "";
  $("cc-pages").innerHTML = res.pages.length ? res.pages.map(p => {
    const i = p.inv, ks = p.kws.slice(0, 8);
    const meta = [i["Target keyword"] && "Target: " + i["Target keyword"], i["Ranking status"]].filter(Boolean).map(esc).join(" · ") + (num(i["Clicks (3 mo)"]) != null ? ` · ${fmtS(num(i["Clicks (3 mo)"]))} clicks` : "");
    return `<div class="match${p.risk === "Low" ? " dim" : ""}"><div class="url-cell" style="max-width:none"><span class="t">${esc(i["Page title"] || short(p.url))}</span><span class="u">${link(p.url)}${i["Section"] ? " · " + esc(i["Section"]) : ""}${i["Topic cluster"] ? " · " + esc(i["Topic cluster"]) : ""}</span>
      ${ks.length ? `<div class="small">Shares ${p.kws.length} keyword${p.kws.length === 1 ? "" : "s"}:</div><div class="kwlist small">${ks.map(k => `<span><b>${esc(k.k)}</b> <span class="muted">${esc(whereLabel(k))} · ${fmt(k.vol)}/mo</span></span>`).join("")}${p.kws.length > ks.length ? `<span class="muted">+${p.kws.length - ks.length} more</span>` : ""}</div>` : `<div class="small muted">No shared ranking keywords; similar topic.</div>`}
      ${meta ? `<div class="small muted">${meta}</div>` : ""}</div>
      <div class="small muted num" style="text-align:right"><span class="pill ${p.risk.toLowerCase()}">${p.risk} risk</span>${p.topic ? `<div style="margin-top:6px">Topic match ${Math.round(p.topic * 100)}%</div><div class="bar" style="margin-left:auto"><i style="width:${Math.round(p.topic * 100)}%"></i></div>` : ""}</div></div>`;
  }).join("") : `<div class="empty small">No other page on ${esc(siteDomain())} competes with this.</div>`;
  ccRenderKws();
}
function ccRenderKws() {
  const res = CC.last; if (!res) return;
  const url = res.mode === "url";
  $("cc-kwtitle").textContent = url ? "Queries this URL ranks for" : `Keywords ${siteDomain()} already ranks for in this content`;
  const list = CC.showAllKw ? res.kws : res.kws.slice(0, 40);
  $("cc-kcount").textContent = res.kws.length ? `${res.kws.length.toLocaleString()} found` : "";
  if (!res.kws.length) { $("cc-kws").innerHTML = `<div class="empty small">${url ? "No ranking queries for this URL in the library." : "None of the library's ranking keywords appear in this content."}</div>`; return; }
  const owners = (k) => k.owners.length ? k.owners.slice(0, 3).map(o => `${link(o.url)} <span class="muted">#${fmt(o.pos)}</span>`).join("<br>") + (k.owners.length > 3 ? `<br><span class="muted">+${k.owners.length - 3} more</span>` : "") : '<span class="muted">Only this page</span>';
  const found = (k) => k.where === "Ranks here" ? `<span class="small">This page ranks #${fmt(k.selfPos)}</span>` : (WHERE_W[k.where] ? `<span class="pill ${k.where === "Title" ? "high" : "medium"}">${esc(k.where)}</span>${k.count ? ` <span class="small muted">+ body ×${k.count}</span>` : ""}` : `<span class="small muted">Body ×${k.count}</span>`) + (k.selfPos != null && k.where !== "Ranks here" ? ` <span class="small muted">· this page #${fmt(k.selfPos)}</span>` : "");
  $("cc-kws").innerHTML = `<div class="table-wrap"><table><thead><tr><th>Keyword</th><th class="n">Volume</th><th>${url ? "This page" : "Found in"}</th><th>Other pages ranking</th><th>Cannibalized?</th></tr></thead><tbody>${list.map(k => `<tr><td>${esc(k.k)}</td><td class="n">${fmt(k.vol)}</td><td>${found(k)}</td><td>${owners(k)}</td><td>${k.cann ? `<span class="pill ${String(k.sev || "medium").toLowerCase()}">Yes${k.sev ? " · " + esc(k.sev) : ""}</span>` : '<span class="muted">No</span>'}</td></tr>`).join("")}</tbody></table></div>${res.kws.length > list.length ? `<div class="pager"><button class="btn small" type="button" id="cc-kwall">Show all ${res.kws.length.toLocaleString()}</button></div>` : ""}`;
  const b = $("cc-kwall"); if (b) b.onclick = () => { CC.showAllKw = true; ccRenderKws(); };
}

// ----- running a check -----
function ccMsg(text, warn) { const m = $("cc-msg"); m.textContent = text; m.style.color = warn ? "var(--bad)" : ""; }
function parseUrlInput(raw) {
  let t = String(raw || "").trim(); if (!t) return null;
  if (t.startsWith("/")) t = "https://" + siteDomain() + t;
  if (!/^https?:\/\//i.test(t)) t = "https://" + t;
  try { return new URL(t); } catch (e) { return null; }
}
async function ccRun() {
  if (CC.busy || !S.data) return;
  CC.busy = true; $("cc-run").disabled = true;
  try {
    let res;
    if (CC.src === "url") {
      const u = parseUrlInput($("cc-url").value);
      if (!u) throw new Error($("cc-url").value.trim() ? "That URL couldn't be read. Paste the full address, e.g. https://" + siteDomain() + "/blog/…" : "Paste a URL first.");
      const self = ownUrl(u);
      ccMsg("Reading the page…");
      let c = null, why = "";
      try { c = fromServer(await api("content", { url: u.toString() })); } catch (e) { why = e.message; }
      if (c) res = analyzeContent(c, self);
      else if (self) res = analyzeUrl(self, why);
      else throw new Error(why || "That page couldn't be read.");
    } else {
      let selfUrl = null;
      const sv = $("cc-self").value.trim();
      if (sv) { const u = parseUrlInput(sv); selfUrl = u && ownUrl(u); if (!selfUrl) throw new Error(`The "updating an existing page" field needs a URL on ${siteDomain()}, or leave it blank.`); }
      let c;
      if (CC.src === "text") { const t = $("cc-text").value; if (words(t) < 5) throw new Error("Paste the draft text first."); c = fromText(t, "Pasted text", "Pasted text"); }
      else if (CC.src === "doc") { if (!$("cc-doc").value.trim()) throw new Error("Paste a Google Doc link first."); ccMsg("Reading the Doc…"); c = await readDoc($("cc-doc").value); }
      else { if (!CC.file) throw new Error("Choose a file first."); ccMsg(`Reading ${CC.file.name}…`); c = await readUpload(CC.file); }
      if (!words(c.body) && !c.title) throw new Error("No text could be read from that. If it's a scanned PDF, paste the text instead.");
      res = analyzeContent(c, selfUrl);
    }
    ccRender(res);
    ccMsg(SAMPLE ? "Done. Ask Claude to judge which overlaps are real cannibalization." : "Done. Add your Claude API key in Settings to get Claude's verdict.");
  } catch (e) {
    ccMsg(e && e.message ? e.message : "Something went wrong reading that content.", true);
  } finally { CC.busy = false; $("cc-run").disabled = false; }
}
async function ccAskClaude() {
  const res = CC.last; if (!res || !SAMPLE) return;
  const box = $("cc-claude"), btn = $("cc-ask"); btn.disabled = true;
  box.innerHTML = '<div class="verdict v-claude"><span class="label">Claude</span><div>Reading the overlaps…</div></div>';
  const c = res.content, site = siteDomain(), clicksKnown = S.meta && S.meta.mode === "gsc";
  const pages = res.pages.slice(0, 8).map(p => ({ url: p.url, section: p.inv["Section"] || "", title: p.inv["Page title"] || "", published: p.inv["Published"] || "", intent: p.inv["Intent"] || "", primary_topic: p.inv["Primary topic"] || "", target_keyword: p.inv["Target keyword"] || "", clicks_3mo: num(p.inv["Clicks (3 mo)"]), topic_match: Math.round(p.topic * 100) / 100, risk: p.risk, shared_keywords: p.kws.slice(0, 12).map(k => ({ keyword: k.k, volume: k.vol, found_in: /^Shared/.test(k.where) ? "both pages rank for it" : (k.where || "body"), body_mentions: k.count, their_position: k.pos, this_page_position: k.selfPos ?? null })) }));
  const kws = res.kws.slice(0, 30).map(k => ({ keyword: k.k, volume: k.vol, found_in: k.where === "Ranks here" ? "a query this page ranks for (not in its text)" : (k.where || "body") + (k.count ? `, ${k.count} body mentions` : ""), this_page_position: k.selfPos ?? null, other_ranking_urls: k.owners.slice(0, 4).map(o => o.url) }));
  const what = res.mode === "url"
    ? `An existing live page on ${site}: ${c.label}\nTitle: ${JSON.stringify(c.title)}\n(Its text couldn't be fetched; judge from its ranking queries.)`
    : `${res.selfUrl ? (c.source === "Live URL" ? "The live page " : "A rewrite of the existing page ") + res.selfUrl : c.source === "Live URL" ? "A live page: " + c.label : "A new draft for " + site} (source: ${c.source})\nTitle: ${JSON.stringify(c.title)}\nHeadings: ${JSON.stringify(c.headings.slice(0, 40).map(h => "H" + h.level + " " + h.text))}\nBody excerpt (first 6,000 characters):\n"""${c.body.slice(0, 6000)}"""`;
  const existing = !!res.selfUrl && c.source !== "Upload" && c.source !== "Pasted text" && c.source !== "Google Doc";
  const prompt = `You are ${brandName()}'s SEO content strategist. Check this content for keyword cannibalization against ${site}.

${what}

${site} ranking keywords (${clicksKnown ? "Search Console last 3 months" : "Moz ranking data"}) that ${res.mode === "url" ? "this page ranks for" : "appear in this content or that this page ranks for"}:
${JSON.stringify(kws)}

Existing ${site} pages that rank for those keywords or cover the same topic:
${JSON.stringify(pages)}

Judge real cannibalization, not mere mentions: it is a conflict when this content and an existing page would satisfy the same search intent for the same primary keyword. A keyword used in a supporting section, or a different intent (tool vs guide, beginner vs advanced), is not a conflict; say so. Prefer refreshing a strong existing page over publishing a near-duplicate. Never recommend noindex or deletion as a first step.
Reply with only JSON: {"verdict": ${existing || res.mode === "url" ? '"No conflict"|"Differentiate"|"Merge & 301"|"De-optimize"|"Swap primary"' : '"Safe to publish"|"Differentiate"|"Refresh existing instead"|"Merge first"'}, "reason": string (max 60 words), "primary_keyword": string (the keyword this content should own), "conflicts": [{"url": string, "severity": "High"|"Medium"|"Low", "shared_keywords": [strings], "fix": string (max 40 words)}] (only real conflicts, max 5), "avoid_keywords": [up to 6 keywords to keep out of the title, H1 and H2s], "headings_to_change": [{"heading": string, "suggestion": string}] (max 4; empty if no text was read), "link_to": [up to 3 URLs]}`;
  try {
    const out = await SAMPLE.json(prompt);
    const conf = Array.isArray(out.conflicts) ? out.conflicts.slice(0, 5) : [];
    const hc = Array.isArray(out.headings_to_change) ? out.headings_to_change.slice(0, 4) : [];
    box.innerHTML = `<div class="verdict v-claude"><span class="label">Claude's verdict</span><h2>${esc(out.verdict || "")}</h2><div>${linkify(out.reason || "")}</div>
      ${out.primary_keyword ? `<div class="small"><b>Own this keyword:</b> ${esc(out.primary_keyword)}</div>` : ""}
      ${conf.length ? `<div class="small"><b>Real conflicts:</b><ul style="margin:4px 0 0;padding-left:18px">${conf.map(x => `<li><span class="pill ${esc(String(x.severity || "").toLowerCase())}">${esc(x.severity || "")}</span> ${link(x.url)}${Array.isArray(x.shared_keywords) && x.shared_keywords.length ? ` <span class="muted">(${esc(x.shared_keywords.slice(0, 5).join(", "))})</span>` : ""}<div>${linkify(x.fix || "")}</div></li>`).join("")}</ul></div>` : '<div class="small"><b>Real conflicts:</b> none</div>'}
      ${Array.isArray(out.avoid_keywords) && out.avoid_keywords.length ? `<div class="small"><b>Keep out of title, H1 and H2s:</b> ${esc(out.avoid_keywords.slice(0, 6).join(", "))}</div>` : ""}
      ${hc.length ? `<div class="small"><b>Headings to change:</b><ul style="margin:4px 0 0;padding-left:18px">${hc.map(h => `<li>"${esc(h.heading)}" → ${esc(h.suggestion)}</li>`).join("")}</ul></div>` : ""}
      ${Array.isArray(out.link_to) && out.link_to.length ? `<div class="small"><b>Link to:</b> ${out.link_to.slice(0, 3).map(u => link(u)).join(", ")}</div>` : ""}</div>`;
    CC.checks.unshift({ title: String(c.title || "").slice(0, 300), source: c.source, label: String(c.link || c.label).slice(0, 300), url: c.source.startsWith("Live URL") ? c.label : "", verdict: String(out.verdict || "").slice(0, 40), reason: String(out.reason || "").slice(0, 600), primary_keyword: String(out.primary_keyword || "").slice(0, 120), at: new Date().toISOString() });
    CC.checks = CC.checks.slice(0, 30); saveLocal(KCC(), CC.checks); renderCcHistory();
  } catch (e) {
    box.innerHTML = `<div class="verdict v-claude"><span class="label">Claude</span><div>${esc(sampleCopy(e))}</div></div>`;
  } finally { btn.disabled = !SAMPLE; }
}
const KCC = () => "contentChecks:" + siteDomain();
function renderCcHistory() {
  const el = $("cc-history"); if (!el) return;
  el.innerHTML = CC.checks.length ? CC.checks.map((c, i) => `<div class="match" style="grid-template-columns:1fr"><div>${c.url ? `<button class="btn small" type="button" data-ch="${i}" style="float:right">Re-run</button>` : ""}<strong>${esc(c.title || c.label)}</strong><div class="small"><span class="pill claude">${esc(c.verdict)}</span> <span class="muted">${esc(c.source || "")} · ${c.at ? new Date(c.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""}</span></div>${c.primary_keyword ? `<div class="small">Own: ${esc(c.primary_keyword)}</div>` : ""}<div class="small muted">${linkify(c.reason)}</div></div></div>`).join("") : '<div class="empty small">No saved checks yet. Claude verdicts are saved here, in this browser.</div>';
  el.querySelectorAll("[data-ch]").forEach(b => b.onclick = () => { const c = CC.checks[Number(b.dataset.ch)]; ccSetSrc("url"); $("cc-url").value = c.url; ccRun(); });
}
function ccSetSrc(src) {
  CC.src = src;
  document.querySelectorAll("#cc-src button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.src === src)));
  document.querySelectorAll("#cc-form [data-pane]").forEach(p => p.hidden = p.dataset.pane !== src);
  $("cc-self-wrap").hidden = src === "url";
  ccMsg("");
}
function ccSetFile(f) { CC.file = f || null; $("cc-file-name").textContent = f ? `${f.name} · ${(f.size / 1024).toFixed(0)} KB` : ".docx, .pdf, .txt, .md or .html"; }
let ccInit = false;
async function ensureContentCheck() {
  if (CC.site !== siteDomain()) {
    CC.site = siteDomain(); CC.last = null;
    const saved = await IDB.get(KCC()); CC.checks = Array.isArray(saved) ? saved : [];
    renderCcHistory();
    $("cc-url").placeholder = `https://${siteDomain() || "yoursite.com"}/blog/…`;
  }
  $("cc-ask").disabled = !CC.last || !SAMPLE;
  if (ccInit) return; ccInit = true;
  document.querySelectorAll("#cc-src button").forEach(b => b.onclick = () => ccSetSrc(b.dataset.src));
  $("cc-form").addEventListener("submit", (e) => { e.preventDefault(); ccRun(); });
  $("cc-ask").onclick = ccAskClaude;
  $("cc-file").addEventListener("change", (e) => ccSetFile(e.target.files[0]));
  const drop = $("cc-drop");
  ["dragenter", "dragover"].forEach(t => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(t => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) ccSetFile(f); });
  renderCcHistory();
}
