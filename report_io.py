"""Write exclusively and restrict reports to known safe fields."""
import json

KINDS=("phone","email","id")

def write_new(path, data):
    with path.open("xb") as stream:
        stream.write(data)

def summary(meta, kinds):
    return {
        "version":1, "scanned_kinds":[k for k in KINDS if k in kinds],
        "counts":{k:int(meta.get("counts",{}).get(k,0)) for k in KINDS},
        "total":int(meta["total"]), "truncated":bool(meta.get("truncated")),
        "locations":[{"kind":h["kind"],"row":int(h["row"]),
          "column":None if h.get("column") is None else int(h["column"])}
          for h in meta.get("locations",[]) if h["kind"] in KINDS],
    }

def summary_bytes(meta,kinds):
    return (json.dumps(summary(meta,kinds),ensure_ascii=False,indent=2)+"\n").encode("utf-8")
