"""Every transaction of the video's vault, read from the public Preview indexer. Writes out/txs.json."""
import json, sys, urllib.request
from pathlib import Path

IDX = "https://indexer.preview.midnight.network/api/v4/graphql"
DEPLOY = sys.argv[1]
LAST = sys.argv[2]  # a later tx of the vault (the sweep): scan up to its block

def q(query):
    req = urllib.request.Request(IDX, json.dumps({"query": query}).encode(), {"content-type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=30))["data"]

def tx(h):
    return q('{ transactions(offset: { hash: "%s" }) { hash block { height timestamp } contractActions { __typename address } } }' % h)["transactions"][0]

d, last = tx(DEPLOY), tx(LAST)
addr = d["contractActions"][0]["address"]
out = []
for h in range(d["block"]["height"], last["block"]["height"] + 1):
    b = q('{ block(offset: { height: %d }) { height timestamp transactions { hash contractActions { __typename address } } } }' % h)["block"]
    for t in b["transactions"]:
        for a in t["contractActions"]:
            if a["address"] == addr:
                out.append({"block": b["height"], "time": b["timestamp"], "hash": t["hash"], "kind": a["__typename"]})
Path("out/txs.json").write_text(json.dumps({"contract": addr, "txs": out}, indent=1))
print(addr)
for t in out: print(t["block"], t["kind"], t["hash"])
