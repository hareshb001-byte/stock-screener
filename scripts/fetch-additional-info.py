#!/usr/bin/env python3
"""Bullopedia Additional Important Information data fetcher.

Har stock ke liye:
  1. FII / DII Position — Screener.in company page ki shareholding table
     (exchange filings se compiled), latest quarter vs previous quarter.
  2. Main Catalyst — Google News RSS (last 90 din), sirf order / order book /
     results / deal / expansion / regulatory wali khabar, Positive/Negative tag
     ke saath. Pakki khabar na mile toh catalyst null (site par N/A) —
     kuch invent nahi hota.

Symbols stage2.json se aate hain (Stage 2 / Daily Top 20 universe).
Output: data/additional-info.json (purani entries fetch fail par safe rehti hain).

Rate limit: har request ke beech delay, ek run me limited symbols.
Env: ADDINFO_LIMIT (default 400), ADDINFO_DELAY (default 1.2 sec),
     ADDINFO_SYMBOLS (comma list, test ke liye).
"""
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "additional-info.json")
STAGE2 = os.path.join(ROOT, "stage2.json")
IST = timezone(timedelta(hours=5, minutes=30))
UA = {"User-Agent": "Mozilla/5.0 (compatible; BullopediaData/1.0; +https://hareshb001-byte.github.io/stock-screener/)"}
DELAY = float(os.environ.get("ADDINFO_DELAY", "1.2"))
LIMIT = int(os.environ.get("ADDINFO_LIMIT", "400"))


def fetch(url, timeout=25):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


# ---------- Screener shareholding parsing ----------
class TableParser(HTMLParser):
    """Page ki saari tables ko rows/cells me todta hai."""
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
    """Screener shareholding table se FII/DII latest vs previous quarter.
    Return None agar table na mile / numbers parse na hon."""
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
        if "fii" not in rows and "dii" not in rows:
            continue
        # Header me pehla cell khali/label hota hai; quarter cells uske baad.
        offset = len(header) - len(quarters)
        out = {}
        for key, row in rows.items():
            vals = []
            for cell in row[offset:offset + len(quarters)]:
                m = re.search(r"([\d.]+)\s*%", cell)
                vals.append(float(m.group(1)) if m else None)
            # Latest do non-null quarter lo (kuch companies ka latest quarter khali hota hai)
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


def fetch_holding(symbol):
    for suffix in ("/consolidated/", "/"):
        try:
            html = fetch(f"https://www.screener.in/company/{urllib.parse.quote(symbol)}{suffix}")
        except Exception:
            continue
        got = parse_shareholding(html)
        if got:
            return got
    return None


# ---------- Catalyst (Google News RSS) ----------
CATALYST_TYPES = [
    ("Order", r"\b(order|contract|wins?|bags?|secures?|awarded|loa|letter of award)\b"),
    ("Order Book", r"\border book\b"),
    ("Results", r"\b(results?|profit|revenue|earnings|q[1-4] fy|quarterly)\b"),
    ("Deal", r"\b(acquisition|acquires?|stake|merger|joint venture|jv|deal|buyout)\b"),
    ("Expansion", r"\b(expansion|capacity|new plant|capex|commission\w*|inaugurat\w*)\b"),
    ("Regulatory", r"\b(approval|approved|licen[cs]e|sebi|rbi|regulat\w*|tariff|policy)\b"),
]
NEGATIVE_RE = re.compile(
    r"\b(loss|decline[sd]?|falls?|drops?|penalt\w*|fine[sd]?|fraud|probe|investigat\w*|"
    r"downgrade[sd]?|resign\w*|stake sale|sell[s]? stake|default|ban|halt|delay[sd]?|"
    r"cancel\w*|weak|miss(es)?|below estimates|notice|raid|seiz\w*)\b", re.I)
POSITIVE_RE = re.compile(
    r"\b(order|contract|wins?|bags?|secures?|awarded|profit (up|jumps?|rises?|surges?)|"
    r"revenue (up|jumps?|rises?|grows?)|growth|expansion|approval|approved|acquisition|"
    r"record|highest|surge[sd]?|jump[sd]?|rally|rallies)\b", re.I)


def classify_catalyst(title):
    """(type, tag) ya None — ambiguous khabar catalyst nahi banti."""
    low = title.lower()
    ctype = None
    for name, pat in CATALYST_TYPES:
        if re.search(pat, low):
            ctype = name
            break
    if not ctype:
        return None
    if NEGATIVE_RE.search(title):
        return ctype, "Negative"
    if POSITIVE_RE.search(title):
        return ctype, "Positive"
    return None


def fetch_catalyst(symbol, name, today):
    """Last 90 din ki sabse taaza pakki catalyst khabar, warna None.
    Return (catalyst_or_None, checked_bool)."""
    query_name = re.sub(r"\b(Ltd|Limited|India|Company|Corporation|Corp)\b\.?", "", name or symbol).strip()
    q = f'"{query_name}" (order OR contract OR results OR profit OR acquisition OR expansion OR approval) when:90d'
    url = ("https://news.google.com/rss/search?q=" + urllib.parse.quote(q) +
           "&hl=en-IN&gl=IN&ceid=IN:en")
    try:
        xml = fetch(url)
    except Exception:
        return None, False
    try:
        root = ET.fromstring(xml)
    except ET.ParseError:
        return None, False
    cutoff = today - timedelta(days=90)
    name_tokens = [t.lower() for t in re.findall(r"[A-Za-z]{3,}", query_name)][:3]
    best = None
    for item in root.iter("item"):
        title = (item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        pub = item.findtext("pubDate") or ""
        source_el = item.find("source")
        source = (source_el.text or "").strip() if source_el is not None else ""
        # Google News title ke end me " - Source" hota hai, use alag karo
        if source and title.endswith(" - " + source):
            title = title[: -len(source) - 3].strip()
        try:
            when = parsedate_to_datetime(pub).astimezone(IST).date()
        except Exception:
            continue
        if when < cutoff or when > today:
            continue
        low = title.lower()
        if symbol.lower() not in low and not any(t in low for t in name_tokens):
            continue
        cls = classify_catalyst(title)
        if not cls:
            continue
        cand = {"title": title[:180], "date": when.isoformat(),
                "source": source or "Google News", "tag": cls[1],
                "type": cls[0], "url": link}
        if best is None or cand["date"] > best["date"]:
            best = cand
    return best, True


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
    holding_ok = catalyst_ok = checked = 0
    for i, (sym, name) in enumerate(symbols):
        entry = dict(stocks.get(sym, {}))
        holding = None
        if os.environ.get("ADDINFO_SKIP_HOLDING") != "1":
            holding = fetch_holding(sym)
            time.sleep(DELAY)
        if holding:
            entry.update(holding)
            entry["holdingSource"] = "Screener.in (exchange shareholding filing)"
            entry["holdingAsOf"] = today.isoformat()
            holding_ok += 1
        catalyst, was_checked = None, False
        if os.environ.get("ADDINFO_SKIP_CATALYST") != "1":
            catalyst, was_checked = fetch_catalyst(sym, name, today)
            time.sleep(DELAY)
        if was_checked:
            checked += 1
            entry["catalyst"] = catalyst
            entry["catalystChecked"] = today.isoformat()
            if catalyst:
                catalyst_ok += 1
        if entry:
            stocks[sym] = entry
        if (i + 1) % 25 == 0:
            print(f"{i + 1}/{len(symbols)} done · holding {holding_ok} · catalyst {catalyst_ok}", flush=True)

    out = {
        "updated": today.isoformat(),
        "sourceNote": "FII/DII: Screener.in shareholding (exchange filings, quarterly). "
                      "Catalyst: Google News RSS last 90 din, sirf pakki order/results/deal/expansion/regulatory khabar; na mile toh N/A.",
        "coverage": {
            "symbolsTried": len(symbols),
            "holdingFound": holding_ok,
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
