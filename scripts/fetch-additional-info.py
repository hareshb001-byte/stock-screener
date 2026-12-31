#!/usr/bin/env python3
"""Bullopedia Additional Important Information data fetcher.

Har stock ke liye:
  1. FII / DII Position — NSE official shareholding XBRL filing (primary),
     Screener.in shareholding table (fallback). Latest quarter vs previous.
  2. Main Catalyst — NSE Corporate Announcements (last 90 din), category
     (desc) se classify: Order / Results / Deal / Expansion / Regulatory,
     Positive/Negative tag, filing date + PDF link. Pakki filing na mile
     toh catalyst null (site par N/A) — kuch invent nahi hota, amount
     filing category me na ho toh amount dikhaya hi nahi jata.

Symbols stage2.json se aate hain (Stage 2 / Daily Top 20 universe).
Output: data/additional-info.json (purani entries fetch fail par safe).

Rate limit: 1 request/sec ke aas-paas delay, retry ek baar.
NSE GitHub Actions IP par 403 de sakta hai — tab holding Screener fallback
se aayega, catalyst us din purana rahega (force nahi karna).

Env: ADDINFO_LIMIT (400), ADDINFO_DELAY (1.0), ADDINFO_SYMBOLS (test list),
     ADDINFO_SKIP_HOLDING=1, ADDINFO_SKIP_CATALYST=1.
"""
import http.cookiejar
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "additional-info.json")
STAGE2 = os.path.join(ROOT, "stage2.json")
IST = timezone(timedelta(hours=5, minutes=30))
DELAY = float(os.environ.get("ADDINFO_DELAY", "1.0"))
LIMIT = int(os.environ.get("ADDINFO_LIMIT", "400"))
BROWSER_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")

# NSE cookie session (Akamai cookie ke bina API 403 deta hai)
_cookies = http.cookiejar.CookieJar()
_opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(_cookies))


def fetch(url, headers=None, timeout=25, opener=None):
    h = {"User-Agent": BROWSER_UA, "Accept-Language": "en-US,en;q=0.9"}
    if headers:
        h.update(headers)
    req = urllib.request.Request(url, headers=h)
    open_fn = opener.open if opener else urllib.request.urlopen
    with open_fn(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def nse_fetch(url):
    return fetch(url, headers={
        "Accept": "application/json, text/plain, */*",
        "Referer": "https://www.nseindia.com/companies-listing/corporate-filings-announcements",
    }, opener=_opener)


# ---------- 1a. FII/DII: NSE shareholding XBRL (primary) ----------
def _quarter_label(date_str):
    """'30-SEP-2026' / '2026-09-30' -> 'Sep 2026'"""
    for fmt in ("%d-%b-%Y", "%Y-%m-%d", "%d-%m-%Y"):
        try:
            return datetime.strptime(date_str.strip(), fmt).strftime("%b %Y")
        except Exception:
            continue
    return date_str


def parse_xbrl_holding(xml_text):
    """XBRL se InstitutionsForeign/Domestic member ka % nikalo."""
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return None
    contexts = {}
    for ctx in root.iter():
        if ctx.tag.endswith("}context") or ctx.tag == "context":
            cid = ctx.get("id")
            member = ""
            for el in ctx.iter():
                if el.text and "Member" in el.text:
                    member = el.text.strip()
            if cid:
                contexts[cid] = member
    out = {}
    for el in root.iter():
        if "ShareholdingAsAPercentageOfTotalNumberOfShares" not in el.tag:
            continue
        member = contexts.get(el.get("contextRef"), "")
        try:
            val = float(el.text) * 100
        except (TypeError, ValueError):
            continue
        if member.endswith("InstitutionsForeignMember"):
            out["fii"] = round(val, 2)
        elif member.endswith("InstitutionsDomesticMember"):
            out["dii"] = round(val, 2)
    return out or None


def fetch_holding_nse(symbol):
    master = json.loads(nse_fetch(
        "https://www.nseindia.com/api/corporate-share-holdings-master"
        f"?index=equities&symbol={urllib.parse.quote(symbol)}"))
    rows = master if isinstance(master, list) else master.get("data", [])
    rows = [r for r in rows if r.get("xbrl")]
    if len(rows) < 1:
        return None
    # Latest do quarter (list aam taur par latest pehle hoti hai; date se sort karo)
    def row_date(r):
        for key in ("date", "submissionDate", "broadcastDate"):
            if r.get(key):
                try:
                    return datetime.strptime(str(r[key])[:11].strip(), "%d-%b-%Y")
                except Exception:
                    pass
        return datetime.min
    rows.sort(key=row_date, reverse=True)
    got = []
    for r in rows[:2]:
        time.sleep(DELAY)
        vals = parse_xbrl_holding(fetch(r["xbrl"]))
        if vals:
            got.append((_quarter_label(str(r.get("date") or "")), vals))
    if not got:
        return None
    out = {}
    for key in ("fii", "dii"):
        if key in got[0][1]:
            out[key] = {
                "latest": got[0][1][key], "latestQ": got[0][0],
                "prev": got[1][1].get(key) if len(got) > 1 else None,
                "prevQ": got[1][0] if len(got) > 1 else None,
            }
    return out or None


# ---------- 1b. FII/DII: Screener.in table (fallback) ----------
class TableParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tables, self._table, self._row, self._cell = [], None, None, None

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            self._table = []
        elif tag == "tr" and self._table is not None:
            self._row = []
        elif tag in ("td", "th") and self._row is not None:
            self._cell = []

    def handle_endtag(self, tag):
        if tag == "table" and self._table is not None:
            self.tables.append(self._table)
            self._table = None
        elif tag == "tr" and self._row is not None:
            if self._table is not None:
                self._table.append(self._row)
            self._row = None
        elif tag in ("td", "th") and self._cell is not None:
            self._row.append(" ".join("".join(self._cell).split()))
            self._cell = None

    def handle_data(self, data):
        if self._cell is not None:
            self._cell.append(data)


QUARTER_RE = re.compile(r"^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}$")


def parse_shareholding(html):
    p = TableParser()
    p.feed(html)
    for table in p.tables:
        if not table:
            continue
        header = table[0]
        quarters = [c for c in header if QUARTER_RE.match(c)]
        if len(quarters) < 2:
            continue
        rows = {}
        for row in table[1:]:
            if not row:
                continue
            label = row[0].replace("+", "").strip().lower()
            if label in ("fiis", "fii", "foreign institutions"):
                rows["fii"] = row
            elif label in ("diis", "dii", "domestic institutions"):
                rows["dii"] = row
        if not rows:
            continue
        offset = len(header) - len(quarters)
        out = {}
        for key, row in rows.items():
            vals = []
            for cell in row[offset:offset + len(quarters)]:
                m = re.search(r"([\d.]+)\s*%", cell)
                vals.append(float(m.group(1)) if m else None)
            pairs = [(q, v) for q, v in zip(quarters, vals) if v is not None]
            if len(pairs) >= 2:
                out[key] = {"latest": pairs[-1][1], "latestQ": pairs[-1][0],
                            "prev": pairs[-2][1], "prevQ": pairs[-2][0]}
            elif len(pairs) == 1:
                out[key] = {"latest": pairs[0][1], "latestQ": pairs[0][0],
                            "prev": None, "prevQ": None}
        if out:
            return out
    return None


def fetch_holding_screener(symbol):
    # GitHub IP par kabhi-kabhi pehli baar block/403 aata hai — ek retry,
    # consolidated pehle fir standalone. Fake kuch nahi, jo mile wahi.
    for attempt in range(2):
        for suffix in ("/consolidated/", "/"):
            try:
                html = fetch(
                    f"https://www.screener.in/company/{urllib.parse.quote(symbol, safe='')}{suffix}",
                    headers={"Accept": "text/html,application/xhtml+xml",
                             "Referer": "https://www.screener.in/"})
            except Exception:
                continue
            got = parse_shareholding(html)
            if got:
                return got
        time.sleep(DELAY * 2)
    return None


def fetch_holding(symbol):
    """(holding_dict, source_label) — NSE pehle, Screener fallback."""
    try:
        got = fetch_holding_nse(symbol)
        if got:
            return got, "NSE shareholding filing (XBRL)"
    except Exception:
        pass
    time.sleep(DELAY)
    try:
        got = fetch_holding_screener(symbol)
        if got:
            return got, "Screener.in (exchange shareholding filing)"
    except Exception:
        pass
    return None, None


# ---------- 1c. Holding merge guard + smart daily check ----------
_MONTHS = {m: i + 1 for i, m in enumerate(
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
     "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])}


def quarter_key(label):
    """'Sep 2026' -> (2026, 9); samajh na aaye toh None."""
    m = re.match(r"^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})$",
                 str(label or "").strip())
    return (int(m.group(2)), _MONTHS[m.group(1)]) if m else None


def expected_quarter(today):
    """Sabse naya quarter jiska filing aana shuru ho chuka ho
    (quarter khatm ke 7 din baad se check shuru)."""
    cands = []
    for year in (today.year - 1, today.year):
        for month, day in ((3, 31), (6, 30), (9, 30), (12, 31)):
            end = datetime(year, month, day).date()
            if end + timedelta(days=7) <= today:
                cands.append((year, month))
    return max(cands) if cands else None


def merge_holding(entry, holding, source, today):
    """Per-field guard: naya quarter hi purane ko badle. Same quarter me
    pakka XBRL number Screener ke rounded number se kabhi downgrade na ho.
    Purana quarter aaye toh purana safe. True = kuch accept hua."""
    accepted = False
    kept_xbrl = False
    old_source = entry.get("holdingSource") or ""
    for key in ("fii", "dii"):
        if key not in holding:
            continue
        old = entry.get(key) or {}
        new_q = quarter_key(holding[key].get("latestQ"))
        old_q = quarter_key(old.get("latestQ"))
        if old and old_q and new_q and new_q < old_q:
            kept_xbrl = kept_xbrl or "XBRL" in old_source
            continue
        if (old and new_q and old_q and new_q == old_q
                and "XBRL" in old_source and "XBRL" not in (source or "")):
            kept_xbrl = True
            continue
        entry[key] = holding[key]
        accepted = True
    if accepted:
        entry["holdingAsOf"] = today.isoformat()
        if not kept_xbrl:
            entry["holdingSource"] = source
    return accepted


def holding_is_stale(entry, today):
    exp = expected_quarter(today)
    for key in ("fii", "dii"):
        cur = entry.get(key) or {}
        q = quarter_key(cur.get("latestQ"))
        if not cur or q is None or (exp and q < exp):
            return True
    return False


# ---------- 2. Main Catalyst: NSE Corporate Announcements ----------
# desc category -> (type, tag, apne shabdon me title). Amount category me
# nahi hota, isliye amount invent nahi karte; PDF link saath jata hai.
CATALYST_RULES = [
    (r"bagging|receiving of orders|order.*contract", "Order", "Positive",
     "Naya order / contract mila — exchange filing"),
    (r"acquisition|joint venture|memorandum of understanding|scheme of arrangement",
     "Deal", "Positive", "Deal / acquisition / JV ki filing aayi"),
    (r"capacity expansion|expansion", "Expansion", "Positive",
     "Capacity expansion ki filing aayi"),
    (r"financial results|outcome of board meeting", "Results", "Neutral",
     "Quarterly results ki filing aayi (board meeting outcome)"),
    (r"strikes|lockouts|litigation|action.*taken|orders passed|penalt|fine|"
     r"resignation|default|fraud|search|seizure|raid",
     "Regulatory", "Negative", "Regulatory / negative khabar ki filing aayi"),
    (r"press release|general updates", None, None, None),  # sirf keyword mile tab
]
PRESS_KEYWORDS = [
    (r"\border\b|\bcontract\b|\baward", "Order", "Positive",
     "Order / contract ki press release aayi"),
    (r"acquisition|partnership|joint venture", "Deal", "Positive",
     "Partnership / deal ki press release aayi"),
    (r"expansion|new plant|capacity", "Expansion", "Positive",
     "Expansion ki press release aayi"),
    (r"approval|licen[cs]e", "Regulatory", "Positive",
     "Approval / licence ki press release aayi"),
]
IGNORE_RE = re.compile(
    r"trading window|newspaper|certificate|shareholders meeting|analyst|"
    r"investor meet|record date|book closure|loss of share|duplicate share|"
    r"change in registrar|change in address|compliance", re.I)


def classify_announcement(desc, text=""):
    low = (desc or "").lower()
    if IGNORE_RE.search(low):
        return None
    for pat, ctype, tag, title in CATALYST_RULES:
        if re.search(pat, low):
            if ctype:
                return ctype, tag, title
            for kpat, ktype, ktag, ktitle in PRESS_KEYWORDS:
                if re.search(kpat, (text or "").lower()):
                    return ktype, ktag, ktitle
            return None
    return None


def fetch_catalyst(symbol, today):
    """(catalyst_or_None, checked_bool) — NSE announcements, last 90 din."""
    frm = (today - timedelta(days=90)).strftime("%d-%m-%Y")
    to = today.strftime("%d-%m-%Y")
    url = ("https://www.nseindia.com/api/corporate-announcements"
           f"?index=equities&symbol={urllib.parse.quote(symbol)}"
           f"&from_date={frm}&to_date={to}")
    try:
        rows = json.loads(nse_fetch(url))
    except Exception:
        return None, False
    if isinstance(rows, dict):
        rows = rows.get("data", [])
    best = None
    for r in rows or []:
        desc = r.get("desc") or ""
        text = r.get("attchmntText") or r.get("voiceSummary") or ""
        cls = classify_announcement(desc, text)
        if not cls:
            continue
        raw_date = str(r.get("an_dt") or r.get("sort_date") or "")[:11].strip()
        try:
            when = datetime.strptime(raw_date, "%d-%b-%Y").date()
        except Exception:
            continue
        if when < today - timedelta(days=90) or when > today:
            continue
        # v193: asli khabar (Order/Deal/Expansion/Regulatory) hamesha
        # aam Results filing se upar; Results sirf tab jab aur kuch na ho.
        cand = {"title": cls[2], "date": when.isoformat(),
                "source": "NSE corporate announcement",
                "tag": cls[1], "type": cls[0],
                "url": r.get("attchmntFile") or ""}
        rank = 0 if cand["type"] == "Results" else 1
        if best is None or (rank, cand["date"]) > (best[0], best[1]["date"]):
            best = (rank, cand)
    return (best[1] if best else None), True


def main():
    today = datetime.now(IST).date()
    only = os.environ.get("ADDINFO_SYMBOLS", "").strip()
    if only:
        symbols = [(s.strip().upper(), s.strip().upper()) for s in only.split(",") if s.strip()]
    else:
        with open(STAGE2) as f:
            stage2 = json.load(f)
        symbols = [(s["s"], s.get("n") or s["s"]) for s in stage2.get("stocks", [])]
    symbols = symbols[:LIMIT]

    existing = {}
    if os.path.exists(OUT):
        try:
            existing = json.load(open(OUT)).get("stocks", {})
        except Exception:
            existing = {}

    stocks = dict(existing)
    holding_ok = catalyst_ok = checked = holding_tried = 0
    # Holding mode: full = sab (Monday), smart = sirf purane/missing quarter
    # wale, roz thode-thode ghumte hue (daily auto, bojh kam, naya filing
    # kuch din me khud pakda jaye). Muse/user ko kuch nahi karna.
    holding_mode = os.environ.get("ADDINFO_HOLDING_MODE", "full").strip().lower()
    smart_pick = None
    if holding_mode == "smart" and os.environ.get("ADDINFO_SKIP_HOLDING") != "1":
        stale = [sym for sym, _ in symbols
                 if holding_is_stale(stocks.get(sym, {}), today)]
        cap = int(os.environ.get("ADDINFO_HOLDING_LIMIT", "80"))
        if len(stale) > cap:
            start = (today.toordinal() * cap) % len(stale)
            stale = [stale[(start + j) % len(stale)] for j in range(cap)]
        smart_pick = set(stale)
        print(f"smart holding: {len(smart_pick)} stale symbols check honge", flush=True)
    # NSE cookie warmup (bina iske kabhi-kabhi pehli API call 403 deti hai)
    try:
        fetch("https://www.nseindia.com/", opener=_opener, timeout=15)
    except Exception:
        pass
    for i, (sym, name) in enumerate(symbols):
        entry = dict(stocks.get(sym, {}))
        if (os.environ.get("ADDINFO_SKIP_HOLDING") != "1"
                and (smart_pick is None or sym in smart_pick)):
            holding_tried += 1
            holding, source = fetch_holding(sym)
            time.sleep(DELAY)
            if holding:
                holding_ok += 1
                merge_holding(entry, holding, source, today)
        if os.environ.get("ADDINFO_SKIP_CATALYST") != "1":
            catalyst, was_checked = fetch_catalyst(sym, today)
            time.sleep(DELAY)
            if was_checked:
                checked += 1
                # Haath se verify kiya hua amount-wala catalyst, script ke
                # bina-amount wale se purana ho tabhi badlo.
                old = entry.get("catalyst")
                if catalyst and (not old or catalyst["date"] >= old.get("date", "")):
                    entry["catalyst"] = catalyst
                    catalyst_ok += 1
                elif not old:
                    entry["catalyst"] = None
                entry["catalystChecked"] = today.isoformat()
        if entry:
            stocks[sym] = entry
        if (i + 1) % 25 == 0:
            print(f"{i + 1}/{len(symbols)} done · holding {holding_ok} · catalyst {catalyst_ok}", flush=True)

    out = {
        "updated": today.isoformat(),
        "sourceNote": "FII/DII: NSE shareholding filing XBRL (quarterly), fallback Screener.in. "
                      "Catalyst: NSE corporate announcements last 90 din; na mile toh N/A.",
        "coverage": {
            "symbolsTried": len(symbols),
            "holdingFound": holding_ok,
            "holdingTried": holding_tried,
            "holdingMode": holding_mode,
            "catalystChecked": checked,
            "catalystFound": catalyst_ok,
            "totalStocksInFile": len(stocks),
        },
        "stocks": stocks,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(out, f, ensure_ascii=False, indent=1, sort_keys=True)
    print(json.dumps(out["coverage"], indent=1))


if __name__ == "__main__":
    sys.exit(main())
