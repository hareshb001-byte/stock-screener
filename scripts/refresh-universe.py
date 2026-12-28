#!/usr/bin/env python3
"""NSE equity list se naye listing universe me jodo (purane sector/cap safe).
NSE kabhi block karta hai (403) — tab kuch change nahi hota, sach print hota hai.
Roz ke auto-update job se chalao: python3 scripts/refresh-universe.py
"""
import csv, io, json, pathlib, sys, urllib.request
ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = "https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv"
try:
    req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0", "Accept": "text/csv"})
    text = urllib.request.urlopen(req, timeout=30).read().decode("utf-8-sig", "replace")
    rows = list(csv.DictReader(io.StringIO(text)))
    if len(rows) < 1000:
        raise ValueError(f"NSE list chhoti/blocked: {len(rows)} rows")
except Exception as e:
    print(f"Universe refresh nahi hua (purana data safe): {e}"); sys.exit(0)
u = json.loads((ROOT / "nse-universe.json").read_text(encoding="utf-8-sig"))
have = {s["ticker"] for s in u["stocks"]}
added = []
for r in rows:
    tick = (r.get("SYMBOL") or "").strip()
    if not tick or tick in have or (r.get("SERIES") or "EQ").strip() not in ("EQ", "BE"):
        continue
    # DATE OF LISTING format DD-MMM-YYYY
    import datetime
    try:
        listed = datetime.datetime.strptime((r.get(" DATE OF LISTING") or r.get("DATE OF LISTING") or "").strip(), "%d-%b-%Y").date().isoformat()
    except Exception:
        listed = ""
    u["stocks"].append({"isIpo": True, "sector": "NSE Equity",
        "name": (r.get("NAME OF COMPANY") or tick).strip().title(),
        "capSegment": "Small / Micro Cap", "symbol": tick + ".NS",
        "series": (r.get("SERIES") or "EQ").strip(), "listingDate": listed, "ticker": tick})
    added.append(tick)
if added:
    u["stocks"].sort(key=lambda s: s["ticker"]); u["total"] = len(u["stocks"])
    (ROOT / "nse-universe.json").write_text(json.dumps(u, ensure_ascii=False, indent=1))
print("Naye stock jude:", added or "koi nahi")
