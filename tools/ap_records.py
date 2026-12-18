"""Write the Advanced Placement records from sources/ap/*.json (made by tools/ap_extract.py).

Run: python tools/ap_records.py
Creates standards/us/ap/..., adds the records to catalog.json, the sources to sources/manifest.json, and the
expected counts to sources/subject-coverage-baseline.json. Safe to run again: AP records are rebuilt each time.
Standard library only.
"""
import json, hashlib, re, shutil
from collections import Counter, OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
START, END = "<!-- standard-text:start -->", "<!-- standard-text:end -->"
SUBJECT = "advanced-placement"
FRAMEWORK = "AP Course and Exam Descriptions (College Board)"
EDITION = "2026"
GRADES = [9, 10, 11, 12]
RETRIEVED = "2026-12-18"
COURSES = {
    "whm": {"slug": "world-history-modern", "id": "WHM", "name": "AP World History: Modern",
            "source_id": "cb:ap-whm-2026", "sha256": "6839f4f8e60356956beac3da1e3055c65066427c4e09dc2d6b20c264b9aba03b",
            "url": "https://apcentral.collegeboard.org/media/pdf/ap-world-history-modern-course-and-exam-description.pdf",
            "title": "AP World History: Modern Course and Exam Description (College Board, effective Fall 2026)"},
    "apush": {"slug": "us-history", "id": "USH", "name": "AP U.S. History",
              "source_id": "cb:ap-ush-2026", "sha256": "dacfd3daaefe3e6831322a0751fb4ec55d682793472a1a8d7bc0192a53130a42",
              "url": "https://apcentral.collegeboard.org/media/pdf/ap-us-history-course-and-exam-description.pdf",
              "title": "AP U.S. History Course and Exam Description (College Board, effective Fall 2026)"},
}
sha = lambda t: hashlib.sha256(t.encode("utf-8")).hexdigest()

def excerpt(t, n=80):
    t = re.sub(r"\s+", " ", t).strip()
    return t if len(t) <= n else t[: n - 3].rstrip() + "..."

class Rec(OrderedDict):
    pass

_dirs = {}
def unique_dir(parent_key, name):
    """Folder names must differ ignoring case (Windows); repeat a name with -2, -3 when needed."""
    used = _dirs.setdefault(parent_key, set())
    cand, n = name, 1
    while cand.casefold() in used:
        n += 1; cand = f"{name}-{n}"
    used.add(cand.casefold())
    return cand

def make(id_, parent, ntype, code, title, dirparts, text="", source=None, notes=None, grades=None, status=None,
         source_code=None, code_origin=None, title_origin=None, subject=SUBJECT, framework=FRAMEWORK, edition=EDITION, jurisdiction="US"):
    path = "standards/us/ap/" + "/".join(dirparts) + "/README.md" if dirparts else "standards/us/ap/README.md"
    r = Rec()
    r["id"] = id_; r["parent_id"] = parent; r["node_type"] = ntype; r["code"] = code; r["title"] = title
    r["jurisdiction"] = jurisdiction; r["subject"] = subject; r["framework"] = framework if subject else None
    r["edition"] = edition if subject else None; r["grade_band"] = grades or []
    r["status"] = status or ("active" if ntype in ("standard", "substandard", "state-extension") else "structural")
    r["source"] = source or []; r["children"] = []; r["path"] = path; r["notes"] = notes or []
    if source_code is not None: r["source_code"] = source_code
    if code_origin is not None: r["code_origin"] = code_origin
    if title_origin is not None: r["title_origin"] = title_origin
    if text: r["text_sha256"] = sha(text)
    r["text"] = text
    return r

def front(r):
    keys = [k for k in r if k != "text"]
    return "---\n" + "\n".join(f"{k}: {json.dumps(r[k], ensure_ascii=False)}" for k in keys) + "\n---\n"

def body(r, by_id, src_info):
    label = f"{r['code']} - {r['title']}" if r["code"] else r["title"]
    out = [f"# {label}", ""]
    if r["parent_id"]:
        out += ["[Parent](../README.md)", ""]
    else:
        out += ["[United States](../README.md)", ""]
    if r["text"]:
        out += ["## Standard" if r["status"] == "active" else "## Source text", "", START, r["text"], END, ""]
    for ref in r["source"]:
        info = src_info[ref["source_id"]]
        pages = ref.get("pages")
        pg = (" PDF page(s) " + ", ".join(map(str, pages)) + ".") if pages else ""
        out += ["## Source", "", f"- {info['title']};{pg} [Official source]({info['url']})", ""]
    if r["children"]:
        out += ["## Children", ""]
        for cid in r["children"]:
            c = by_id[cid]
            lab = f"{c['code']} - {c['title']}" if c["code"] else c["title"]
            out.append(f"- [{lab}]({Path(c['path']).parent.name}/README.md)")
        out.append("")
    return "\n".join(out)

def topic_text(t):
    paras = []
    if t.get("skill"):
        s = t["skill"]
        paras.append(f"Suggested skill: {s.get('name', '')} ({s.get('code', '')}). {s.get('desc', '')}".strip())
    for th in t.get("themes", []):
        ab = f" ({th['abbr']})" if th.get("abbr") else ""
        paras.append(f"Thematic focus: {th['name']}{ab}. {th['desc']}".strip())
    for ex in t.get("examples", []):
        items = "; ".join(i.rstrip(".") for i in ex["items"])
        lab = (ex["label"] + " ") if ex["label"] else ""
        paras.append(f"Illustrative examples: {lab}{items}.".replace("  ", " "))
    return "\n\n".join(paras)

def build():
    recs = []
    by_id = {}
    def add(r, parent=None):
        recs.append(r); by_id[r["id"]] = r
        if parent is not None: parent["children"].append(r["id"])
        return r
    top = add(make("AP", None, "group", None, "Advanced Placement", [], subject=None, framework=None, edition=None))
    subj = add(make("AP.ADVANCED-PLACEMENT", "AP", "group", None, "Advanced Placement", ["advanced-placement"]), top)
    fw = add(make("AP.CED", subj["id"], "group", None, "AP Course and Exam Descriptions", ["advanced-placement", "ced"]), subj)
    sources = []
    for key, c in COURSES.items():
        data = json.loads((ROOT / "sources" / "ap" / f"{key}.json").read_text(encoding="utf-8"))
        sources.append({"id": c["source_id"], "file": None, "url": c["url"], "retrieved": RETRIEVED, "sha256": c["sha256"],
                        "title": c["title"], "edition": EDITION, "authority": "College Board"})
        base = ["advanced-placement", "ced", c["slug"]]
        cid = "AP." + c["id"]
        course = add(make(cid, fw["id"], "group", None, c["name"], base, grades=GRADES,
                          notes=[f"Published by the College Board as the {c['title'].split(' (')[0]}. AP is a registered trademark of the College Board. This is a national course framework, not a Michigan standard."]), fw)
        for un in sorted({int(u) for u in data["units"]}):
            ut = data["units"][str(un)]
            unit = add(make(f"{cid}.U{un}", cid, "group", f"Unit {un}", ut, base + [f"u{un}"], grades=GRADES), course)
            for t in [x for x in data["topics"] if x["unit"] == un]:
                tdir = base + [f"u{un}", f"t{t['code']}"]
                tid = f"{cid}.T{t['code']}"
                src = [{"source_id": c["source_id"], "pages": [t["page"]]}]
                txt = topic_text(t)
                topic = add(make(tid, unit["id"], "collection", t["code"], t["title"], tdir, text=txt, source=src, grades=GRADES,
                                 title_origin="source-heading"), unit)
                los = OrderedDict()
                for lo in t["los"]:
                    L = los.setdefault(lo["letter"], {"lo": lo, "pages": []})
                    if lo["page"] not in L["pages"]: L["pages"].append(lo["page"])
                    if len(lo["text"]) > len(L["lo"]["text"]): L["lo"] = lo
                lo_rec = {}
                for letter, L in los.items():
                    lo = L["lo"]
                    notes = [f"Thematic focus: {lo['theme']}."] if lo.get("theme") else []
                    r = add(make(f"{tid}.LO-{letter}", tid, "standard", f"LO-{lo['unit']}.{letter}", excerpt(lo["text"]), tdir + [f"LO-{letter}"],
                                 text=lo["text"], source=[{"source_id": c["source_id"], "pages": L["pages"]}], notes=notes, grades=GRADES,
                                 source_code=f"Unit {lo['unit']}: Learning Objective {letter}", code_origin="source", title_origin="statement-excerpt"), topic)
                    lo_rec[letter] = (r, tdir + [f"LO-{letter}"])
                seen = {}
                for kc in t["kcs"]:
                    kc = dict(kc, code=kc["code"].rstrip(". "))  # a printed trailing period would make an unusable folder name
                    parent, pdir = lo_rec.get(kc["lo"], (topic, tdir))
                    key = (parent["id"], kc["code"])
                    if key in seen:
                        if kc["page"] not in seen[key]["source"][0]["pages"]: seen[key]["source"][0]["pages"].append(kc["page"])
                        continue
                    kdir = unique_dir("/".join(pdir), kc["code"])
                    r = add(make(f"{tid}.{kc['code']}" if kdir == kc["code"] else f"{tid}.{kdir}", parent["id"], "substandard", kc["code"], excerpt(kc["text"]), pdir + [kdir],
                                 text=kc["text"], source=[{"source_id": c["source_id"], "pages": [kc["page"]]}], grades=GRADES,
                                 source_code=kc["code"], code_origin="source", title_origin="statement-excerpt"), parent)
                    seen[key] = r
    return recs, by_id, sources

def main():
    recs, by_id, sources = build()
    src_info = {s["id"]: s for s in sources}
    # 1. files
    out = ROOT / "standards" / "us" / "ap"
    for r in recs:
        p = ROOT / r["path"]; p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(front(r) + "\n" + body(r, by_id, src_info) + "\n", encoding="utf-8", newline="\n")
    keep = {(ROOT / r["path"]).resolve() for r in recs}
    for f in out.rglob("*"):
        if f.is_file() and f.resolve() not in keep: f.unlink()
    for d in sorted([d for d in out.rglob("*") if d.is_dir()], key=lambda d: -len(d.parts)):
        if not any(d.iterdir()): d.rmdir()
    # link from standards/us/README.md
    us = ROOT / "standards" / "us" / "README.md"; t = us.read_text(encoding="utf-8")
    if "(ap/README.md)" not in t:
        us.write_text(t.rstrip("\n") + "\n[Advanced Placement](ap/README.md)\n", encoding="utf-8", newline="\n")
    # 2. catalog
    cat = json.loads((ROOT / "catalog.json").read_text(encoding="utf-8"))
    cat["records"] = [r for r in cat["records"] if not r["id"].startswith("AP")] + [dict(r) for r in recs]
    (ROOT / "catalog.json").write_text(json.dumps(cat, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    # 3. manifest
    mp = ROOT / "sources" / "manifest.json"; man = json.loads(mp.read_text(encoding="utf-8"))
    man = [m for m in man if not m["id"].startswith("cb:")] + sources
    mp.write_text(json.dumps(man, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    # 4. baseline
    bp = ROOT / "sources" / "subject-coverage-baseline.json"; base = json.loads(bp.read_text(encoding="utf-8"))
    KIND = {"standard", "substandard", "state-extension"}
    base["standard_records_by_subject"][SUBJECT] = sum(1 for r in recs if r["node_type"] in KIND)
    base["standard_records_by_subject"] = dict(sorted(base["standard_records_by_subject"].items()))
    key = lambda r: f"{r['subject']}|{','.join(map(str, r['grade_band']))}|{r['node_type']}"
    for k in [k for k in base["records_by_subject_grade_and_kind"] if k.startswith(SUBJECT + "|")]: del base["records_by_subject_grade_and_kind"][k]
    for k, v in Counter(key(r) for r in recs if r["node_type"] in KIND).items(): base["records_by_subject_grade_and_kind"][k] = v
    base["records_by_subject_grade_and_kind"] = dict(sorted(base["records_by_subject_grade_and_kind"].items()))
    bp.write_text(json.dumps(base, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print({"records": len(recs), "standards": sum(1 for r in recs if r["node_type"] in KIND), "los": sum(1 for r in recs if r["node_type"] == "standard"), "kcs": sum(1 for r in recs if r["node_type"] == "substandard")})

if __name__ == "__main__":
    main()
