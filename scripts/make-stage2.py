#!/usr/bin/env python3
"""Bullopedia: stage2.json (saved Stage 2 list) roz auto fresh karo.

Criteria wahi jo site ka live scan use karta hai (app.js
computeStage2FromRadar, Haresh ka Chartink "Combined Winners"):
  liquid: close x 20d avg volume > 10 crore; close > 200 SMA; aur
  A1: close/close(22d pehle) > 1.2, ya
  A2: close/close(66d pehle) >= 1.3, ya
  B: mcap >= 1000cr, close > 0.75 x 252d high, close > 50 SMA.
Mcap TradingView scanner se (site bhi wahi use karti hai).

Ye file first-paint fallback + Additional Info ke symbols ke liye hai;
asli live list site par har scan me khud banti hai. Mother Tight /
Weekly Base / VCP jaise gehare fields live scan ke hain — yahan purani
file se carry-over hote hain (naye stock par false/null), taaki chip
counts tootein nahi aur kuch invent bhi na ho.

Guard: nayi list bahut chhoti ya purani ke aadhe se kam aaye toh
purani file waisi hi rehti hai, exit 1.
"""
import glob
import json
import os
import sys
import urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "stage2.json")
IST = timezone(timedelta(hours=5, minutes=30))

# v193: buy/stage/base/pocket stale carry nahi — yahi fresh bante hain,
# phone scan wala hi hisaab. Gehri cheez (VCP/Mother/Weekly) carry rahegi.
CARRY = ["vcp", "tight",
         "mt", "mtScore", "mtStatus", "mtAge", "mtDist", "mtEntry",
         "mtStop", "mtRisk", "wb", "wbStatus", "wbWeeks", "wbLo",
         "wbHi", "wbDist", "wbRange", "wbScore"]
DEFAULTS = {"vcp": False, "tight": False, "buy": False, "stage": None,
            "base": None, "pocket": 0, "mt": False, "wb": False}


def sma(a, k):
    return sum(a[-k:]) / k if len(a) >= k else None


def fetch_mcap(symbols):
    """TradingView scanner se market cap (INR). Fail ho toh khali dict —
    tab B criterion band rahega, A1/A2 phir bhi chalenge."""
    mcap = {}
    for i in range(0, len(symbols), 500):
        chunk = symbols[i:i + 500]
        tickers = ["NSE:" + s.replace(".NS", "").replace("-", "_") for s in chunk]
        body = json.dumps({"symbols": {"tickers": tickers,
                                       "query": {"types": []}},
                           "columns": ["market_cap_basic"]}).encode()
        req = urllib.request.Request(
            "https://scanner.tradingview.com/india/scan", data=body,
            headers={"Content-Type": "text/plain;charset=UTF-8",
                     "User-Agent": "Mozilla/5.0"})
        try:
            data = json.loads(urllib.request.urlopen(req, timeout=60).read())
        except Exception as e:
            print(f"mcap chunk fail: {e}")
            continue
        by_tv = dict(zip(tickers, chunk))
        for row in data.get("data", []):
            sym = by_tv.get(row.get("s"))
            val = (row.get("d") or [None])[0]
            if sym and isinstance(val, (int, float)) and val > 0:
                mcap[sym] = val
    print(f"mcap mila {len(mcap)}/{len(symbols)}")
    return mcap


def main():
    names = {}
    try:
        uni = json.load(open(os.path.join(ROOT, "nse-universe.json"),
                             encoding="utf-8-sig"))
        for s in uni.get("stocks", []):
            names[s.get("symbol", "")] = s.get("name", "")
    except Exception:
        pass

    old_by_sym = {}
    if os.path.exists(OUT):
        try:
            for s in json.load(open(OUT)).get("stocks", []):
                old_by_sym[s.get("s")] = s
        except Exception:
            old_by_sym = {}

    # Pehle saare stocks ke bars + RS raw (percentile ke liye)
    scanned = []
    for path in sorted(glob.glob(os.path.join(ROOT, "data/shards/shard_*.json"))):
        shard = json.load(open(path, encoding="utf-8-sig"))
        for sym, bars in shard.items():
            # aadhi candle (flat OHLC, volume ~0) hisaab bigaadti hai — hatao
            if isinstance(bars, list) and len(bars) > 200:
                _v = [b[5] or 0 for b in bars[-51:-1]]
                if bars[-1][2] == bars[-1][3] and _v and (bars[-1][5] or 0) < 0.05 * (sum(_v) / len(_v)):
                    bars = bars[:-1]
            if not isinstance(bars, list) or len(bars) < 200:
                continue
            closes = [b[4] for b in bars]
            if not closes[-1] or closes[-1] <= 0:
                continue

            def ret(k):
                return closes[-1] / closes[-1 - k] - 1 if len(closes) > k else 0
            rs_raw = 0.4 * ret(63) + 0.2 * ret(126) + 0.2 * ret(189) + 0.2 * ret(252)
            scanned.append((sym, bars, rs_raw))

    if len(scanned) < 1000:
        print(f"GUARD: scan universe chhota ({len(scanned)}) — purana safe")
        return 1
    ordered = sorted(scanned, key=lambda x: x[2])
    rs_rank = {sym: max(1, min(99, round((i + 1) / len(ordered) * 99)))
               for i, (sym, _, _) in enumerate(ordered)}

    mcap = fetch_mcap([sym for sym, _, _ in scanned])

    out = []
    for sym, bars, _ in scanned:
        closes = [b[4] for b in bars]
        highs = [b[2] for b in bars]
        lows = [b[3] for b in bars]
        vols = [b[5] or 0 for b in bars]
        n = len(closes)
        close = closes[-1]
        if close * (sma(vols, 20) or 0) <= 1e8:      # liquid > 10cr
            continue
        if close <= sma(closes, 200):                  # above 200 SMA
            continue
        a1 = n > 22 and close / closes[n - 23] > 1.2
        a2 = n > 66 and close / closes[n - 67] >= 1.3
        cap_cr = (mcap.get(sym) or 0) / 1e7
        b_crit = (cap_cr >= 1000
                  and close > 0.75 * max(highs[-253:-1])
                  and close > sma(closes, 50))
        if not (a1 or a2 or b_crit):
            continue

        s50, s150, s200 = sma(closes, 50), sma(closes, 150), sma(closes, 200)
        hi52, lo52 = max(highs[-252:]), min(lows[-252:])
        rs = rs_rank.get(sym)
        tt = sum([close > s50, close > s150, close > s200,
                  s50 > s150 > s200,
                  n > 220 and s200 > sma(closes[:-20], 200),
                  close >= 0.75 * hi52, close >= 1.3 * lo52,
                  (rs or 0) >= 70])
        pivot = max(highs[-21:-1])
        dist = round((close / pivot - 1) * 100, 1) if pivot else None
        entry = round(pivot, 2) if pivot else None
        sl = round(max(min(lows[-10:]), pivot * 0.92), 2) if pivot else None
        prev = closes[-2] or close
        ticker = sym.replace(".NS", "")
        old = old_by_sym.get(ticker, {})

        row = {
            "s": ticker,
            "n": names.get(sym) or old.get("n", ""),
            "c": round(close, 2),
            "p": round((close / prev - 1) * 100, 2),
            "tt": tt,
            "rs": rs,
            "dist": dist,
            # vol 0 wali aakhri candle (no-trade) par pichli traded candle
            "vol": round((vols[-1] or next((v for v in reversed(vols) if v), 0))
                         / sma([v for v in vols if v][-50:], 50), 2)
                   if sma([v for v in vols if v][-50:], 50) else None,
            "range5": round((max(highs[-5:]) - min(lows[-5:])) / close * 100, 1),
            "entry": entry,
            "sl": sl,
        }
        for k in CARRY:
            row[k] = old.get(k, DEFAULTS.get(k))
        # Stage fresh: TT 7+ aur SMA order sahi = Stage 2, warna watch
        row["stage"] = 2 if (tt >= 7 and close > s50 > s150 > s200) else (1 if close > s200 else 4)
        row["base"] = old.get("base")
        row["pocket"] = old.get("pocket", 0)
        # Buy fresh, phone wala rule: pivot zone 0..+5%, volume 1.35x+
        row["buy"] = bool(tt >= 7 and dist is not None and 0 <= dist <= 5
                          and (row["vol"] or 0) >= 1.35)
        # v199 HARESH BREAK (Haresh ki strategy): Stage 2 stock jo
        # previous calendar year ke high ko break karke upar hai = active.
        # Saal IST current year se khud shift hota hai, hardcode nahi.
        hb_year = datetime.now(IST).year - 1
        hb_prev = [b[2] for b in bars
                   if str(b[0]).startswith(str(hb_year)) and b[2]]
        hb_high = max(hb_prev) if hb_prev else None
        row["hb"] = bool(row["stage"] == 2 and hb_high and close > hb_high)
        row["hbPrev"] = round(hb_high, 2) if hb_high else None
        row["hbPct"] = (round((close / hb_high - 1) * 100, 2)
                        if row["hb"] else None)
        row["hbYear"] = hb_year
        row["score"] = round(tt * 10 + (rs or 0)
                             + (15 if row["vcp"] else 0)
                             + (12 if row["mt"] else 0)
                             + (25 if row["tight"] else 0)
                             - abs(dist if dist is not None else 10) * 2, 1)
        out.append(row)

    out.sort(key=lambda x: -x["p"])
    if len(out) < 80 or (old_by_sym and len(out) < len(old_by_sym) * 0.5):
        print(f"GUARD: nayi list {len(out)} vs purani {len(old_by_sym)} — purana safe")
        return 1

    payload = {
        "updated": datetime.now(IST).strftime("%d %b %Y"),
        "source": "Bullopedia Chartink criteria scan (fallback, auto)",
        "stocks": out,
    }
    with open(OUT, "w") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    print(f"OK: Stage 2 saved list {len(out)} stocks")
    return 0


if __name__ == "__main__":
    sys.exit(main())
