#!/usr/bin/env python3
"""Build the standards.inquiryforge.tech site and its static JSON API.

Reads catalog.json and sources/manifest.json, copies site/src, and writes
everything to the output folder (default: _site). Standard library only.

    python tools/build_site.py [--out _site]
"""
import argparse
import datetime
import gzip
import json
import re
import shutil
import sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://standards.inquiryforge.tech"
API = SITE + "/api/v1"
REPO = "https://github.com/inquiryforge/Standards"
SAFE_ID = re.compile(r"^[A-Za-z0-9._\-]+$")

SUBJECT_NAMES = {
    "social-studies": "Social Studies",
    "mathematics": "Mathematics",
    "english-language-arts": "English Language Arts",
    "science": "Science",
    "arts": "Arts",
    "computer-science": "Computer Science",
    "health": "Health Education",
    "physical-education": "Physical Education",
    "technology": "Technology (MITECS)",
    "personal-finance": "Personal Finance",
    "world-languages": "World Languages",
    "english-language-development": "English Language Development (WIDA)",
    "career-technical-education": "Career and Technical Education",
    "career-readiness": "Career Readiness",
    "advanced-placement": "Advanced Placement",
}
NODE_TYPE_LABELS = {
    "group": "Group", "collection": "Collection", "domain": "Domain",
    "cluster": "Cluster", "strand": "Strand", "topic": "Topic",
    "standard": "Standard", "substandard": "Substandard",
    "state-extension": "State Extension", "not-applicable": "Not Applicable",
}


def write_json(path, data, pretty=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        if pretty:
            json.dump(data, f, ensure_ascii=False, indent=2)
        else:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(ROOT / "_site"))
    args = ap.parse_args()
    out = Path(args.out).resolve()

    catalog = json.loads((ROOT / "catalog.json").read_text(encoding="utf-8"))
    records = catalog["records"]
    manifest = {s["id"]: s for s in json.loads((ROOT / "sources" / "manifest.json").read_text(encoding="utf-8"))}
    by_id = {r["id"]: r for r in records}
    assert len(by_id) == len(records), "duplicate ids"
    bad = [r["id"] for r in records if not SAFE_ID.match(r["id"])]
    if bad:
        sys.exit(f"{len(bad)} ids are not file-safe, e.g. {bad[:3]}")

    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    shutil.copytree(ROOT / "site" / "src", out, dirs_exist_ok=True)

    def chain(r):
        c = []
        while r:
            c.append(r)
            r = by_id.get(r["parent_id"])
        return c[::-1]

    # Derived fields: depth, area (depth-3 ancestor), cluster (CTE depth-2 ancestor).
    derived = {}
    for r in records:
        ch = chain(r)
        derived[r["id"]] = {
            "depth": len(ch),
            "area_id": ch[3]["id"] if len(ch) > 3 else None,
            "cluster_id": ch[2]["id"] if len(ch) > 2 and r["subject"] == "career-technical-education" else None,
            # A high school course (or strand): the node directly under a high school area.
            "course_id": ch[4]["id"] if len(ch) > 4 and re.search(r"high school|grades? 9", ch[3]["title"], re.I) else None,
        }

    generated = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    subjects = {}
    for r in records:
        s = r["subject"]
        if s:
            subjects.setdefault(s, []).append(r)

    # ----- Full records (API) -----
    def full(r):
        d = derived[r["id"]]
        ch = chain(r)
        links = {"record": f"{REPO}/blob/main/{r['path']}"}
        srcs = []
        for s in r["source"]:
            m = manifest.get(s["source_id"], {})
            item = dict(s)
            item["title"] = m.get("title")
            item["url"] = m.get("url")
            if m.get("url") and s.get("pages"):
                item["page_urls"] = [f"{m['url']}#page={p}" for p in s["pages"]]
            item["file"] = m.get("file")
            srcs.append(item)
        rec = dict(r)
        rec["source"] = srcs
        rec["subject_name"] = SUBJECT_NAMES.get(r["subject"]) if r["subject"] else None
        rec["depth"] = d["depth"]
        rec["area"] = by_id[d["area_id"]]["title"] if d["area_id"] else None
        rec["cluster"] = by_id[d["cluster_id"]]["title"] if d["cluster_id"] else None
        rec["course"] = by_id[d["course_id"]]["title"] if d["course_id"] else None
        rec["ancestors"] = [{"id": a["id"], "code": a["code"], "title": a["title"], "node_type": a["node_type"]} for a in ch[:-1]]
        rec["links"] = links
        rec["api_url"] = f"{API}/standards/{r['id']}.json"
        return rec

    std_dir = out / "api" / "v1" / "standards"
    for r in records:
        write_json(std_dir / f"{r['id']}.json", full(r))

    # ----- Per-subject files -----
    subject_meta = []
    matrix = {}
    for slug in sorted(subjects, key=lambda x: (x == "advanced-placement", SUBJECT_NAMES.get(x, x))):  # Advanced Placement is always last
        recs = subjects[slug]
        active = [r for r in recs if r["status"] == "active"]
        grades = Counter(g for r in active for g in r["grade_band"])
        ntypes = Counter(r["node_type"] for r in recs)
        editions = Counter(r["edition"] for r in recs if r["edition"])
        area_counts = Counter(derived[r["id"]]["area_id"] for r in recs if derived[r["id"]]["area_id"])
        area_ids = sorted(area_counts, key=lambda a: (by_id[a]["title"].lower()))
        area_index = {a: i for i, a in enumerate(area_ids)}
        cluster_ids = sorted({derived[r["id"]]["cluster_id"] for r in recs if derived[r["id"]]["cluster_id"]}, key=lambda a: by_id[a]["title"].lower())
        cluster_index = {a: i for i, a in enumerate(cluster_ids)}
        course_ids = sorted({derived[r["id"]]["course_id"] for r in recs if derived[r["id"]]["course_id"]}, key=lambda a: by_id[a]["title"].lower())
        course_index = {a: i for i, a in enumerate(course_ids)}
        meta = {
            "slug": slug,
            "name": SUBJECT_NAMES.get(slug, slug),
            "framework": recs[0]["framework"],
            "records": len(recs),
            "standards": len(active),
            "editions": sorted(editions),
            "node_types": dict(ntypes),
            "grades": {str(g): grades.get(g, 0) for g in range(13)},
            "areas": [{"id": a, "code": by_id[a]["code"], "title": by_id[a]["title"], "records": area_counts[a]} for a in area_ids],
            "urls": {
                "api": f"{API}/subjects/{slug}.json",
                "standards": f"{API}/subjects/{slug}/standards.json",
                "codes": f"{API}/subjects/{slug}/codes.json",
            },
        }
        if cluster_ids:
            meta["clusters"] = [{"id": c, "title": by_id[c]["title"]} for c in cluster_ids]
        if course_ids:
            meta["courses"] = [{"id": c, "title": by_id[c]["title"]} for c in course_ids]
        subject_meta.append(meta)
        matrix[slug] = meta["grades"]

        write_json(out / "api" / "v1" / "subjects" / f"{slug}.json", meta)
        write_json(out / "api" / "v1" / "subjects" / slug / "standards.json", [full(r) for r in recs])
        codes = defaultdict(list)
        for r in recs:
            if r["code"]:
                codes[r["code"]].append(r["id"])
        write_json(out / "api" / "v1" / "subjects" / slug / "codes.json", codes)

        # Compact rows for the browser.
        rows = []
        for r in recs:
            d = derived[r["id"]]
            row = {
                "i": r["id"], "p": r["parent_id"], "c": r["code"], "t": r["title"],
                "k": r["node_type"], "e": r["edition"], "g": r["grade_band"],
                "s": r["status"], "n": len(r["children"]), "d": d["depth"],
            }
            if r["text"] and r["text"] != r["title"]:
                row["x"] = r["text"]
            if d["area_id"] is not None:
                row["a"] = area_index[d["area_id"]]
            if d["cluster_id"] is not None:
                row["l"] = cluster_index[d["cluster_id"]]
            if d["course_id"] is not None:
                row["o"] = course_index[d["course_id"]]
            if r.get("record_role"):
                row["r"] = r["record_role"]
            if r.get("proficiency"):
                row["f"] = r["proficiency"]
            if r.get("title_origin") != "statement-excerpt" and r["title"] != r["text"]:
                row["hd"] = 1  # the title is the record's name; text is its description
            rows.append(row)
        write_json(out / "data" / f"{slug}.json", {
            "areas": [a["title"] for a in meta["areas"]],
            "clusters": [c["title"] for c in meta.get("clusters", [])],
            "courses": [c["title"] for c in meta.get("courses", [])],
            "rows": rows,
        })

    root = by_id.get("MI")
    root_children = len(root["children"]) if root else 0

    totals = {
        "records": sum(len(v) for v in subjects.values()),
        "standards": sum(1 for r in records if r["status"] == "active"),
        "subjects": len(subject_meta),
    }
    facets = {
        "node_types": [{"value": k, "label": NODE_TYPE_LABELS.get(k, k), "records": v} for k, v in Counter(r["node_type"] for r in records).most_common()],
        "editions": [{"value": k, "records": v} for k, v in sorted(Counter(r["edition"] for r in records if r["edition"]).items())],
        "statuses": [{"value": k, "records": v} for k, v in Counter(r["status"] for r in records).most_common()],
        "grades": [{"value": g, "label": "K" if g == 0 else str(g), "records": sum(1 for r in records if r["status"] == "active" and g in r["grade_band"])} for g in range(13)],
        "record_roles": [{"value": k, "records": v} for k, v in Counter(r["record_role"] for r in records if r.get("record_role")).most_common()],
    }
    meta_all = {
        "generated": generated,
        "catalog_schema_version": catalog["schema_version"],
        "catalog_reference_date": catalog["reference_date"],
        "totals": totals,
        "subjects": subject_meta,
        "matrix": matrix,
        "facets": facets,
        "sources": [{"id": k, "title": v.get("title"), "edition": v.get("edition"), "url": v.get("url")} for k, v in manifest.items()],
    }
    write_json(out / "data" / "meta.json", meta_all)
    write_json(out / "api" / "v1" / "subjects.json", {"totals": totals, "subjects": subject_meta})
    write_json(out / "api" / "v1" / "facets.json", facets)
    write_json(out / "api" / "v1" / "sources.json", meta_all["sources"])
    write_json(out / "api" / "v1" / "index.json", {
        "name": "Michigan Standards API",
        "version": "v1",
        "generated": generated,
        "catalog_reference_date": catalog["reference_date"],
        "totals": totals,
        "license": "CC BY 4.0 for repository-original metadata and organization; standards text remains the property of its publishers.",
        "attribution": "InquiryForge, https://standards.inquiryforge.tech",
        "endpoints": {
            "subjects": f"{API}/subjects.json",
            "subject": f"{API}/subjects/{{subject}}.json",
            "subject_standards": f"{API}/subjects/{{subject}}/standards.json",
            "subject_codes": f"{API}/subjects/{{subject}}/codes.json",
            "standard": f"{API}/standards/{{id}}.json",
            "facets": f"{API}/facets.json",
            "sources": f"{API}/sources.json",
            "openapi": f"{API}/openapi.json",
            "full_catalog": f"{REPO}/raw/main/catalog.json",
        },
    }, pretty=True)

    write_json(out / "api" / "v1" / "openapi.json", openapi(sorted(subjects)), pretty=True)

    shutil.copy(ROOT / "site" / "src" / "index.html", out / "404.html")

    n_files = sum(1 for p in out.rglob("*") if p.is_file())
    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    gz = sum(len(gzip.compress(p.read_bytes(), 6)) for p in (out / "data").glob("*.json"))
    print(f"records {len(records)}, subjects {len(subject_meta)}, files {n_files}, size {size/1e6:.1f} MB, data/ gzipped {gz/1e6:.2f} MB")


def openapi(slugs):
    ref = lambda n: {"$ref": f"#/components/schemas/{n}"}
    param_id = {"name": "id", "in": "path", "required": True, "schema": {"type": "string"}, "example": "MI.ARTS.2011.ART.D.I.1.1"}
    param_subject = {"name": "subject", "in": "path", "required": True, "schema": {"type": "string", "enum": slugs}}

    def get(summary, schema, params=None):
        op = {"summary": summary, "responses": {"200": {"description": "OK", "content": {"application/json": {"schema": schema}}}, "404": {"description": "Not found"}}}
        if params:
            op["parameters"] = params
        return {"get": op}

    return {
        "openapi": "3.1.0",
        "info": {
            "title": "Michigan Standards API",
            "version": "1.0.0",
            "description": "Read-only JSON files generated from the InquiryForge Standards repository. Every endpoint is a static file served over HTTPS with open CORS, so there are no query strings: fetch a file and filter it in your own code.",
            "license": {"name": "CC BY 4.0", "url": "https://creativecommons.org/licenses/by/4.0/"},
        },
        "servers": [{"url": API}],
        "paths": {
            "/index.json": get("API overview and endpoint list", {"type": "object"}),
            "/subjects.json": get("All subjects with counts, editions, grade coverage and areas", ref("SubjectList")),
            "/subjects/{subject}.json": get("One subject's summary", ref("Subject"), [param_subject]),
            "/subjects/{subject}/standards.json": get("Every record in a subject, in full", {"type": "array", "items": ref("Standard")}, [param_subject]),
            "/subjects/{subject}/codes.json": get("Lookup of standard code to record ids within a subject", {"type": "object", "additionalProperties": {"type": "array", "items": {"type": "string"}}}, [param_subject]),
            "/standards/{id}.json": get("One record by id, with ancestors, sources and links", ref("Standard"), [param_id]),
            "/facets.json": get("Counts for node types, editions, statuses, grades and roles", {"type": "object"}),
            "/sources.json": get("Published source documents behind the records", {"type": "array", "items": {"type": "object"}}),
        },
        "components": {"schemas": {
            "SubjectList": {"type": "object", "properties": {"totals": {"type": "object"}, "subjects": {"type": "array", "items": ref("Subject")}}},
            "Subject": {"type": "object", "properties": {
                "slug": {"type": "string"}, "name": {"type": "string"}, "framework": {"type": "string"},
                "records": {"type": "integer"}, "standards": {"type": "integer"},
                "editions": {"type": "array", "items": {"type": "string"}},
                "node_types": {"type": "object", "additionalProperties": {"type": "integer"}},
                "grades": {"type": "object", "description": "Active records by grade; 0 is kindergarten.", "additionalProperties": {"type": "integer"}},
                "areas": {"type": "array", "items": {"type": "object"}}}},
            "Standard": {"type": "object", "required": ["id", "parent_id", "node_type", "code", "title", "subject", "edition", "grade_band", "status", "children", "text"], "properties": {
                "id": {"type": "string"}, "parent_id": {"type": ["string", "null"]},
                "node_type": {"type": "string", "enum": list(NODE_TYPE_LABELS)},
                "code": {"type": ["string", "null"]}, "title": {"type": "string"}, "text": {"type": "string"},
                "subject": {"type": ["string", "null"]}, "subject_name": {"type": ["string", "null"]},
                "framework": {"type": ["string", "null"]}, "edition": {"type": ["string", "null"]},
                "grade_band": {"type": "array", "items": {"type": "integer", "minimum": 0, "maximum": 12}},
                "status": {"type": "string", "enum": ["active", "structural", "not-applicable"]},
                "children": {"type": "array", "items": {"type": "string"}},
                "ancestors": {"type": "array", "items": {"type": "object"}},
                "source": {"type": "array", "items": {"type": "object"}},
                "notes": {"type": "array", "items": {"type": "string"}},
                "links": {"type": "object"}}},
        }},
    }


if __name__ == "__main__":
    main()
