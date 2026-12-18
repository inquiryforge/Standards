"""Extract the required course content from a College Board AP Course and Exam Description PDF.

AP World History: Modern and AP U.S. History share one layout: units, topics, a suggested skill and thematic focus,
learning objectives, and key concepts or historical developments with printed KC codes. This reads the PDF's text
blocks with PyMuPDF and writes sources/ap/<course>.json. Run: python tools/ap_extract.py <pdf> <course> <out.json>
The PDFs encode many word spaces as U+0003; they are converted to spaces. No other text is altered.
Requires PyMuPDF (pip install pymupdf). Not needed to validate or build the site.
"""
import sys, re, json, collections
import pymupdf

def clean(s):
    s = s.replace("\ufffd", "").replace("\u00ad", "")
    return re.sub(r"\s+", " ", s).strip()

def line_text(line):
    """The PDFs encode many word spaces as U+0003; real spaces are kept, nothing is guessed from glyph gaps."""
    out = []
    for sp in line["spans"]:
        for ch in sp["chars"]:
            c = ch["c"]
            out.append(" " if c in ("\u0003", "\u00a0") else c)
    return re.sub(r"\s+", " ", "".join(out)).strip()

def join_lines(lines):
    """Join wrapped lines with a space; a hyphen ending a line followed by a lowercase letter is a compound word split at its hyphen."""
    out = ""
    for l in lines:
        if out and out.endswith("-") and l[:1].islower(): out += l
        else: out = (out + " " + l) if out else l
    return out

def page_blocks(page):
    d = page.get_text("rawdict")
    res = []
    for b in d["blocks"]:
        if b["type"] != 0: continue
        lines = [line_text(l) for l in b["lines"]]
        lines = [l for l in lines if l]
        if not lines: continue
        sizes = [sp["size"] for l in b["lines"] for sp in l["spans"]]
        fonts = [sp["font"] for l in b["lines"] for sp in l["spans"]]
        res.append({"x0": round(b["bbox"][0]), "y0": round(b["bbox"][1]), "x1": round(b["bbox"][2]), "y1": round(b["bbox"][3]),
                    "lines": lines, "text": join_lines(lines), "size": round(max(sizes), 1), "bold": any("Bold" in f or "bold" in f for f in fonts)})
    return res

# ---------- extraction ----------
def load(pdf):
    doc = pymupdf.open(pdf)
    pages = []
    for i, p in enumerate(doc):
        pages.append(page_blocks(p))
    return pages

def parse(pdf, course):
    pages = load(pdf)
    R = clean
    topics = collections.OrderedDict()        # code -> dict
    units = {}                                # n -> title
    cur_unit = None; cur_topic = None; cur_theme = None; cur_lo = None
    def topic(code, title=None, page=None, unit=None):
        t = topics.get(code)
        if t is None:
            t = topics[code] = {"code": code, "title": "", "unit": unit or int(code.split(".")[0]), "page": page, "skill": None, "themes": [], "los": [], "kcs": [], "examples": []}
        if title and not t["title"]: t["title"] = title
        return t
    stats = collections.Counter()
    for pn, blocks in enumerate(pages, 1):
        # unit digit + running title
        for b in blocks:
            if re.fullmatch(r"\d{1,2}", b["text"]) and b["size"] > 20 and b["y0"] < 90: cur_unit = int(b["text"])
        if cur_unit is None: continue
        for b in blocks:
            mt = re.match(r"^(\d{1,2}) ([A-Z][^\d].*)$", b["text"])
            if mt and b["size"] > 20 and b["y0"] < 90 and int(mt.group(1)) == cur_unit: units[cur_unit] = clean(mt.group(2)); continue
            if cur_unit in units: continue
            if b["size"] == 13.0 and b["y0"] < 80 and b["bold"] and not re.match(r"^(UNIT|Course Framework)", b["text"]):
                tt = re.sub(r"\s*UNIT\s*$", "", b["text"]).strip()
                tt = re.sub(r"^\d+\s+", "", tt)
                if tt and cur_unit not in units: units[cur_unit] = tt
        # topic header: the 19-point "TOPIC x.y" block; its title is the 30-point block
        hdr = [b for b in blocks if b["size"] >= 15 and re.match(r"^TOPIC \d+\.\d+", b["text"])]
        if hdr:
            hm = re.match(r"^TOPIC (\d+\.\d+)", hdr[0]["text"])
            ttl = [b for b in blocks if b["size"] >= 28]
            ttl.sort(key=lambda b: (b["y0"], b["x0"]))
            cur_topic = topic(hm.group(1), R(" ".join(t["text"] for t in ttl)) if ttl else None, pn)
            cur_theme = None
        # sidebar region from markers
        marks = [b for b in blocks if b["text"].startswith(("SUGGESTED SKILL", "ILLUSTRATIVE EXAMPLES")) and b["size"] < 9]
        side = None
        merged = [h for h in blocks if "SUGGESTED SKILL" in h["text"] and h["size"] >= 15]
        if marks or merged:
            x = min(m["x0"] for m in (marks + merged))
            side = (x - 6, x + 85)
        in_side = lambda b: side and side[0] <= b["x0"] <= side[1] and 85 <= b["y0"] <= 745
        # ---- sidebar
        if side:
            sb = sorted([b for b in blocks if in_side(b) and b["size"] < 15], key=lambda b: (b["y0"], b["x0"]))
            mode = "skill" if merged else None; skill = {}; ex = None; target = cur_topic
            # an echo header names the topic this sidebar belongs to
            for b in sb:
                m = re.match(r"^TOPIC (\d+\.\d+)\s*(.*)$", b["text"])
                if m and b["size"] < 15:
                    target = topic(m.group(1), R(m.group(2)) or None, pn)
            if target is None: target = cur_topic
            for b in sb:
                t = b["text"]
                if t.startswith("SUGGESTED SKILL"): mode = "skill"; skill = {}; continue
                if t.startswith("ILLUSTRATIVE EXAMPLES"): mode = "ex"; ex = None; continue
                if re.match(r"^TOPIC \d+\.\d+", t) and b["size"] < 15: continue
                if mode == "skill" and target is not None:
                    if re.fullmatch(r"\d\.[A-F]", t): skill["code"] = t
                    elif "name" not in skill: skill["name"] = R(t)
                    else:
                        skill["desc"] = R(t)
                        target["skill"] = dict(skill); mode = None
                elif mode == "ex" and target is not None:
                    if re.match(r"^Bullet", t):
                        item = R(re.sub(r"^Bullet\s*", "", t))
                        if ex is None: ex = {"label": "", "items": []}; target["examples"].append(ex)
                        ex["items"].append(item)
                    elif t.endswith(":"):
                        ex = {"label": R(t), "items": []}; target["examples"].append(ex)
                    else:
                        if ex and ex["items"]: ex["items"][-1] = (ex["items"][-1] + " " + R(t)).strip()
                        elif ex: ex["label"] = (ex["label"] + " " + R(t)).strip()
        # ---- main flow (everything outside the sidebar); only pages that carry the required course content
        if not any(b['text'].startswith(('HISTORICAL DEVELOPMENTS', 'PREVIEW:', 'LEARNING OBJECTIVE')) for b in blocks): continue
        main = [b for b in blocks if not in_side(b)]
        main.sort(key=lambda b: (b["y0"], b["x0"]))
        def below(b, pool, dy=26):
            c = [q for q in pool if q is not b and abs(q["x0"] - b["x0"]) <= 5 and 0 < q["y0"] - b["y0"] <= dy and q["size"] >= 8]
            return min(c, key=lambda q: q["y0"]) if c else None
        for b in main:
            t = b["text"]
            if cur_topic is None: continue
            if t.startswith("THEMATIC FOCUS"):
                nm = clean(t[len("THEMATIC FOCUS"):])
                d = below(b, main, 60)
                th = {"name": R(re.sub(r"\s+[A-Z]{2,4}$", "", nm)), "abbr": (re.search(r"\s([A-Z]{2,4})$", nm) or [None, ""])[1],
                      "desc": R(d["text"]) if d and d["size"] <= 9.5 else ""}
                cur_topic["themes"].append(th); cur_theme = th; stats["themes"] += 1; continue
            m = re.match(r"^Unit (\d+): Learning Objective ([A-Z]+)\s*$", t)
            if m:
                d = below(b, main)
                lo = {"unit": int(m.group(1)), "letter": m.group(2), "text": R(d["text"]) if d else "", "theme": cur_theme["name"] if cur_theme else "", "y": b["y0"], "page": pn}
                cur_topic["los"].append(lo); cur_lo = lo; stats["los"] += 1; continue
            if re.fullmatch(r"KC-[\w.]+", t):
                d = below(b, main)
                kc = {"code": t, "text": R(d["text"]) if d else "", "lo": None, "page": pn, "y": b["y0"]}
                # nearest learning objective above on this page (same topic)
                los = [l for l in cur_topic["los"] if l["page"] == pn and l["y"] <= b["y0"] + 4]
                if los: kc["lo"] = los[-1]["letter"]
                elif cur_topic["los"]: kc["lo"] = cur_topic["los"][-1]["letter"]
                cur_topic["kcs"].append(kc); stats["kcs"] += 1; continue
    return {"course": course, "units": units, "topics": list(topics.values()), "stats": dict(stats), "pages": len(pages)}


if __name__ == "__main__":
    pdf, course, out = sys.argv[1:4]
    r = parse(pdf, course)
    json.dump(r, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(course, r["stats"], "topics", len(r["topics"]), "units", r["units"])
