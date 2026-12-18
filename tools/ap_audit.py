"""Compare an AP extraction with its PDF: python tools/ap_audit.py <pdf> <sources/ap/course.json>. Needs PyMuPDF."""
import sys,re,json,collections
sys.path.insert(0,__import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import pymupdf
from ap_extract import page_blocks
pdf,js=sys.argv[1:3]
d=json.load(open(js,encoding="utf-8"))
doc=pymupdf.open(pdf)
raw=collections.Counter(); lo_raw=collections.Counter(); topic_hdr=set()
for i,p in enumerate(doc):
    for b in page_blocks(p):
        if re.fullmatch(r"KC-[\w.]+",b["text"]): raw[b["text"]]+=1
        m=re.match(r"^Unit (\d+): Learning Objective ([A-Z]+)\s*$",b["text"])
        if m: lo_raw[(int(m.group(1)),m.group(2))]+=1
        m=re.match(r"^TOPIC (\d+\.\d+)",b["text"])
        if m and b["size"]>=15: topic_hdr.add(m.group(1))
kcs=[k["code"] for t in d["topics"] for k in t["kcs"]]
print("topic headers in pdf:",len(topic_hdr),"parsed topics:",len(d["topics"]),"missing:",sorted(topic_hdr-{t['code'] for t in d['topics']}))
print("KC blocks in pdf (all pages):",sum(raw.values()),"distinct",len(raw),"| parsed kc records",len(kcs),"distinct",len(set(kcs)))
print("distinct KC codes missing from parse:",sorted(set(raw)-set(kcs))[:10])
print("LO blocks in pdf:",sum(lo_raw.values()),"distinct",len(lo_raw),"| parsed",sum(len(t['los']) for t in d['topics']))
bad=[]
for t in d["topics"]:
    if not t["title"]: bad.append((t["code"],"no title"))
    if not t["los"]: bad.append((t["code"],"no LO"))
    if not t["kcs"]: bad.append((t["code"],"no KC"))
    for l in t["los"]:
        if len(l["text"])<20: bad.append((t["code"],"short LO",l["letter"],l["text"]))
    for k in t["kcs"]:
        if len(k["text"])<20: bad.append((t["code"],"short KC",k["code"],k["text"]))
        if re.search(r"[\x00-\x08\x0b-\x1f\ufffd]",k["text"]): bad.append((t["code"],"ctrl",k["code"]))
print("problems:",len(bad)); [print(" ",x) for x in bad[:25]]
# duplicates of a KC within a topic and across topics
cnt=collections.Counter(kcs); print("KC appearing in >1 topic:",sum(1 for v in cnt.values() if v>1),"max",max(cnt.values()))
los=collections.Counter((l["unit"],l["letter"]) for t in d["topics"] for l in t["los"]); print("LO (unit,letter) in >1 topic:",sum(1 for v in los.values() if v>1))
print("LO per unit:",{u:sorted(l for (uu,l) in los if uu==u) for u in sorted({u for u,_ in los})})
