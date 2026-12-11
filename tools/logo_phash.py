#!/usr/bin/env python3
"""Optional logo comparison: perceptual dHash of canonical vs flagged logo.

CoinGecko serves canonical and onchain logos from different hosts at
different sizes, so byte hashes almost never match. A 64-bit difference
hash survives resizing/recompression; distance <=6 is near-identical,
<=12 visually similar. Only https images on CoinGecko/GeckoTerminal hosts
are fetched. Requires Pillow; the product runs fine without this step.
Writes cache/logo-hashes.json, which `npm run scan` merges in.
"""
import json, io, os, sys, urllib.request, urllib.parse, hashlib
from concurrent.futures import ThreadPoolExecutor
try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow not installed (pip install pillow); skipping logo hashes")
ROOT = os.path.join(os.path.dirname(__file__), "..")
HOSTS = {"assets.coingecko.com","coin-images.coingecko.com","assets.geckoterminal.com"}
def fetch(url):
    u = urllib.parse.urlparse(url or "")
    if u.scheme != "https" or u.hostname not in HOSTS: return None
    req = urllib.request.Request(url, headers={"User-Agent":"DoppelMint-hackathon/0.1"})
    with urllib.request.urlopen(req, timeout=8) as r:
        return r.read(3_000_000)
def dhash(data):
    im = Image.open(io.BytesIO(data)).convert("L").resize((9,8))
    px = list(im.getdata()); bits = 0
    for y in range(8):
        for x in range(8):
            bits = (bits<<1) | (px[y*9+x] > px[y*9+x+1])
    return bits
scan = json.load(open(os.path.join(ROOT,"state/scan.json")))
if "--all" not in sys.argv:  # default: exact impostors only, where the claim matters
    scan["findings"] = [f for f in scan["findings"] if f["verdict"] == "IMPOSTOR"]
out, cache = {}, {}
urls = {u for f in scan["findings"] for u in (f.get("canonical_logo"), (f.get("token_info") or {}).get("image_url")) if u}
def _get(u):
    try: return u, fetch(u)
    except Exception: return u, None
with ThreadPoolExecutor(max_workers=10) as ex:
    cache = dict(ex.map(_get, urls))
for f in scan["findings"]:
    cu, fu = f.get("canonical_logo"), (f.get("token_info") or {}).get("image_url")
    if not cu or not fu: continue
    try:
        a, b = cache[cu], cache[fu]
        if not a or not b: continue
        d = bin(dhash(a) ^ dhash(b)).count("1")
        same = hashlib.sha256(a).hexdigest() == hashlib.sha256(b).hexdigest()
        verdict = "byte-identical image" if same else "near-identical image" if d<=6 else \
                  "visually similar image" if d<=12 else "different image"
        out[f["mint"]] = {"canonical_url":cu, "flagged_url":fu, "dhash_distance":d,
            "byte_identical":same,
            "summary": f"Logo: {verdict} (perceptual dHash distance {d}/64 vs the canonical {f['brand']} logo)."}
        print(f["brand"], f["name"][:28], "d=", d, verdict)
    except Exception as e:
        print("skip", f["mint"][:8], type(e).__name__, e)
json.dump(out, open(os.path.join(ROOT,"cache/logo-hashes.json"),"w"), indent=1)
print(len(out), "logo comparisons")
