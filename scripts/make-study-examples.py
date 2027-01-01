#!/usr/bin/env python3
"""Study page ke 'Aaj ka Example' stocks chuno — scanner wale hi criteria se.
Shards (daily bars) + NSE live snapshot se data/study-examples.json banta hai.
Learn page pehle phone ke Stage 2 cache se live example leti hai;
ye file uska fallback hai (date label ke saath)."""
import json, glob, os, statistics

ROOT = os.path.join(os.path.dirname(__file__), "..")

def load(path):
    with open(os.path.join(ROOT, path), encoding="utf-8-sig") as f:
        return json.load(f)

names = {}
try:
    for s in load("nse-universe.json").get("stocks", []):
        names[s.get("ticker", "")] = s.get("name", "")
except Exception:
    pass

live = {}
live_date = ""
try:
    d = load("data/nse-live.json")
    live = d.get("quotes", {})
    live_date = (d.get("marketTime") or d.get("updatedAt") or "")[:10]
except Exception:
    pass

def sma(a, k):
    return sum(a[-k:]) / k if len(a) >= k else None

stocks = []
last_date = ""
for path in sorted(glob.glob(os.path.join(ROOT, "data/shards/shard_*.json"))):
    shard = json.load(open(path, encoding="utf-8-sig"))
    for sym, bars in shard.items():
        if len(bars) > 200:  # aadhi candle hatao, hisaab saaf rahe
            _v = [b[5] or 0 for b in bars[-51:-1]]
            if bars[-1][2] == bars[-1][3] and _v and (bars[-1][5] or 0) < 0.05 * (sum(_v) / len(_v)):
                bars = bars[:-1]
        if len(bars) < 200:
            continue
        closes = [b[4] for b in bars]; highs = [b[2] for b in bars]
        lows = [b[3] for b in bars]; vols = [b[5] or 0 for b in bars]
        close = closes[-1]
        if close <= 0 or close * sma(vols, 20) <= 1e8:  # liquidity: 10cr+
            continue
        last_date = max(last_date, bars[-1][0])
        s50, s150, s200 = sma(closes, 50), sma(closes, 150), sma(closes, 200)
        hi52, lo52 = max(highs[-252:]), min(lows[-252:])
        def ret(k):
            idx = max(0, len(closes) - 1 - k)
            return close / closes[idx] - 1 if closes[idx] else 0
        rs_raw = 0.4 * ret(63) + 0.2 * ret(126) + 0.2 * ret(189) + 0.2 * ret(252)
        pivot = max(highs[-21:-1])
        rng = lambda k: (max(highs[-k:]) - min(lows[-k:])) / close * 100
        stocks.append(dict(
            s=sym.replace(".NS", ""), n=names.get(sym.replace(".NS", ""), ""),
            c=round(close, 2), p=round((close / closes[-2] - 1) * 100, 2),
            s50=s50, s150=s150, s200=s200, hi52=hi52, lo52=lo52, rs_raw=rs_raw,
            dist=round((close / pivot - 1) * 100, 1), range5=round(rng(5), 1),
            range15=round(rng(15), 1),
            vol=round(vols[-1] / sma(vols, 50), 2) if sma(vols, 50) else None,
            dry=round(sma(vols, 5) / sma(vols, 50), 2) if sma(vols, 50) else None,
            gap=round((bars[-1][1] / closes[-2] - 1) * 100, 2),
            bar_date=bars[-1][0],
            upmove=round((close / closes[-41] - 1) * 100, 1) if len(closes) > 40 else 0,
            sma200_up=len(closes) > 221 and s200 > sma(closes[:-21], 200),
            shake=max(((max(highs[max(0,i-5):i+1]) - lows[i]) / max(highs[max(0,i-5):i+1]) * 100
                       if closes[i] > lows[i] * 1.06 else 0) for i in range(len(bars)-15, len(bars))),
            mother=max(((highs[i]-lows[i])/closes[i]*100 if closes[i] >= lows[i]+0.7*(highs[i]-lows[i]) else 0)
                       for i in range(len(bars)-12, len(bars)-2)),
            supply=round((close / max(highs[-120:-5]) - 1) * 100, 1),
            volseq=round((vols[-1]/sma(vols,50)) / max(0.2, sma(vols[-6:-1],5)/sma(vols,50)), 2) if sma(vols,50) else 0,
        ))

# RS Rank 1-99 percentile
ordered = sorted(stocks, key=lambda x: x["rs_raw"])
for i, st in enumerate(ordered):
    st["rs"] = max(1, min(99, round((i + 1) / len(ordered) * 99)))
for st in stocks:
    c = st["c"]
    # v206 ek hisaab: TT/stage hu-ba-hu phone (minervini.js) wale
    tt = sum([c > st["s150"] and c > st["s200"], st["s150"] > st["s200"],
              st["sma200_up"], st["s50"] > st["s150"] and st["s50"] > st["s200"],
              c > st["s50"], c >= 1.3 * st["lo52"], c >= 0.75 * st["hi52"],
              st["rs"] >= 70])
    st["tt"] = tt
    if tt == 8 or (c > st["s200"] and st["s150"] > st["s200"]
                   and st["sma200_up"] and tt >= 6):
        st["stage"] = 2
    elif c < st["s200"] and not st["sma200_up"] and st["s50"] < st["s150"]:
        st["stage"] = 4
    elif c < st["s50"] and st["s50"] < st["s150"] and c < 0.85 * st["hi52"] and not st["sma200_up"]:
        st["stage"] = 3
    else:
        st["stage"] = 1
    st["tight"] = st["range5"] <= 6.5 and st["dist"] >= -8
    st["score"] = round(tt * 10 + st["rs"] + (25 if st["tight"] else 0) - abs(st["dist"]) * 2, 1)
    q = live.get(st["s"])
    # v206: live price/day% sirf tab jab live date = candle date.
    # Pehle gap 31 Dec candle ka aur day% 1 Jan live ka mix ho raha
    # tha, EP example galat gate par atak raha tha.
    if q and live_date and live_date == st["bar_date"]:
        st["c"], st["p"] = q[0], q[5]

def pick(pool, key, used):
    pool = sorted(pool, key=key, reverse=True)
    for st in pool:
        if st["s"] not in used:
            used.add(st["s"]); return st
    return pool[0] if pool else None

used = set()
examples = {}
def pick_gate(pool, key, used, fallback):
    return pick(pool, key, used) or pick(fallback, key, used)
examples["top"] = pick([s for s in stocks if s["stage"] == 2 and s["tt"] >= 7 and s["rs"] >= 70],
                       lambda s: s["score"], used)
examples["vcp"] = pick([s for s in stocks if s["stage"] == 2 and s["tight"] and s["tt"] >= 7 and s["rs"] >= 70 and -8 <= s["dist"] <= 2],
                       lambda s: (s["rs"] - s["range5"] * 4), used)
examples["rs"] = pick([s for s in stocks if s["rs"] >= 95 and s["tt"] >= 7],
                      lambda s: s["rs"] * 10 + s["score"], used)
examples["volume"] = pick([s for s in stocks if s["stage"] == 2 and s["tt"] >= 7 and s["rs"] >= 70 and s["dry"] is not None and s["dry"] <= 0.7
                           and -8 <= s["dist"] <= 2], lambda s: s["rs"] - s["dry"] * 30, used)
examples["linear"] = pick([s for s in stocks if s["stage"] == 2 and s["tt"] >= 7 and s["rs"] >= 70 and s["range15"] <= 10 and s["dist"] >= -6
                           and s["upmove"] >= 15], lambda s: s["rs"] - s["range15"] * 3, used)
examples["ep"] = pick_gate([s for s in stocks if s["bar_date"] == last_date and s["stage"] == 2 and s["tt"] >= 6 and s["gap"] >= 3 and s["p"] >= 4 and (s["vol"] or 0) >= 1.8],
                      lambda s: s["p"] + (s["vol"] or 0) * 2, used,
                      [s for s in stocks if s["bar_date"] == last_date and s["stage"] == 2 and s["tt"] >= 6 and s["gap"] >= 2 and s["p"] >= 3 and (s["vol"] or 0) >= 1.5])
examples["leader"] = pick([s for s in stocks if s["rs"] >= 90 and s["tt"] >= 8],
                          lambda s: s["score"], used)
examples["shakeout"] = pick([s for s in stocks if s["stage"] == 2 and s["shake"] >= 9 and s["dist"] >= -12 and s["tt"] >= 7 and s["rs"] >= 70],
                            lambda s: s["shake"] + s["rs"] * 0.2, used)
examples["mother"] = pick([s for s in stocks if s["stage"] == 2 and s["mother"] >= 5 and s["tt"] >= 7 and s["rs"] >= 70 and s["dry"] is not None and s["dry"] <= 0.8 and -7 <= s["dist"] <= 3],
                          lambda s: s["mother"] * 3 + s["rs"] * 0.2, used)
examples["supply"] = pick([s for s in stocks if s["stage"] == 2 and s["tt"] >= 7 and s["rs"] >= 70 and s["rs"] >= 80 and -4 <= s["supply"] <= 1.5],
                          lambda s: s["rs"] - abs(s["supply"]) * 5, used)
examples["volseq"] = pick_gate([s for s in stocks if s["stage"] == 2 and s["tt"] >= 7 and s["rs"] >= 70 and s["dry"] is not None and s["dry"] <= 1.1
                           and (s["vol"] or 0) >= 1.3 and s["p"] > 0], lambda s: s["volseq"] * 10 + s["rs"] * 0.2, used,
                           [s for s in stocks if s["stage"] == 2 and s["tt"] >= 7 and s["rs"] >= 70 and (s["vol"] or 0) >= 1.3 and s["p"] > 0])
examples["weak"] = pick([s for s in stocks if s["rs"] <= 40 and s["c"] < s["s50"]],
                        lambda s: -s["rs"], used)

def clean(st):
    if not st:
        return None
    return {k: st[k] for k in ("s", "n", "c", "p", "rs", "tt", "dist", "range5", "vol", "dry", "gap", "stage")}

out = {"date": live_date or last_date, "barsDate": last_date,
       "examples": {k: clean(v) for k, v in examples.items()}}
with open(os.path.join(ROOT, "data/study-examples.json"), "w") as f:
    json.dump(out, f, separators=(",", ":"))
print(out["date"], {k: (v["s"], v["rs"], v["tt"], v["dist"]) if v else None
                    for k, v in out["examples"].items()})
