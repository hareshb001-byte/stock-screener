#!/usr/bin/env python3
"""Bullopedia: Nifty (data/NSEI.json) roz auto fresh karo.

Source: Yahoo Finance chart API (^NSEI, 10y daily) — wahi format jo
site ka parseYahooChart padhta hai. Guard: naya data purane se purana
ya chhota aaye toh purani file waisi hi rehti hai, exit 1 (workflow
baaki data phir bhi commit kar sakta hai). Fake bar kabhi nahi banta.
"""
import json
import os
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "NSEI.json")
URL = ("https://query1.finance.yahoo.com/v8/finance/chart/%5ENSEI"
       "?range=10y&interval=1d&includePrePost=false")


def last_ts(payload):
    try:
        ts = payload["chart"]["result"][0]["timestamp"]
        return ts[-1] if ts else None
    except Exception:
        return None


def main():
    req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            payload = json.loads(r.read().decode("utf-8", "ignore"))
    except Exception as e:
        print(f"Nifty fetch fail, purana data safe: {e}")
        return 1

    new_last = last_ts(payload)
    try:
        bars = len(payload["chart"]["result"][0]["timestamp"])
    except Exception:
        bars = 0
    if not new_last or bars < 1000:
        print(f"GUARD: naya Nifty data chhota/khali ({bars} bars) — purana safe")
        return 1

    if os.path.exists(OUT):
        try:
            old_last = last_ts(json.load(open(OUT)))
        except Exception:
            old_last = None
        if old_last and new_last < old_last:
            print("GUARD: naya Nifty purane se purana hai — purana safe")
            return 1

    with open(OUT, "w") as f:
        json.dump(payload, f, separators=(",", ":"))
    print(f"OK: Nifty {bars} bars, last ts {new_last}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
