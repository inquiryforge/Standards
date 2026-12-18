/* Michigan Standards browser. Plain JavaScript, no dependencies. */
(() => {
"use strict";

const SITE = location.origin;
const REPO = "https://github.com/inquiryforge/Standards";
const app = document.getElementById("app");
/* Library section and course colours first, then matching extras. */
const AP_COLOR = "#8a1c3a";
const COLORS = ["#24549a","#63429c","#17665b","#805615","#356842","#934661","#00727a","#7a3a7e","#07549a","#8a3b1f","#4a5a8c","#5c6b1e","#2f6f8f","#6b5b3e"];
const scol = i => { const sj = META.subjects[i]; if (sj && sj.slug === "advanced-placement") return AP_COLOR; const off = META.subjects[0] && META.subjects[0].slug === "advanced-placement" ? 1 : 0; return COLORS[(i - off) % COLORS.length]; };
const TYPE_ORDER = ["group","collection","domain","cluster","strand","topic","standard","substandard","state-extension","not-applicable"];
const TYPE_LABEL = {group:"Group",collection:"Collection",domain:"Domain",cluster:"Cluster",strand:"Strand",topic:"Topic",standard:"Standard",substandard:"Substandard","state-extension":"State Extension","not-applicable":"Not Applicable"};
const SICON = {"arts": "palette", "career-readiness": "briefcase", "career-technical-education": "wrench", "computer-science": "code", "english-language-arts": "book-open-text", "english-language-development": "chat-circle-text", "health": "heartbeat", "mathematics": "math-operations", "personal-finance": "coins", "physical-education": "person-simple-run", "science": "flask", "social-studies": "globe-hemisphere-west", "technology": "cpu", "world-languages": "translate", "advanced-placement": "graduation-cap"};
const sico = slug => SICON[slug] ? ico(SICON[slug]) : "";
const STATUS_LABEL = {active:"Active Standard",structural:"Structural Heading","not-applicable":"Not Applicable"};
const coll = new Intl.Collator(undefined, {numeric:true, sensitivity:"base"});
const nf = new Intl.NumberFormat("en-US");

let META = null, ROWS = [], BY_ID = new Map(), KIDS = new Map(), SUBJ = new Map(), SUBJ_IDX = new Map();
let rowsPromise = null, rowsReady = false;

/* ---------- helpers ---------- */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const title = s => String(s).replace(/[-_]/g, " ").replace(/\b\w/g, c => c.toUpperCase());
const glab = g => g === 0 ? "K" : String(g);
function fmtGrades(g) {
  if (!g || !g.length) return "None";
  const a = [...g].sort((x, y) => x - y), runs = [];
  let s = a[0], p = a[0];
  for (let i = 1; i <= a.length; i++) {
    if (a[i] === p + 1) { p = a[i]; continue; }
    runs.push(s === p ? glab(s) : glab(s) + "–" + glab(p));
    s = a[i]; p = a[i];
  }
  return runs.join(", ");
}
const fetchJSON = async url => { const r = await fetch(url); if (!r.ok) throw new Error(url + " " + r.status); return r.json(); };
const qs = obj => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== "") p.set(k, v); const s = p.toString(); return s ? "?" + s : "/"; };
const DEFAULT_DESC = (document.querySelector("meta[name=description]") || {}).content || "";
const setDesc = t => { const m = document.querySelector("meta[name=description]"); if (m) m.setAttribute("content", t || DEFAULT_DESC); };
const setTitle = t => { document.title = (t ? t + ": " : "") + "Michigan Standards: InquiryForge"; };
/* Shorten at a word boundary. */
const clip = (s, n) => { s = String(s ?? "").trim(); if (s.length <= n) return s; const c = s.slice(0, n - 1); return c.slice(0, c.lastIndexOf(" ") > n * 0.6 ? c.lastIndexOf(" ") : c.length).replace(/[,;:\s-]+$/, "") + "…"; };
/* Source headings arrive in capitals; show them as words. */
const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "nor", "of", "on", "or", "the", "to", "vs", "with"]);
const ACRONYMS = new Set(["whg", "ce", "bce", "us", "usa", "ush", "cte", "stem", "ela", "wida", "ii", "iii", "iv", "vi", "vii", "viii", "ix", "xi", "xii", "pe", "ap", "jrotc", "hvac", "ems", "cad", "cnc", "ccss", "mi", "mde", "k-12", "cg"]);
/* Source headings arrive in capitals; show them as proper title case. */
const nice = s => {
  s = String(s ?? "").replace(/(\d)(ST|ND|RD|TH)\b/g, (m, d, t) => d + t.toLowerCase());
  const letters = s.replace(/[^A-Za-z]/g, "");
  if (letters.length < 6 || (s.replace(/[^A-Z]/g, "").length / letters.length) < 0.8) return s;
  return s.toLowerCase().replace(/[a-z0-9][a-z0-9'’\-\/&.]*/g, (w, i) => {
    if (/^\d+(st|nd|rd|th)$/.test(w)) return w;
    if (ACRONYMS.has(w) || (/\d/.test(w) && /[a-z]/.test(w) && w.length <= 6)) return w.toUpperCase();
    if (i > 0 && SMALL_WORDS.has(w)) return w;
    return (w.charAt(0).toUpperCase() + w.slice(1)).replace(/-([a-z])/g, (m, c) => "-" + c.toUpperCase());
  });
};
const ico = (n, c = "") => `<svg class="i ${c}" aria-hidden="true" focusable="false"><use href="icons.svg#${n}"></use></svg>`;
/* Split a standard's text into its statement, required bullets, examples and anything else. */
const tcase = s => s.split(/\s+/).map((w, i) => (i > 0 && SMALL_WORDS.has(w.toLowerCase())) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
const splitOutside = (s, ch) => {
  const out = []; let depth = 0, cur = "";
  for (const c of s) {
    if (c === "(") depth++; else if (c === ")") depth = Math.max(0, depth - 1);
    if (c === ch && depth === 0) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out.map(x => x.trim()).filter(Boolean);
};
const cleanItem = s => { s = s.replace(/^(and|or)\s+/i, "").replace(/[.\s]+$/, ""); return s.charAt(0).toUpperCase() + s.slice(1); };
/* "voting in national, state, and local elections" is one phrase with a shared noun, not three items. */
const mergeSeries = parts => {
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    if (/\b(?:in|of|for|on|to|with|by)\s+\w+$/i.test(parts[i])) {
      let j = i + 1;
      while (j < parts.length && !/\s/.test(parts[j])) j++;
      if (j > i + 1 && j < parts.length && /^(and|or)\s+\S+\s+\S/i.test(parts[j])) { out.push(parts.slice(i, j + 1).join(", ")); i = j; continue; }
    }
    out.push(parts[i]);
  }
  return out;
};
function splitItems(body) {
  body = body.replace(/\s+/g, " ").trim().replace(/\.$/, "");
  let parts = splitOutside(body, ";");
  if (parts.length < 2) {
    parts = mergeSeries(splitOutside(body, ","));
    const avg = parts.reduce((n, p) => n + p.length, 0) / (parts.length || 1);
    if (parts.length < 3 || avg > 44 || parts.some(p => p.length > 100)) parts = [body];
  }
  return parts.map(cleanItem);
}
const SENTENCE = /(?<![A-Z]\.)(?<!e\.g\.)(?<!i\.e\.)(?<=[.!?])\s+(?=[A-Z])/;
const isIllustration = p => /^[.\s]*(?:Era \d+\s+)?Examples?\b/i.test(p) || /^[^:]{0,100}\bmay include but (?:are|is) not limited to:/i.test(p);
function parseExamples(p) {
  const flat = p.replace(/\s+/g, " ").replace(/^[.\s]+/, "");
  const m = flat.match(/^([^:]{1,140}):\s*(.*)$/);
  if (!m) return {title: "", items: [flat], notes: [], open: false};
  const star = m[1].includes("*") ? "*" : "";
  const head = m[1].replace(/\*/g, "").replace(/\s+(may\s+)?includes?(\s+but\s+(are|is)\s+not\s+limited\s+to)?\s*$/i, "").trim();
  const sentences = m[2] ? m[2].split(SENTENCE).map(x => x.trim()).filter(Boolean) : [];
  return {title: (/^examples?$/i.test(head) ? "" : tcase(head)) + (head && !/^examples?$/i.test(head) ? star : ""), items: sentences.length ? splitItems(sentences[0]) : [], notes: sentences.slice(1), open: !sentences.length};
}
/* Printed bullet glyphs inside a statement become list items, never bullets in running text. */
const BUL = /\s*[\u2022\u25CF\u25AA\u25E6\u2023]\s*|(?:^|\s+)\u00B7\s+/;
const bulParts = t => t.split(BUL).map(x => x.replace(/\s+/g, " ").trim()).filter(Boolean);
function parseText(text) {
  const ps = String(text || "").split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);
  const firstP = bulParts(ps.shift() || ""), lead = firstP[0] || "", inlReq = firstP.slice(1).map(x => x.replace(/[;,]+$/, ""));
  const isBullet = q => /^[-\u2022*]\s+/.test(q), isLabel = q => /^[A-Z][^:.]{1,45}:\s/.test(q);
  const strip = q => q.replace(/^[-\u2022*]\s+/, "").replace(/\s+/g, " ").trim();
  let req = [], other = [], cur = null;
  const ex = [], notes = [];
  for (const q of ps) {
    if (isIllustration(q)) { const g = parseExamples(q); ex.push(g); cur = g.open ? g : null; }
    else if (cur && (isBullet(q) || isLabel(q))) cur.items.push(cleanItem(strip(q)));
    else if (isBullet(q)) { req.push(strip(q)); cur = null; }
    else if (/^(\*\S|Note:|\d+\s+[A-Z])/.test(q)) { notes.push(q.replace(/\s+/g, " ")); cur = null; }
    else { other.push(q); cur = null; }
  }
  if (other.length >= 3 && other.every(isLabel)) { req = req.concat(other.map(o => o.replace(/\s+/g, " "))); other = []; }
  return {lead, req: inlReq.concat(req), ex: ex.filter(g => g.items.length), notes, other};
}
const rowInner = (x, n) => (x.c ? `<span class="c">${esc(x.c)}</span>` : "") + `<span class="t">${esc(clip(x.lab, n))}${x.desc ? `<small>${esc(clip(x.desc, 180))}</small>` : ""}</span>`;
const gradeLabel = g => !g || !g.length ? "No grade" : g.length === 1 ? (g[0] === 0 ? "Kindergarten" : "Grade " + g[0]) : "Grades " + fmtGrades(g);
const csvCell = v => { v = String(v ?? ""); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };

/* ---------- data ---------- */
async function loadMeta() {
  if (META) return META;
  META = await fetchJSON("data/meta.json");
  META.subjects.forEach((s, i) => { SUBJ.set(s.slug, s); SUBJ_IDX.set(s.slug, i); });
  return META;
}
function loadRows(onProgress) {
  if (rowsPromise) return rowsPromise;
  rowsPromise = (async () => {
    await loadMeta();
    let done = 0;
    const shards = await Promise.all(META.subjects.map(async s => {
      const d = await fetchJSON(`data/${s.slug}.json`);
      onProgress && onProgress(++done, META.subjects.length);
      return [s, d];
    }));
    let idx = 0;
    for (const [s, d] of shards) {
      for (const r of d.rows) {
        r.sub = s.slug;
        r.si = SUBJ_IDX.get(s.slug);
        r.text = r.x || r.t;
        r.lab = nice(r.hd ? r.t : r.text);
        r.desc = r.hd ? (r.x || "") : "";
        if (!r.hd && /\n\s*\n/.test(r.text)) {
          const ps = r.text.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
          r.lab = nice(ps[0]);
          r.desc = ps.slice(1).map(p => p.replace(/^[-\u2022*]\s+/, "").replace(/\s+/g, " ").replace(/[.;]+$/, "")).join("; ");
        }
        if (BUL.test(r.lab)) { const bp = bulParts(r.lab); r.lab = bp[0]; r.desc = [bp.slice(1).map(x => x.replace(/[.;,]+$/, "")).join("; "), r.desc].filter(Boolean).join(" "); }
        if (BUL.test(r.desc)) r.desc = bulParts(r.desc).map(x => x.replace(/[.;,]+$/, "")).join("; ");
        r.ct = [];
        if (!r.hd && (/\n\s*\n/.test(r.text) || BUL.test(r.text))) { const P = parseText(r.text); if (P.ex.length) r.ct.push("ex"); if (P.req.length) r.ct.push("req"); }
        r.area = r.a !== undefined ? d.areas[r.a] : "";
        r.cluster = r.l !== undefined ? d.clusters[r.l] : "";
        r.course = r.o !== undefined && d.courses ? tcase(d.courses[r.o]) : "";
        r.h = ((r.c || "") + " " + r.t + " " + (r.x || "")).toLowerCase();
        r.ck = (r.c || "").toLowerCase();
        r.gmin = r.g.length ? Math.min(...r.g) : 99;
        r.idx = idx++;
        ROWS.push(r);
        BY_ID.set(r.i, r);
      }
    }
    for (const r of ROWS) if (r.p) { let a = KIDS.get(r.p); if (!a) KIDS.set(r.p, a = []); a.push(r); }
    rowsReady = true;
    return ROWS;
  })();
  return rowsPromise;
}
function ancestors(r) { const out = []; let p = r.p && BY_ID.get(r.p); while (p) { out.unshift(p); p = p.p && BY_ID.get(p.p); } return out; }

/* ---------- URL state ---------- */
const SETS = ["s", "g", "t", "e", "st", "a", "co", "cl", "ro", "ct"];
function readState() {
  const p = new URLSearchParams(location.search), st = {};
  st.v = p.get("v") || (p.get("id") ? "rec" : "overview");
  st.id = p.get("id") || "";
  st.q = p.get("q") || "";
  for (const k of SETS) st[k] = new Set(p.get(k) ? p.get(k).split("|") : []);
  if (!p.has("st")) st.st = new Set(["active"]);
  st.g = new Set([...st.g].map(Number).filter(n => n >= 0 && n <= 12));
  st.leaf = p.get("leaf") === "1";
  st.sort = p.get("sort") || "";
  st.dir = p.get("dir") === "desc" ? "desc" : "asc";
  st.pg = Math.max(1, parseInt(p.get("pg") || "1", 10) || 1);
  st.n = [25, 50, 100, 200].includes(+p.get("n")) ? +p.get("n") : 50;
  st.focus = p.get("focus") || "";
  return st;
}
function stateToURL(st) {
  const o = {v: "browse"};
  if (st.q) o.q = st.q;
  for (const k of SETS) {
    if (k === "st") { const d = st.st.size === 1 && st.st.has("active"); if (!d) o.st = [...st.st].join("|"); continue; }
    if (st[k].size) o[k] = [...st[k]].join("|");
  }
  if (st.leaf) o.leaf = "1";
  if (st.sort) o.sort = st.sort;
  if (st.dir === "desc") o.dir = "desc";
  if (st.pg > 1) o.pg = st.pg;
  if (st.n !== 50) o.n = st.n;
  return qs(o);
}
function go(url, replace) {
  history[replace ? "replaceState" : "pushState"](null, "", url);
  route();
}

/* ---------- search and filter ---------- */
function parseQuery(q) {
  const terms = [], re = /"([^"]+)"|(\S+)/g; let m;
  while ((m = re.exec(q))) terms.push((m[1] || m[2]).toLowerCase());
  return terms;
}
function filterRows(st) {
  const terms = parseQuery(st.q);
  const multi = st.s.size === 1;
  const counts = {s: new Map(), g: new Map(), t: new Map(), e: new Map(), st: new Map(), a: new Map(), co: new Map(), ct: new Map(), cl: new Map(), ro: new Map(), leaf: 0};
  const out = [];
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  for (const r of ROWS) {
    const f = {
      q: !terms.length || terms.every(t => r.h.includes(t)),
      s: !st.s.size || st.s.has(r.sub),
      g: !st.g.size || r.g.some(x => st.g.has(x)),
      t: !st.t.size || st.t.has(r.k),
      e: !st.e.size || st.e.has(r.e || "none"),
      st: !st.st.size || st.st.has(r.s),
      a: !st.a.size || st.a.has(r.area),
      co: !st.co.size || st.co.has(r.course),
      ct: !st.ct.size || r.ct.some(x => st.ct.has(x)),
      cl: !st.cl.size || st.cl.has(r.cluster),
      ro: !st.ro.size || st.ro.has(r.r || ""),
      leaf: !st.leaf || r.n === 0,
    };
    let fails = 0, which = "";
    for (const k in f) if (!f[k]) { fails++; which = k; if (fails > 1) break; }
    if (fails > 1) continue;
    const need = k => fails === 0 || which === k;
    if (need("s")) bump(counts.s, r.sub);
    if (need("g")) for (const x of r.g) bump(counts.g, x);
    if (need("t")) bump(counts.t, r.k);
    if (need("e")) bump(counts.e, r.e || "none");
    if (need("st")) bump(counts.st, r.s);
    if (need("a") && r.area) bump(counts.a, r.area);
    if (need("co") && r.course) bump(counts.co, r.course);
    if (need("ct")) for (const x of r.ct) bump(counts.ct, x);
    if (need("cl") && r.cluster) bump(counts.cl, r.cluster);
    if (need("ro") && r.r) bump(counts.ro, r.r);
    if (need("leaf") && r.n === 0) counts.leaf++;
    if (fails === 0) out.push(r);
  }
  if (terms.length) {
    const full = st.q.trim().toLowerCase();
    for (const r of out) {
      let sc = 0;
      if (r.ck === full) sc += 100; else if (r.ck.startsWith(full)) sc += 60; else if (r.ck.includes(full)) sc += 30;
      const tl = r.t.toLowerCase();
      if (terms.every(t => tl.includes(t))) sc += 20;
      if (tl.includes(full)) sc += 10;
      if (r.s === "active") sc += 2;
      r.sc = sc - r.d * 0.01;
    }
  }
  const sort = st.sort || (terms.length ? "rel" : "order");
  const dir = st.dir === "desc" ? -1 : 1;
  const cmp = {
    rel: (a, b) => b.sc - a.sc || a.idx - b.idx,
    order: (a, b) => a.idx - b.idx,
    code: (a, b) => coll.compare(a.c || "", b.c || "") || a.idx - b.idx,
    title: (a, b) => coll.compare(a.lab, b.lab),
    subject: (a, b) => a.si - b.si || a.idx - b.idx,
    grade: (a, b) => a.gmin - b.gmin || a.idx - b.idx,
    type: (a, b) => TYPE_ORDER.indexOf(a.k) - TYPE_ORDER.indexOf(b.k) || a.idx - b.idx,
    edition: (a, b) => coll.compare(a.e || "", b.e || "") || a.idx - b.idx,
  }[sort] || ((a, b) => a.idx - b.idx);
  out.sort((a, b) => dir * cmp(a, b));
  return {out, counts, terms};
}
function highlight(text, terms) {
  let s = esc(text);
  for (const t of terms) {
    if (t.length < 2) continue;
    const e = esc(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    s = s.replace(new RegExp("(" + e + ")(?![^<]*>)", "gi"), "<mark>$1</mark>");
  }
  return s;
}

/* ---------- views: overview ---------- */
async function viewOverview() {
  setTitle("");
  await loadMeta();
  const t = META.totals, subj = META.subjects;
  const cols = ["K", ...Array.from({length: 12}, (_, i) => String(i + 1))];
  const rowsHtml = subj.map((s, i) => {
    const vals = Array.from({length: 13}, (_, g) => s.grades[g] || 0);
    const max = Math.max(...vals, 1);
    const tds = vals.map((c, g) => {
      const sp = g === 9 ? `<td class="sp"></td>` : "";
      if (!c) return `${sp}<td class="zero"><span class="vh">None</span></td>`;
      let a = 0.14 + 0.86 * Math.sqrt(c / max);
      const dark = a > 0.55;
      if (dark) a = 0.82 + 0.18 * (a - 0.55) / 0.45;
      return `${sp}<td style="background:rgba(7,84,154,${a.toFixed(2)});color:${dark ? "#fff" : "#1d2530"}"><a href="${qs({v: "browse", s: s.slug, g})}" title="${esc(s.name)}, grade ${cols[g]}: ${nf.format(c)} standards">${nf.format(c)}</a></td>`;
    }).join("");
    return `<tr><th scope="row"><a href="${qs({v: "browse", s: s.slug})}"><span class="swatch" style="background:${scol(i)}"></span>${esc(s.name)}</a></th>${tds}<td class="tot">${nf.format(s.standards)}</td></tr>`;
  }).join("");
  const typeMax = Math.max(...META.facets.node_types.map(x => x.records));
  const types = META.facets.node_types.map(x => `<div class="bar"><a href="${qs({v: "browse", t: x.value})}&st=">${esc(x.label)}</a><i style="width:${Math.max(1, 100 * x.records / typeMax)}%"></i><b>${nf.format(x.records)}</b></div>`).join("");
  const edMax = Math.max(...META.facets.editions.map(x => x.records));
  const yearEd = META.facets.editions.filter(x => /^\d{4}(-\d{4})?$/.test(x.value)), otherEd = META.facets.editions.filter(x => !/^\d{4}(-\d{4})?$/.test(x.value));
  const edNote = otherEd.length ? `<p class="hint edn">Also: ${otherEd.map(x => `<a href="${qs({v: "browse", e: x.value})}&st=">${nf.format(x.records)} ${x.value === "undated" ? "undated records" : "records from " + esc(x.value.replace(/-/g, " "))}</a>`).join(", ")}.</p>` : "";
  const edChart = `<div class="cols">${yearEd.map(x => `<a class="col" href="${qs({v: "browse", e: x.value})}&st=" title="${esc(x.value)}: ${nf.format(x.records)} records"><b>${nf.format(x.records)}</b><i style="height:${Math.max(3, Math.round(150 * x.records / edMax))}px"></i><span>${esc(x.value)}</span></a>`).join("")}</div>${edNote}`;
  const gradesOf = s => Array.from({length: 13}, (_, g) => s.grades[g] || 0);
  const gl = g => g === 0 ? "K" : String(g);
  const SHORT = {"career-technical-education": "Career Tech Ed", "computer-science": "Computer Science", "english-language-arts": "English Arts", "english-language-development": "ELD (WIDA)", "technology": "Technology", "physical-education": "Physical Ed", "personal-finance": "Personal Finance", "world-languages": "World Languages", "advanced-placement": "Advanced Placement"};
  const mosaic = `<div class="mosaic" role="img" aria-label="Standards per grade for each subject; darker squares mean more standards"><div class="mrow mh"><span class="ml"></span>${Array.from({length: 13}, (_, g) => `${g === 9 ? '<b class="msp"></b>' : ""}<span class="mg">${gl(g)}</span>`).join("")}</div>${subj.map((s, i) => { if (s.slug === "advanced-placement") return ""; const v = gradesOf(s), mx = Math.max(...v, 1), col = scol(i); return `<div class="mrow"><span class="ml" style="--sc:${col}">${sico(s.slug)}${esc(SHORT[s.slug] || s.name)}</span>${v.map((c, g) => `${g === 9 ? '<b class="msp"></b>' : ""}<i title="${esc(s.name)}, ${g === 0 ? "kindergarten" : "grade " + g}: ${nf.format(c)} standards" style="background:${col};opacity:${c ? (0.3 + 0.7 * Math.sqrt(c / mx)).toFixed(2) : 0.07}"></i>`).join("")}</div>`; }).join("")}</div>`;
  const tiles = subj.map((s, i) => { if (s.slug === "advanced-placement") return ""; const v = gradesOf(s), mx = Math.max(...v, 1), gs = v.map((c, g) => c ? g : -1).filter(g => g >= 0); return `<a class="stile" style="--sc:${scol(i)}" href="${qs({v: "browse", s: s.slug})}"><span class="spark" aria-hidden="true">${v.map((c, g) => `<i title="${esc(s.name)}, ${g === 0 ? "kindergarten" : "grade " + g}: ${nf.format(c)} standards" style="height:${c ? Math.max(12, Math.round(100 * Math.sqrt(c / mx))) : 0}%"></i>`).join("")}</span><span class="sname" title="${esc(s.name)}">${sico(s.slug)}${esc(SHORT[s.slug] || s.name)}</span><span class="smeta">${esc(gradeLabel(gs))}</span><span class="smeta">${nf.format(s.standards)} standards</span></a>`; }).join("");
  const apS = subj.find(s => s.slug === "advanced-placement");
  const apShort = t => t.replace(/: Modern$/, "");
  const apBlock = apS ? `<section class="block"><div class="block-head aphead"><img class="aplogo" src="ap-logo.svg" alt="" width="44" height="36"><div><h2>Advanced Placement®</h2><p>College Board course frameworks, not Michigan standards. Select a course to read its units, topics, learning objectives and key concepts.</p></div></div><div class="stiles apcourses">${apS.areas.map(a => `<a class="stile apcourse" style="--sc:${AP_COLOR}" href="${qs({v: "browse", s: apS.slug, a: a.title})}"><span class="sname" title="${esc(a.title)}"><img class="apico" src="ap-logo.svg" alt="" width="22" height="18">${esc(apShort(a.title))}</span><span class="smeta">Grades 9–12</span><span class="smeta">${nf.format(a.records)} records</span></a>`).join("")}</div></section>` : "";
  app.innerHTML = `<section class="band"><div class="wrap hero">
      <div class="hero-main">
        <h1>Michigan Standards and AP Frameworks, Searchable</h1>
        <p class="lead">${nf.format(t.standards)} standards across ${t.subjects} subject areas, linked to their parents, children and official sources. Free to browse, filter and build on.</p>
        <form class="searchbox" action="/" method="get" role="search"><input type="hidden" name="v" value="browse"><label class="skip" for="hq">Search standards</label><input id="hq" name="q" type="search" placeholder="Search by code or words" autocomplete="off"><button type="submit">${ico("magnifying-glass")}<span>Search</span></button></form>
        <p class="hint">Try: <a href="${qs({v: "browse", q: "primary sources", s: "social-studies"})}">primary sources</a><a href="${qs({v: "browse", q: "photosynthesis"})}">photosynthesis</a><a href="${qs({v: "browse", s: "mathematics", g: 6})}">Grade 6 mathematics</a><a href="${qs({v: "browse", q: "C1.0.1"})}">C1.0.1</a></p>
        <nav class="gradebar" aria-label="Browse by grade"><span>Browse by Grade</span>${Array.from({length: 13}, (_, g) => `<a href="${qs({v: "browse", g})}" title="${g === 0 ? "Kindergarten" : "Grade " + g}">${glab(g)}</a>`).join("")}</nav>
        <dl class="stats"><div><dd>${nf.format(t.standards)}</dd><dt>Standards</dt></div><div><dd>${t.subjects}</dd><dt>Subjects</dt></div><div><dd>${nf.format(t.records)}</dd><dt>Records With Structure</dt></div></dl>
      </div>
      <div class="hero-art">${mosaic}<p class="mcap">Every subject and grade. Each row is a subject, each square a grade from kindergarten to 12; darker means more standards. Hover a square for the count.</p></div>
    </div></section>
    <div class="wrap">
    <section class="block"><div class="block-head"><h2>Browse by Subject</h2><p>${META.subjects.length - 1} Michigan subject areas. The small chart shows how many standards each has in every grade, kindergarten on the left.</p></div><div class="stiles">${tiles}</div></section>
    ${apBlock}
    <section class="block two">
      <div class="card block-in"><div class="block-head"><h2>Record Types</h2></div><div class="bars">${types}</div></div>
      <div class="card block-in"><div class="block-head"><h2>Editions</h2><p>Records by the edition of the published document. Select a bar to see them.</p></div>${edChart}</div>
    </section>
    <section class="block"><div class="card block-in usedata">
      <div class="block-head"><h2>Use the Data</h2><p>Every record is also a plain JSON file. No key, no sign-up, open CORS.</p></div>
      <div class="snippet"><code id="ud1">curl -s ${SITE}/api/v1/subjects.json</code><button class="btn sm" type="button" data-copy="curl -s ${SITE}/api/v1/subjects.json" title="Copy this command">${ico("copy")}Copy</button></div>
      <div class="snippet"><code id="ud2">curl -s ${SITE}/api/v1/standards/${esc(ROWS.find(r => r.sub === "mathematics" && r.k === "standard")?.i || "MI.MATH.2010.6.RP.A.3")}.json</code><button class="btn sm" type="button" data-copy="curl -s ${SITE}/api/v1/standards/${esc(ROWS.find(r => r.sub === "mathematics" && r.k === "standard")?.i || "MI.MATH.2010.6.RP.A.3")}.json" title="Copy this command">${ico("copy")}Copy</button></div>
      <div class="udact"><a class="btn" href="api/">${ico("brackets-curly")}Read the API Guide</a><a class="btn" href="${REPO}/raw/main/catalog.json">${ico("download-simple")}Download the Full Catalog</a><a class="btn" href="${REPO}">${ico("github-logo")}View the Repository</a></div>
      <p class="hint">Last built ${esc(META.generated)} from the catalog dated ${esc(META.catalog_reference_date)}.</p>
    </div></section>
  </div>`;
}

/* ---------- views: browse ---------- */
const openGroups = new Set(["s", "g", "t"]);
async function viewBrowse() {
  setTitle("Browse");
  if (!rowsReady) app.innerHTML = `<div class="wrap"><p class="loading" id="prog">Loading the standards.</p></div>`;
  await loadRows((d, n) => { const p = document.getElementById("prog"); if (p) p.textContent = `Loading the standards, ${d} of ${n} subjects.`; });
  const st = readState();
  app.innerHTML = `<div class="wrap browse">
    <aside class="side" id="side" aria-label="Filters"></aside>
    <section aria-label="Results"><div id="results"></div></section>
  </div>`;
  renderBrowse(st);
}
/* ---------- styled dropdowns: a button and listbox that stand in for each native select ---------- */
function enhanceSelects(root) {
  root.querySelectorAll("select:not([data-cs])").forEach(sel => {
    sel.dataset.cs = "1";
    const wrap = document.createElement("div"); wrap.className = "cs";
    const lab = sel.labels && sel.labels[0];
    const name = sel.getAttribute("aria-label") || (lab ? [...lab.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(" ").trim() || lab.textContent.trim() : "");
    const btn = document.createElement("button"); btn.type = "button"; btn.className = "cs-btn";
    btn.setAttribute("aria-haspopup", "listbox"); btn.setAttribute("aria-expanded", "false"); if (name) btn.setAttribute("aria-label", name);
    const list = document.createElement("ul"); list.className = "cs-list"; list.setAttribute("role", "listbox"); list.hidden = true; list.tabIndex = -1;
    sel.parentNode.insertBefore(wrap, sel); wrap.append(btn, sel, list);
    sel.classList.add("cs-native"); sel.tabIndex = -1; sel.setAttribute("aria-hidden", "true");
    const opts = () => [...sel.options];
    const iconFor = o => /^[a-z-]+$/.test(o.value) && SICON[o.value] ? sico(o.value) : "";
    const paint = () => { const o = sel.options[sel.selectedIndex]; btn.innerHTML = `<span class="cs-val">${o ? iconFor(o) + esc(o.text) : ""}</span>${ico("caret-down", "cs-chev")}`; };
    let act = 0, typed = "", typedAt = 0;
    const fill = () => { list.innerHTML = opts().map((o, i) => `<li role="option" id="${(sel.id || "cs") + "-o" + i}" data-i="${i}" aria-selected="${i === sel.selectedIndex}">${iconFor(o)}<span>${esc(o.text)}</span></li>`).join(""); };
    const mark = (i, scroll) => { act = Math.max(0, Math.min(opts().length - 1, i)); list.querySelectorAll("li").forEach((li, k) => li.classList.toggle("act", k === act)); const li = list.children[act]; if (li) { btn.setAttribute("aria-activedescendant", li.id); if (scroll) li.scrollIntoView({block: "nearest"}); } };
    const close = focus => { list.hidden = true; btn.setAttribute("aria-expanded", "false"); btn.removeAttribute("aria-activedescendant"); if (focus) btn.focus(); };
    const open = () => { fill(); list.hidden = false; btn.setAttribute("aria-expanded", "true"); mark(sel.selectedIndex, true); };
    const choose = i => { close(true); if (i !== sel.selectedIndex) { sel.selectedIndex = i; paint(); sel.dispatchEvent(new Event("change", {bubbles: true})); } };
    btn.addEventListener("click", () => list.hidden ? open() : close(false));
    list.addEventListener("mousedown", e => e.preventDefault());
    list.addEventListener("click", e => { const li = e.target.closest("li"); if (li) choose(+li.dataset.i); });
    list.addEventListener("mousemove", e => { const li = e.target.closest("li"); if (li && +li.dataset.i !== act) mark(+li.dataset.i, false); });
    btn.addEventListener("keydown", e => {
      const isOpen = !list.hidden, n = opts().length;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!isOpen) return open(); mark(act + (e.key === "ArrowDown" ? 1 : -1), true); }
      else if (e.key === "Home" && isOpen) { e.preventDefault(); mark(0, true); }
      else if (e.key === "End" && isOpen) { e.preventDefault(); mark(n - 1, true); }
      else if ((e.key === "Enter" || e.key === " ") && isOpen) { e.preventDefault(); choose(act); }
      else if (e.key === "Escape" && isOpen) { e.preventDefault(); close(true); }
      else if (e.key === "Tab" && isOpen) close(false);
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") {
        const now = Date.now(); typed = (now - typedAt > 700 ? "" : typed) + e.key.toLowerCase(); typedAt = now;
        const hit = opts().findIndex(o => o.text.toLowerCase().startsWith(typed));
        if (hit >= 0) { if (!isOpen) open(); mark(hit, true); }
      }
    });
    btn.addEventListener("blur", () => { setTimeout(() => { if (!list.hidden && document.activeElement !== btn) close(false); }, 0); });
    sel.addEventListener("change", paint);
    paint();
  });
}
document.addEventListener("mousedown", e => { document.querySelectorAll(".cs-list:not([hidden])").forEach(l => { if (!l.parentNode.contains(e.target)) { l.hidden = true; const b = l.parentNode.querySelector(".cs-btn"); if (b) b.setAttribute("aria-expanded", "false"); } }); });
new MutationObserver(() => enhanceSelects(app)).observe(app, {childList: true, subtree: true});

function optList(key, items, st, counts, labelFn) {
  return items.map(([val, label]) => {
    const n = counts.get(val) || 0, on = st[key].has(val);
    return `<label class="opt ${n === 0 && !on ? "off" : ""}"><input type="checkbox" data-f="${key}" value="${esc(val)}" data-fk="${key}:${esc(val)}" ${on ? "checked" : ""}><span>${esc(label)}</span><span class="n">${nf.format(n)}</span></label>`;
  }).join("");
}
function group(key, label, inner) {
  return `<details class="fgroup" data-g="${key}" ${openGroups.has(key) ? "open" : ""}><summary>${label}${ico("caret-down", "chev")}</summary>${inner}</details>`;
}
const fsText = {};
function applyFs(g) {
  const q = (fsText[g.dataset.g] || "").toLowerCase().trim();
  g.querySelectorAll(".opt").forEach(o => { o.hidden = !!q && !o.textContent.toLowerCase().includes(q) && !o.querySelector("input:checked"); });
}
const dense = () => { try { return localStorage.getItem("std-density") === "compact"; } catch (e) { return false; } };
function renderBrowse(st) {
  const {out, counts, terms} = filterRows(st);
  const side = document.getElementById("side");
  const focusKey = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.fk;
  const sideScroll = side.scrollTop;
  const subjItems = META.subjects.map(s => [s.slug, s.name]);
  const typeItems = TYPE_ORDER.filter(t => counts.t.has(t) || st.t.has(t)).map(t => [t, TYPE_LABEL[t]]);
  const edSet = new Set([...counts.e.keys(), ...st.e]);
  const edItems = [...edSet].sort((a, b) => coll.compare(a, b)).map(e => [e, e === "none" ? "Not Stated" : e]);
  const stItems = ["active", "structural", "not-applicable"].map(x => [x, STATUS_LABEL[x]]);
  const roleItems = [...new Set([...counts.ro.keys(), ...st.ro])].sort().map(x => [x, title(x)]);
  const oneSubj = st.s.size === 1 ? SUBJ.get([...st.s][0]) : null;
  const areaItems = oneSubj ? oneSubj.areas.map(a => [a.title, a.title]) : [];
  const courseItems = oneSubj && oneSubj.courses ? [...new Set(oneSubj.courses.map(c => tcase(c.title)))].map(t => [t, t]) : [];
  const clusterItems = oneSubj && oneSubj.clusters ? oneSubj.clusters.map(c => [c.title, c.title]) : [];
  const grades = Array.from({length: 13}, (_, g) => {
    const n = counts.g.get(g) || 0, on = st.g.has(g);
    return `<button type="button" data-grade="${g}" data-fk="g:${g}" aria-pressed="${on}" ${n === 0 && !on ? "disabled" : ""} title="${n} results">${glab(g)}</button>`;
  }).join("");
  side.innerHTML = `
    <input class="sideq" id="sq" type="search" placeholder="Search code or words" aria-label="Search standards" value="${esc(st.q)}" autocomplete="off">
    ${group("s", "Subject", `<div class="opts tall">${optList("s", subjItems, st, counts.s)}</div>`)}
    ${group("g", "Grade", `<div class="grades">${grades}</div>`)}
    ${group("t", "Record Type", `<div class="opts">${optList("t", typeItems, st, counts.t)}</div>`)}
    ${counts.ct.size || st.ct.size ? group("ct", "Contains", `<div class="opts">${optList("ct", [["ex", "Examples"], ["req", "A Required List"]], st, counts.ct)}</div>`) : ""}
    ${group("e", "Edition", `<div class="opts">${optList("e", edItems, st, counts.e)}</div>`)}
    ${group("st", "Status", `<div class="opts">${optList("st", stItems, st, counts.st)}</div>`)}
    ${areaItems.length ? group("a", "Area", `<div class="opts">${optList("a", areaItems, st, counts.a)}</div>`) : ""}
    ${courseItems.length ? group("co", st.s.has("social-studies") ? "High School Course" : "High School Topic", `<div class="opts">${optList("co", courseItems, st, counts.co)}</div>`) : ""}
    ${clusterItems.length ? group("cl", "Career Cluster", `<div class="opts">${optList("cl", clusterItems, st, counts.cl)}</div>`) : ""}
    ${roleItems.length ? group("ro", "Record Role", `<div class="opts">${optList("ro", roleItems, st, counts.ro)}</div>`) : ""}
    ${group("leaf", "Hierarchy", `<label class="opt"><input type="checkbox" data-leaf="1" data-fk="leaf" ${st.leaf ? "checked" : ""}><span>Only Records Without Children</span><span class="n">${nf.format(counts.leaf)}</span></label>`)}
    <p><button class="linkbtn" type="button" id="clear">Clear All Filters</button></p>`;
  side.querySelectorAll("details.fgroup").forEach(g => {
    const key = g.dataset.g, opts = g.querySelector(".opts");
    if (!opts || opts.querySelectorAll(".opt").length <= 10 || key === "s") return;
    const inp = document.createElement("input");
    inp.type = "search"; inp.className = "fsearch"; inp.dataset.fs = key; inp.autocomplete = "off";
    inp.placeholder = "Filter This List"; inp.setAttribute("aria-label", "Filter the " + g.querySelector("summary").textContent.trim() + " list");
    inp.value = fsText[key] || "";
    opts.parentNode.insertBefore(inp, opts);
    applyFs(g);
  });
  side.scrollTop = sideScroll;
  if (focusKey) { const el = side.querySelector(`[data-fk="${CSS.escape(focusKey)}"]`); if (el && !el.disabled) el.focus({preventScroll: true}); }

  const pages = Math.max(1, Math.ceil(out.length / st.n));
  const pg = Math.min(st.pg, pages);
  const slice = out.slice((pg - 1) * st.n, pg * st.n);
  const sortKey = st.sort || (terms.length ? "rel" : "order");
  const th = (key, label) => `<th scope="col" ${sortKey === key ? `aria-sort="${st.dir === "desc" ? "descending" : "ascending"}"` : ""}><button type="button" data-sort="${key}">${label}${sortKey === key ? ico(st.dir === "desc" ? "arrow-down" : "arrow-up") : ""}</button></th>`;
  const chips = [];
  if (st.q) chips.push(["q", "", `Search: ${st.q}`]);
  for (const k of ["s", "g", "t", "e", "a", "co", "cl", "ro", "ct"]) for (const v of st[k]) {
    const lab = k === "s" ? SUBJ.get(v)?.name : k === "g" ? "Grade " + glab(+v) : k === "t" ? TYPE_LABEL[v] : k === "ro" ? title(v) : k === "ct" ? (v === "ex" ? "Has Examples" : "Has a Required List") : v === "none" ? "Edition not stated" : k === "e" ? "Edition " + v : v;
    chips.push([k, v, lab]);
  }
  if (!(st.st.size === 1 && st.st.has("active"))) for (const v of st.st) chips.push(["st", v, STATUS_LABEL[v]]);
  if (st.leaf) chips.push(["leaf", "", "Only Records Without Children"]);

  const oneS = st.s.size === 1;
  const rowsHtml = slice.map(r => {
    const subj = META.subjects[r.si];
    const trail = [r.cluster, r.area, r.course].filter(Boolean).join(", ");
    const txt = r.lab.length > 520 ? r.lab.slice(0, 520) + "…" : r.lab;
    return `<tr style="--rc:${scol(r.si)}">
      <td class="code"><a href="${qs({id: r.i})}">${highlight(r.c || "No Code", terms)}</a></td>
      <td class="stmt"><a href="${qs({id: r.i})}"><span class="clamp${r.hd ? " hd" : ""}">${highlight(txt, terms)}</span></a>${r.desc ? `<div class="desc">${highlight(clip(r.desc, 260), terms)}</div>` : ""}${trail ? `<div class="trail">${esc(trail)}</div>` : ""}</td>
      ${oneS ? "" : `<td class="nowrap"><span class="sbadge" style="--sc:${scol(r.si)}">${sico(subj.slug)}${esc(subj.name)}</span></td>`}
      <td class="nowrap">${esc(fmtGrades(r.g))}</td>
      <td class="muted nowrap">${esc(TYPE_LABEL[r.k])}</td>
      <td class="muted nowrap">${esc(r.e || "Not Stated")}</td></tr>`;
  }).join("");

  const res = document.getElementById("results");
  res.innerHTML = `
    <div class="tools">
      <div class="count">${nf.format(out.length)} ${out.length === 1 ? "Result" : "Results"}<small>of ${nf.format(ROWS.length)} records</small></div>
      <div class="tool-set">
        <button type="button" class="btn filter-toggle" id="ftoggle">${ico("funnel")}Filters</button>
        <label>Sort <select id="sortsel">${[["rel", "Relevance"], ["order", "Catalog Order"], ["code", "Code"], ["title", "Statement"], ["subject", "Subject"], ["grade", "Grade"], ["type", "Record Type"], ["edition", "Edition"]].filter(o => o[0] !== "rel" || terms.length).map(o => `<option value="${o[0]}" ${o[0] === sortKey ? "selected" : ""}>${o[1]}</option>`).join("")}</select></label>
        <label>Show <select id="nsel">${[25, 50, 100, 200].map(n => `<option ${n === st.n ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <button type="button" class="btn" id="dens" aria-pressed="${dense()}" title="Show one line per record">${ico("rows")}${dense() ? "Comfortable" : "Compact"}</button>
        <button type="button" class="btn" id="csv">${ico("download-simple")}Export CSV</button>
      </div>
    </div>
    ${chips.length ? `<div class="active" aria-label="Active filters">${chips.map(c => `<button type="button" data-rm="${c[0]}" data-v="${esc(c[1])}">${esc(c[2])}${ico("x")}</button>`).join("")}<button type="button" class="linkbtn" id="clear2">Clear All</button></div>` : ""}
    ${out.length ? `<div class="tablewrap"><table class="table${dense() ? " compact" : ""}"><thead><tr>${th("code", "Code")}${th("title", "Standard")}${oneS ? "" : th("subject", "Subject")}${th("grade", "Grades")}${th("type", "Type")}${th("edition", "Edition")}</tr></thead><tbody>${rowsHtml}</tbody></table></div>${pager(pg, pages)}` : `<div class="empty-state card">${ico("folder-dashed")}<div><h2>No Matching Standards</h2><p>Nothing matches these filters and words. Remove a filter or try fewer words.</p><button type="button" class="btn" id="clear2">Clear All Filters</button></div></div>`}`;
  const total = out.length;
  res._export = out;
  setTitle(`Browse, ${nf.format(total)} results`);
  document.querySelectorAll("[data-nav]").forEach(a => a.removeAttribute("aria-current"));
  document.querySelector('[data-nav="browse"]').setAttribute("aria-current", "page");
}
function pager(pg, pages) {
  if (pages <= 1) return "";
  const items = new Set([1, pages]);
  for (let i = pg - 2; i <= pg + 2; i++) if (i >= 1 && i <= pages) items.add(i);
  const list = [...items].sort((a, b) => a - b);
  let h = `<nav class="pager" aria-label="Pages"><button type="button" data-pg="${pg - 1}" ${pg === 1 ? "disabled" : ""}>${ico("arrow-left")}Prev</button>`;
  let last = 0;
  for (const i of list) { if (i - last > 1) h += `<span class="gap">…</span>`; h += `<button type="button" data-pg="${i}" ${i === pg ? 'aria-current="page"' : ""}>${i}</button>`; last = i; }
  return h + `<button type="button" data-pg="${pg + 1}" ${pg === pages ? "disabled" : ""}>Next${ico("arrow-right")}</button></nav>`;
}
function browseEvents() {
  app.addEventListener("change", e => {
    if (readState().v !== "browse") return;
    const st = readState(), t = e.target;
    if (t.id === "sortsel") { st.sort = t.value; st.dir = (t.value === "rel" || t.value === "order") ? "asc" : st.dir; st.pg = 1; return go(stateToURL(st)); }
    if (t.id === "nsel") { st.n = +t.value; st.pg = 1; return go(stateToURL(st)); }
    if (t.dataset.leaf) { st.leaf = t.checked; st.pg = 1; return go(stateToURL(st)); }
    if (t.dataset.f) { const set = st[t.dataset.f]; t.checked ? set.add(t.value) : set.delete(t.value);
      if (t.dataset.f === "s") { st.a.clear(); st.co.clear(); st.cl.clear(); }
      st.pg = 1; go(stateToURL(st)); }
  });
  let timer;
  app.addEventListener("input", e => {
    if (e.target.classList && e.target.classList.contains("fsearch")) { fsText[e.target.dataset.fs] = e.target.value; applyFs(e.target.closest("details.fgroup")); return; }
    if (e.target.id !== "sq") return;
    clearTimeout(timer);
    const v = e.target.value;
    timer = setTimeout(() => { const st = readState(); st.q = v; st.pg = 1; if (st.sort === "rel" && !v) st.sort = ""; go(stateToURL(st), true); document.getElementById("sq")?.focus(); const el = document.getElementById("sq"); if (el) el.setSelectionRange(v.length, v.length); }, 180);
  });
  app.addEventListener("click", e => {
    const tr = e.target.closest(".table tbody tr");
    if (tr && !e.target.closest("a,button") && !(window.getSelection && String(window.getSelection()))) { const a = tr.querySelector("td.code a"); if (a) { a.click(); return; } }
    const b = e.target.closest("button"); if (!b || readState().v !== "browse") return;
    const st = readState();
    if (b.dataset.grade !== undefined) { const g = +b.dataset.grade; st.g.has(g) ? st.g.delete(g) : st.g.add(g); st.pg = 1; return go(stateToURL(st)); }
    if (b.dataset.sort) { const k = b.dataset.sort, cur = st.sort || (st.q ? "rel" : "order"); st.dir = cur === k && st.dir === "asc" ? "desc" : "asc"; st.sort = k; st.pg = 1; return go(stateToURL(st)); }
    if (b.dataset.pg) { st.pg = +b.dataset.pg; go(stateToURL(st)); return window.scrollTo(0, 0); }
    if (b.dataset.rm) { const k = b.dataset.rm; if (k === "q") st.q = ""; else if (k === "leaf") st.leaf = false; else if (k === "g") st.g.delete(+b.dataset.v); else if (k === "st") { st.st.delete(b.dataset.v); } else st[k].delete(b.dataset.v); st.pg = 1; return go(stateToURL(st)); }
    if (b.id === "clear" || b.id === "clear2") return go("?v=browse");
    if (b.id === "ftoggle") return document.getElementById("side").classList.toggle("open");
    if (b.id === "csv") exportCSV();
    if (b.id === "dens") { try { localStorage.setItem("std-density", dense() ? "comfortable" : "compact"); } catch (err) {} renderBrowse(readState()); }
  });
  app.addEventListener("toggle", e => { const d = e.target; if (d.dataset && d.dataset.g) d.open ? openGroups.add(d.dataset.g) : openGroups.delete(d.dataset.g); }, true);
}
function exportCSV() {
  const out = document.getElementById("results")._export || [];
  const head = ["id", "code", "subject", "edition", "grades", "record_type", "status", "area", "statement", "description"];
  const lines = [head.join(",")].concat(out.map(r => [r.i, r.c, META.subjects[r.si].name, r.e, fmtGrades(r.g), r.k, r.s, r.area, r.lab, r.desc].map(csvCell).join(",")));
  const blob = new Blob(["﻿" + lines.join("\r\n")], {type: "text/csv"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "michigan-standards.csv"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------- views: record ---------- */
async function viewRecord() {
  const st = readState();
  if (!rowsReady) app.innerHTML = `<div class="wrap"><p class="loading">Loading the record.</p></div>`;
  await loadRows();
  const r = BY_ID.get(st.id);
  if (!r) { setTitle("Not Found"); app.innerHTML = `<div class="wrap"><p class="empty">No record has the id ${esc(st.id)}. <a href="?v=browse">Browse all standards</a>.</p></div>`; return; }
  const subj = META.subjects[r.si];
  const anc = ancestors(r);
  const kids = KIDS.get(r.i) || [];
  const sibs = r.p ? KIDS.get(r.p) || [] : [];
  const parent = r.p ? BY_ID.get(r.p) : null;
  const at = sibs.indexOf(r), prev = at > 0 ? sibs[at - 1] : null, next = at >= 0 && at < sibs.length - 1 ? sibs[at + 1] : null;
  setTitle((r.c ? r.c + " " : "") + r.lab.slice(0, 70));
  const groupName = x => /^Grouping for /i.test(x.t) ? (x.c || x.t) : nice(x.t);
  /* A code always travels with its name: "C3.2 Structure and Functions of ...". */
  const withCode = (x, n) => `${x.c && !/^Grouping for /i.test(x.t) ? `<code class="cd">${esc(x.c)}</code> ` : ""}${esc(clip(groupName(x), n))}`;
  const isCte = r.sub === "career-technical-education";
  const crumbs = [`<a href="/">Standards</a>`, `<a href="${qs({v: "browse", s: r.sub})}">${esc(subj.name)}</a>`]
    .concat(anc.filter(a => a.d > (isCte ? 2 : 3)).map(a => `<a href="${qs({id: a.i})}">${withCode(a, 42)}</a>`));
  const upRow = parent && parent.d > (isCte ? 2 : 3) ? parent : null;
  const back = `<a class="crumb-back" href="${upRow ? qs({id: upRow.i}) : qs({v: "browse", s: r.sub})}">${ico("arrow-left")}<span>${upRow ? withCode(upRow, 60) : esc(subj.name)}</span></a>`;
  const apiUrl = `${SITE}/api/v1/standards/${r.i}.json`;
  const permalink = `${SITE}/${qs({id: r.i})}`;
  const kidsHtml = kids.slice(0, 250).map(k => `<a href="${qs({id: k.i})}"${k.c ? "" : ' class="nocode"'}>${rowInner(k, 240)}</a>`).join("");
  const stClass = r.s === "active" ? "ok" : r.s === "structural" ? "structural" : "na";
  /* A named heading shows its title, with its text as the description. A statement shows its first paragraph, with the rest (such as examples) below. */
  const P = r.hd ? null : parseText(r.text);
  const hdParas = r.hd ? r.desc.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean) : [];
  const lead = r.hd ? r.lab : nice(P.lead || r.lab);
  const more = r.hd ? hdParas : P.other;
  const reqList = r.hd ? [] : P.req, exGroups = r.hd ? [] : P.ex, noteList = r.hd ? [] : P.notes;
  const size = lead.length <= 100 ? "short" : lead.length <= 240 ? "mid" : "long";
  setDesc(clip(`${subj.name}, ${gradeLabel(r.g)}: ${lead}`, 158));
  const exTitle = exGroups.every(g => !g.title || /examples?/i.test(g.title)) ? "Examples" : "Examples and Guidance";
  const exHtml = exGroups.length ? `<section class="section"><h2>${exTitle}</h2><p class="sub">Illustrations given with the standard. The standard is not limited to these.</p><div class="card exblock">${exGroups.map(g => `<div class="exg">${g.title ? `<h3>${esc(g.title)}</h3>` : ""}${g.items.length === 1 ? `<p>${esc(g.items[0])}.</p>` : `<ul class="exl${g.items.some(i => i.length > 48) ? " wide" : ""}">${g.items.map(i => `<li>${esc(i)}</li>`).join("")}</ul>`}${g.notes.map(n => `<p class="exn">${esc(n)}</p>`).join("")}</div>`).join("")}</div></section>` : "";

  let sibHtml = "";
  if (sibs.length > 1) {
    const others = sibs.filter(x => x !== r);
    const span = 12, lo = Math.max(0, Math.min(at - 5, others.length - span)), hi = Math.min(others.length, lo + span);
    const rows = others.slice(lo, hi).map(s => `<a href="${qs({id: s.i})}"${s.c ? "" : ' class="nocode"'}>${rowInner(s, 150)}</a>`).join("");
    sibHtml = `<section class="section"><details class="acc"><summary><span class="at"><span class="ah">Related Standards</span><span class="as">${parent ? `${withCode(parent, 90)}: ` : ""}${nf.format(others.length)} ${others.length === 1 ? "other" : "others"} in the same group</span></span>${ico("caret-down")}</summary><div class="kids">${rows}</div>${others.length > hi - lo ? `<p class="hint">Showing ${hi - lo} of ${nf.format(others.length)}. <a href="${qs({v: "tree", s: r.sub, focus: r.i})}">Open the hierarchy</a> to see them all.</p>` : ""}</details></section>`;
  }
  const nav = (prev || next) ? `<nav class="rec-nav" aria-label="Previous and next standard">${prev ? `<a href="${qs({id: prev.i})}" rel="prev" title="${esc(clip(prev.lab, 140))}">${ico("arrow-left")}${esc(prev.c || clip(prev.lab, 24))}</a>` : "<span></span>"}${next ? `<a href="${qs({id: next.i})}" rel="next" title="${esc(clip(next.lab, 140))}">${esc(next.c || clip(next.lab, 24))}${ico("arrow-right")}</a>` : ""}</nav>` : "";

  app.innerHTML = `<div class="wrap rec" style="--scope:${scol(r.si)}">
    <nav class="crumbs" aria-label="Breadcrumb"><div class="crumbs-full">${crumbs.join('<span class="sep">/</span>')}</div>${back}</nav>
    <div class="rec-grid">
      <article>
        <header class="rec-head">
          ${r.c ? `<span class="code">${esc(r.c)}</span>` : ""}
          <h1 class="${size}">${esc(lead)}</h1>${reqList.length === 1 ? `<p class="req1">${esc(reqList[0])}</p>` : reqList.length ? `<ul class="req">${reqList.map(i => `<li>${esc(i)}</li>`).join("")}</ul>` : ""}${more.length ? `<div class="rec-more">${more.map(p => `<p>${esc(p)}</p>`).join("")}</div>` : ""}
          ${noteList.length ? `<div class="rec-notes">${noteList.map(n => `<p>${esc(n)}</p>`).join("")}</div>` : ""}
          <div class="meta"><span class="badge ${stClass}">${esc(STATUS_LABEL[r.s] || r.s)}</span><span class="badge">${esc(gradeLabel(r.g))}</span>${r.e ? `<span class="badge">${esc(r.e)} Edition</span>` : ""}${nav}</div>
        </header>
        ${exHtml}
        <div id="extra"></div>
        ${kids.length ? `<section class="section"><h2>Contains ${nf.format(kids.length)} ${kids.length === 1 ? "Record" : "Records"}</h2><div class="kids">${kidsHtml}</div>${kids.length > 250 ? `<p class="hint">Showing the first 250. <a href="${qs({v: "tree", s: r.sub, focus: r.i})}">Open the hierarchy</a> for all of them.</p>` : ""}</section>` : ""}
        ${sibHtml}
        <section class="section"><h2>Source</h2><ul class="srclist card" id="srcs"><li>Loading source.</li></ul>${r.sub === "advanced-placement" ? `<p class="hint">Text from the College Board AP Course and Exam Description. © College Board. AP is a registered trademark of the College Board, which does not endorse this site. Open the source link for the official document.</p>` : ""}</section>
      </article>
      <aside class="card sidecard">
        <h2>About This Standard</h2>
        <dl class="facts">
          <div><dt>Subject</dt><dd><a class="sbadge" style="--sc:${scol(r.si)}" href="${qs({v: "browse", s: r.sub})}">${sico(r.sub)}${esc(subj.name)}</a></dd></div>
          <div${(subj.framework || "").length > 30 ? ' class="stack"' : ""}><dt>Framework</dt><dd>${esc(subj.framework || "")}</dd></div>
          <div><dt>Type</dt><dd>${esc(TYPE_LABEL[r.k])}</dd></div>
          <div><dt>Grades</dt><dd>${esc(gradeLabel(r.g))}</dd></div>
          ${r.e ? `<div><dt>Edition</dt><dd>${esc(r.e)}</dd></div>` : ""}
          ${r.c ? `<div><dt>Code</dt><dd><code>${esc(r.c)}</code></dd></div>` : ""}
          ${parent ? `<div><dt>Part Of</dt><dd><a href="${qs({id: parent.i})}">${withCode(parent, 90)}</a></dd></div>` : ""}
          ${at >= 0 && sibs.length > 1 ? `<div><dt>Position</dt><dd>${at + 1} of ${nf.format(sibs.length)} in its group</dd></div>` : ""}
          ${kids.length ? `<div><dt>Contains</dt><dd>${nf.format(kids.length)} ${kids.length === 1 ? "record" : "records"}</dd></div>` : ""}
          ${exGroups.length ? `<div><dt>Examples</dt><dd>${exGroups.reduce((n, g) => n + g.items.length, 0)} in ${exGroups.length} ${exGroups.length === 1 ? "group" : "groups"}</dd></div>` : ""}
          ${r.area ? `<div><dt>Area</dt><dd><a href="${qs({v: "browse", s: r.sub, a: r.area})}">${esc(r.area)}</a></dd></div>` : ""}
          ${r.course ? `<div><dt>Course</dt><dd><a href="${qs({v: "browse", s: r.sub, co: r.course})}">${esc(r.course)}</a></dd></div>` : ""}
          ${r.cluster ? `<div><dt>Cluster</dt><dd>${esc(r.cluster)}</dd></div>` : ""}
          ${r.r ? `<div><dt>Role</dt><dd>${esc(title(r.r))}</dd></div>` : ""}
          ${r.f ? `<div><dt>Proficiency</dt><dd>${esc(r.f)}</dd></div>` : ""}
          <div class="idrow"><dt>Id</dt><dd><code class="idc">${esc(r.i).replace(/([.\-])/g, "$1<wbr>")}</code></dd></div>
        </dl>
        <div class="actions">
          <button class="btn" type="button" data-copy="${esc(permalink)}" title="Copy the address of this page">${ico("link-simple")}Copy Link</button>
          <button class="btn" type="button" data-copy="${esc(`${subj.framework}${r.e ? " (" + r.e + ")" : ""}${r.c ? ", " + r.c : ""}. Michigan Department of Education. Retrieved from InquiryForge Michigan Standards, ${permalink}`)}" title="Copy a citation for this standard">${ico("quotes")}Cite</button>
          <a class="btn" href="${qs({v: "tree", s: r.sub, focus: r.i})}" title="Show this standard in the hierarchy">${ico("tree-structure")}Hierarchy</a>
          <a class="btn" href="${apiUrl}" title="Open this record as JSON">${ico("brackets-curly")}Open JSON</a>
          <a class="btn wide" id="ghlink" href="${REPO}">${ico("github-logo")}View on GitHub</a>
          <a class="btn wide" href="${REPO}/issues/new?title=${encodeURIComponent("Data issue: " + (r.c || r.i))}&body=${encodeURIComponent(`Record: ${permalink}\nId: ${r.i}\n\nWhat looks wrong, and what does the source say?\n`)}" title="Report a problem with this record on GitHub">${ico("flag")}Report a Problem</a>
        </div>
      </aside>
    </div></div>`;
  window.scrollTo(0, 0);
  try {
    const d = await fetchJSON(`api/v1/standards/${r.i}.json`);
    if (readState().id !== r.i) return;
    const extra = [];
    if (d.notes && d.notes.length) extra.push(`<div class="note">${d.notes.map(esc).join("<br>")}</div>`);
    if (d.source_variants && d.source_variants.length) extra.push(`<section class="section"><h2>Printed Variants</h2><ul class="srclist card">${d.source_variants.map(v => `<li>Page ${esc(v.page)}: ${esc(v.text)}</li>`).join("")}</ul></section>`);
    if (d.related_competency_ids && d.related_competency_ids.length) extra.push(`<section class="section"><h2>Also Aligned To</h2><div class="kids">${d.related_competency_ids.map(id => { const x = BY_ID.get(id); return x ? `<a href="${qs({id})}"><span class="c">${esc(x.c || "")}</span><span>${esc(x.t)}</span></a>` : ""; }).join("")}</div></section>`);
    document.getElementById("extra").innerHTML = extra.join("");
    const srcs = d.source.map(s => {
      const pgs = s.pages || [];
      const links = pgs.map((p, i) => s.page_urls ? `<a class="btn sm" href="${esc(s.page_urls[i])}">${pgs.length === 1 ? "Open Page " : "Page "}${esc(p)}${ico("arrow-square-out")}</a>` : "").join("");
      const sheet = s.sheet ? `Sheet ${esc(s.sheet)}${s.cells ? ", cells " + esc(s.cells.slice(0, 6).join(", ")) + (s.cells.length > 6 ? ", and more" : "") : ""}` : "";
      const meta = [pgs.length ? (pgs.length === 1 ? "Page " : "Pages ") + esc(pgs.join(", ")) : "", sheet].filter(Boolean).join("; ");
      const open = !links && s.url ? `<a class="btn sm" href="${esc(s.url)}">Open Document${ico("arrow-square-out")}</a>` : "";
      return `<li class="src"><span class="srci">${ico("file-text")}</span><div class="srcb"><span class="srct">${esc(s.title || s.source_id)}</span><span class="srcmeta">${meta}</span></div><span class="srcact">${links}${open}</span></li>`;
    });
    const gh = document.getElementById("ghlink"); if (gh) gh.href = d.links.record;
    document.getElementById("srcs").innerHTML = srcs.join("") || `<li>No source recorded.</li>`;
  } catch (err) { const el = document.getElementById("srcs"); if (el) el.innerHTML = `<li>The source details could not be loaded. <a href="${REPO}">See the repository</a>.</li>`; }
}

/* ---------- views: hierarchy ---------- */
async function viewTree() {
  setTitle("Hierarchy");
  if (!rowsReady) app.innerHTML = `<div class="wrap"><p class="loading" id="prog">Loading the standards.</p></div>`;
  await loadRows();
  const st = readState(), P = new URLSearchParams(location.search);
  const slug = [...st.s][0] || META.subjects[0].slug;
  const subj = SUBJ.get(slug);
  const root = ROWS.find(r => r.sub === slug && r.d === 2);
  const subjRows = ROWS.filter(r => r.sub === slug && r.d > 2);
  const gradesHave = Array.from({length: 13}, (_, g) => g).filter(g => subjRows.some(r => r.g.includes(g)));
  const typesHave = TYPE_ORDER.filter(t => subjRows.some(r => r.k === t));
  const areas = [...new Set(subjRows.map(r => r.area).filter(Boolean))].sort((x, y) => coll.compare(x, y));
  const courses = [...new Set(subjRows.map(r => r.course).filter(Boolean))].sort((x, y) => coll.compare(x, y));
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${String(v) === String(cur) ? "selected" : ""}>${esc(l)}</option>`;
  const f0 = {q: st.q, g: [...st.g][0] ?? "", t: [...st.t][0] || "", a: [...st.a][0] || "", co: [...st.co][0] || "", only: P.get("only") === "1"};
  app.innerHTML = `<div class="wrap treewrap">
    <h1>Hierarchy</h1>
    <div class="treebar"><label for="tsub" class="skip">Subject</label><select id="tsub">${META.subjects.map(s => `<option value="${s.slug}" ${s.slug === slug ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select>
    <a class="btn" href="${qs({v: "browse", s: slug})}">Browse as a Table</a></div>
    <div class="treefilters" id="tf" role="search" aria-label="Filter this hierarchy">
      <input class="field" id="tq2" type="search" placeholder="Find in ${esc(subj.name)}" aria-label="Find in this hierarchy" value="${esc(f0.q)}" autocomplete="off">
      <select id="tg" aria-label="Grade">${opt("", "Any Grade", f0.g)}${gradesHave.map(g => opt(g, g === 0 ? "Kindergarten" : "Grade " + g, f0.g)).join("")}</select>
      <select id="tt" aria-label="Record Type">${opt("", "Any Record Type", f0.t)}${typesHave.map(t => opt(t, TYPE_LABEL[t], f0.t)).join("")}</select>
      ${areas.length > 1 ? `<select id="ta" aria-label="Area">${opt("", "Any Area", f0.a)}${areas.map(x => opt(x, clip(x, 60), f0.a)).join("")}</select>` : ""}
      ${courses.length ? `<select id="tc" aria-label="${subj.slug === "social-studies" ? "High School Course" : "High School Topic"}">${opt("", subj.slug === "social-studies" ? "Any Course" : "Any Topic", f0.co)}${courses.map(x => opt(x, clip(x, 60), f0.co)).join("")}</select>` : ""}
      <label class="chk"><input type="checkbox" id="tonly" ${f0.only ? "checked" : ""}><span>Active Standards Only</span></label>
      <button type="button" class="linkbtn" id="tclear">Clear Filters</button>
    </div>
    <div class="treetools"><p class="treesum" id="tsum" role="status" aria-live="polite"></p><span class="treebtns"><button type="button" class="linkbtn" id="texp">Expand All</button><button type="button" class="linkbtn" id="tcol">Collapse All</button></span></div>
    <div class="card treecard"><ul class="tree" id="tree"></ul></div></div>`;
  const tree = document.getElementById("tree"), sum = document.getElementById("tsum");
  let kidsOf = r => KIDS.get(r.i) || [], hits = null, terms = [];
  const mk = r => {
    const kids = kidsOf(r);
    const li = document.createElement("li");
    const ctx = hits && !hits.has(r.i);
    li.innerHTML = `<div class="tn${ctx ? " ctx" : ""}">${kids.length ? `<button type="button" aria-expanded="false" aria-label="Expand">${ico("caret-right")}</button>` : `<span class="sp"></span>`}<div class="lbl">${r.c ? `<span class="cc">${terms.length && !ctx ? highlight(r.c, terms) : esc(r.c)}</span>` : ""}<a href="${qs({id: r.i})}">${terms.length && !ctx ? highlight(clip(r.lab, 200), terms) : esc(clip(r.lab, 200))}</a>${kids.length ? `<span class="ct">${nf.format(kids.length)} ${kids.length === 1 ? "Item" : "Items"}</span>` : ""}</div></div>`;
    li._row = r;
    return li;
  };
  const expand = li => {
    const b = li.querySelector(":scope > .tn > button");
    if (!b || li._open) return;
    const ul = document.createElement("ul");
    kidsOf(li._row).forEach(k => ul.appendChild(mk(k)));
    li.appendChild(ul); li._open = true;
    b.innerHTML = ico("caret-down"); b.setAttribute("aria-expanded", "true"); b.setAttribute("aria-label", "Collapse");
  };
  const collapse = li => {
    const b = li.querySelector(":scope > .tn > button");
    li.querySelector(":scope > ul")?.remove(); li._open = false;
    b.innerHTML = ico("caret-right"); b.setAttribute("aria-expanded", "false"); b.setAttribute("aria-label", "Expand");
  };
  const expandDeep = ul => { for (const li of [...ul.children]) { expand(li); const c = li.querySelector(":scope > ul"); if (c) expandDeep(c); } };
  const read = () => ({
    q: document.getElementById("tq2").value.trim(), g: document.getElementById("tg").value, t: document.getElementById("tt").value,
    a: document.getElementById("ta")?.value || "", co: document.getElementById("tc")?.value || "", only: document.getElementById("tonly").checked,
  });
  const urlFor = f => { const o = {v: "tree", s: slug}; if (f.q) o.q = f.q; if (f.g !== "") o.g = f.g; if (f.t) o.t = f.t; if (f.a) o.a = f.a; if (f.co) o.co = f.co; if (f.only) o.only = "1"; return qs(o); };
  let first = true;
  const draw = () => {
    const f = read();
    history.replaceState(null, "", urlFor(f));
    terms = parseQuery(f.q);
    const on = !!(f.q || f.g !== "" || f.t || f.a || f.co || f.only);
    tree.innerHTML = "";
    document.getElementById("tclear").hidden = !on;
    if (!on) {
      hits = null; kidsOf = r => KIDS.get(r.i) || [];
      (KIDS.get(root.i) || []).forEach(k => tree.appendChild(mk(k)));
      if (tree.children.length === 1) expand(tree.firstElementChild);
      sum.textContent = `${nf.format(subjRows.length)} records in ${subj.name}.`;
      if (first && st.focus && BY_ID.has(st.focus)) {
        const chain = [...ancestors(BY_ID.get(st.focus)), BY_ID.get(st.focus)].filter(a => a.d > 2);
        let ul = tree, li = null;
        for (const a of chain) {
          li = [...ul.children].find(x => x._row && x._row.i === a.i);
          if (!li) break;
          if (a !== chain[chain.length - 1]) { expand(li); ul = li.querySelector(":scope > ul"); }
        }
        if (li) { li.querySelector(".lbl a").style.fontWeight = "700"; li.scrollIntoView({block: "center"}); }
      }
      first = false;
      return;
    }
    first = false;
    const g = f.g === "" ? null : +f.g;
    const matches = subjRows.filter(r =>
      (!terms.length || terms.every(t => r.h.includes(t))) && (g === null || r.g.includes(g)) && (!f.t || r.k === f.t) &&
      (!f.a || r.area === f.a) && (!f.co || r.course === f.co) && (!f.only || r.s === "active"));
    hits = new Set(matches.map(r => r.i));
    const vis = new Set(hits);
    for (const r of matches) for (const a of ancestors(r)) if (a.d > 2) vis.add(a.i);
    kidsOf = r => (KIDS.get(r.i) || []).filter(k => vis.has(k.i));
    kidsOf(root).forEach(k => tree.appendChild(mk(k)));
    if (matches.length <= 600) expandDeep(tree); else [...tree.children].forEach(expand);
    sum.textContent = matches.length ? `${nf.format(matches.length)} matching ${matches.length === 1 ? "record" : "records"} in ${subj.name}${matches.length > 600 ? ". Narrow the filters to open them all." : "."}` : `No records match. Clear a filter to see more.`;
  };
  let timer;
  document.getElementById("tf").addEventListener("input", e => { if (e.target.id === "tq2") { clearTimeout(timer); timer = setTimeout(draw, 160); } });
  document.getElementById("tf").addEventListener("change", draw);
  document.getElementById("tclear").addEventListener("click", () => {
    document.getElementById("tq2").value = ""; document.getElementById("tonly").checked = false;
    for (const id of ["tg", "tt", "ta", "tc"]) { const el = document.getElementById(id); if (el) { el.selectedIndex = 0; el.dispatchEvent(new Event("change", {bubbles: false})); } }
    draw();
    document.getElementById("tq2").focus();
  });
  document.getElementById("texp").addEventListener("click", () => {
    const n = hits ? tree.querySelectorAll("li").length : subjRows.length;
    if (!hits && subjRows.length > 3000) { sum.textContent = `${nf.format(subjRows.length)} records is too many to open at once. Use the filters to narrow it first.`; return; }
    expandDeep(tree);
  });
  document.getElementById("tcol").addEventListener("click", () => { for (const li of [...tree.children]) if (li._open) collapse(li); });
  tree.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const li = b.closest("li"); li._open ? collapse(li) : expand(li); });
  document.getElementById("tsub").addEventListener("change", e => go(qs({v: "tree", s: e.target.value})));
  draw();
}

/* ---------- routing ---------- */
function route() {
  const st = readState();
  document.body.dataset.view = st.v;
  setDesc("");
  document.querySelectorAll("[data-nav]").forEach(a => a.removeAttribute("aria-current"));
  const nav = {overview: "overview", browse: "browse", tree: "tree", rec: "browse"}[st.v];
  const el = document.querySelector(`[data-nav="${nav}"]`); if (el) el.setAttribute("aria-current", "page");
  if (st.v === "browse") {
    if (app.querySelector("#results") && rowsPromise) { renderBrowse(st); return; }
    return viewBrowse();
  }
  if (st.v === "rec") return viewRecord();
  if (st.v === "tree") return viewTree();
  window.scrollTo(0, 0);
  return viewOverview();
}
document.addEventListener("click", e => {
  const a = e.target.closest("a[href]");
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target) return;
  const h = a.getAttribute("href");
  if (h === "/" || h.startsWith("?")) { e.preventDefault(); history.pushState(null, "", h); route(); }
  if (h === "/" || h.startsWith("?")) window.scrollTo(0, 0);
});
document.addEventListener("click", e => {
  const b = e.target.closest("[data-copy]"); if (!b) return;
  navigator.clipboard.writeText(b.dataset.copy).then(() => { const t = b.innerHTML; b.innerHTML = ico("check") + "Copied"; setTimeout(() => b.innerHTML = t, 1400); });
});
document.addEventListener("submit", e => {
  const f = e.target.closest("form.topsearch, form.searchbox"); if (!f) return;
  e.preventDefault();
  const q = f.querySelector("input[name=q]").value.trim();
  go(qs({v: "browse", q}));
  window.scrollTo(0, 0);
});
document.addEventListener("keydown", e => {
  if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target; if (t && /^(input|select|textarea)$/i.test(t.tagName)) return;
  const box = document.getElementById("sq") || document.getElementById("hq") || document.getElementById("tq");
  if (box && box.offsetParent !== null) { e.preventDefault(); box.focus(); }
});
window.addEventListener("popstate", route);
document.querySelectorAll(".top nav a").forEach(a => { if (a.dataset.nav === "api" && location.pathname.startsWith("/api")) a.setAttribute("aria-current", "page"); });
browseEvents();
route();
})();
