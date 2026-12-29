#!/usr/bin/env python3
"""Bullopedia v179: Result wala nishan — asli result (board meeting) dates.

Source pehle NSE event calendar API; woh block ho (403) toh NSE calendar
ka public CSV mirror. Sirf "Financial Results" purpose wali meeting hi
result date banti hai. Pakki date na mile toh stock file me aata hi nahi —
page par nishan bhi nahi dikhta, fake date kabhi nahi.

Guard: naya data khali/bahut kam aaye toh purani file waisi hi rehti hai,
downgrade kabhi commit nahi hota. Roj chalane ke liye hai (Additional Info
daily job ke saath).
"""
import csv
import datetime
import io
import json
import os
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "result-dates.json")
IST = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
TODAY = datetime.datetime.now(IST).date()
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/120 Safari/537.36",
    "Accept": "application/json,text/csv,*/*",
    "Accept-Language": "en-US,en;q=0.9",
}


def get(url, referer=None):
    h = dict(HEADERS)
    if referer:
        h["Referer"] = referer
    req = urllib.request.Request(url, headers=h)
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "ignore")


def from_nse():
    """NSE event calendar API — asli source."""
    frm = TODAY.strftime("%d-%m-%Y")
    to = (TODAY + datetime.timedelta(days=60)).strftime("%d-%m-%Y")
    url = ("https://www.nseindia.com/api/event-calendar?index=equities"
           f"&from_date={frm}&to_date={to}")
    rows = json.loads(get(url, "https://www.nseindia.com/companies-listing/"
                               "corporate-filings-event-calendar"))
    out = {}
    for r in rows:
        purpose = str(r.get("purpose") or "")
        if "financial result" not in purpose.lower():
            continue
        sym = str(r.get("symbol") or "").strip().upper()
        raw = str(r.get("date") or "").strip()  # 30-Dec-2026
        try:
            d = datetime.datetime.strptime(raw, "%d-%b-%Y").date()
        except ValueError:
            continue
        if sym and d >= TODAY and (sym not in out or d.isoformat() < out[sym]["date"]):
            out[sym] = {"date": d.isoformat(), "purpose": purpose}
    return out, "NSE event calendar (board meeting intimation)"


def from_csv_mirror():
    """NSE event calendar ka CSV mirror — NSE block ho tabhi."""
    text = get("https://strota.in/results-calendar.csv",
               "https://strota.in/results-calendar")
    out = {}
    for r in csv.DictReader(io.StringIO(text)):
        if str(r.get("considers_results") or "").strip().lower() != "yes":
            continue
        sym = str(r.get("symbol") or "").strip().upper()
        d = str(r.get("meeting_date") or "").strip()
        try:
            day = datetime.date.fromisoformat(d)
        except ValueError:
            continue
        if sym and day >= TODAY and (sym not in out or d < out[sym]["date"]):
            out[sym] = {"date": d,
                        "purpose": str(r.get("purpose") or "Financial Results").strip()}
    return out, "NSE event calendar (board meeting intimation, CSV mirror)"


def main():
    results, source = {}, ""
    for fn in (from_nse, from_csv_mirror):
        try:
            results, source = fn()
            if len(results) >= 20:
                break
            print(f"{fn.__name__}: sirf {len(results)} mile, agla source try")
        except Exception as e:  # block/403/network — agla source
            print(f"{fn.__name__} fail: {e}")

    old = {}
    if os.path.exists(OUT):
        try:
            old = json.load(open(OUT)).get("results") or {}
        except Exception:
            old = {}
    # Guard: coverage aadhe se zyada ghate toh purana data safe rakho.
    if len(results) < 20 or (old and len(results) < len(old) * 0.5):
        print(f"GUARD: naya data {len(results)} vs purana {len(old)} — "
              "purani file waisi hi rakhi, kuch commit mat karo.")
        return 1

    payload = {
        "updated": TODAY.strftime("%d %b %Y"),
        "source": source,
        "note": "Board meeting date jisme financial results consider honge, "
                "company ki exchange intimation se. Date badal sakti hai. "
                "Jis stock ki pakki date nahi, woh yahan hai hi nahi.",
        "results": dict(sorted(results.items())),
    }
    with open(OUT, "w") as f:
        json.dump(payload, f, indent=1, sort_keys=False)
        f.write("\n")
    near = [(s, v["date"]) for s, v in sorted(results.items(), key=lambda kv: kv[1]["date"])
            if (datetime.date.fromisoformat(v["date"]) - TODAY).days <= 5]
    print(f"OK: {len(results)} stocks ki result date, source={source}")
    print("5 din ke andar:", near)
    return 0


if __name__ == "__main__":
    sys.exit(main())
