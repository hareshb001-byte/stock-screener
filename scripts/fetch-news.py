#!/usr/bin/env python3
"""Fetch latest Indian market news from Google News RSS into data/news.json.

Free, no API key. Run hourly by .github/workflows/news-auto.yml so the
Latest News page reads same-origin data/news.json first (fast, reliable)
instead of depending on browser CORS proxies.
Guard: if no stories come back, the existing data/news.json is left
untouched — old real news with an honest updated time beats an empty file.
"""
import json
import os
import sys
import urllib.parse
import urllib.request
import re
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

QUERIES = [
    "Indian stock market Nifty Sensex when:1d",
    "NSE BSE shares stock market India when:1d",
    "IPO earnings results India stocks when:1d",
]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "news.json")
MAX_ITEMS = 60


def rss_url(query):
    return ("https://news.google.com/rss/search?q=" + urllib.parse.quote(query)
            + "&hl=en-IN&gl=IN&ceid=IN:en")


def fetch_query(query):
    req = urllib.request.Request(rss_url(query), headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        root = ET.fromstring(resp.read())
    items = []
    for node in root.iter("item"):
        title = (node.findtext("title") or "").strip()
        link = (node.findtext("link") or "").strip()
        source = (node.findtext("source") or "").strip()
        pub = (node.findtext("pubDate") or "").strip()
        if not title or not link or not pub:
            continue
        # Faltu SEO khabar asli khabar nahi (v206)
        if re.search(r"share price today|stock price today|share price target|stock price target", title, re.I):
            continue
        try:
            when = parsedate_to_datetime(pub)
        except (TypeError, ValueError):
            continue
        if source and title.lower().endswith(" - " + source.lower()):
            title = title[: len(title) - len(source) - 3].strip()
        items.append({
            "title": title,
            "link": link,
            "source": source or "Google News",
            "time": int(when.timestamp() * 1000),
        })
    return items


def main():
    merged, seen = [], set()
    for query in QUERIES:
        try:
            found = fetch_query(query)
        except Exception as exc:  # one query failing must not kill the run
            print(f"query failed: {query!r}: {exc}", file=sys.stderr)
            continue
        print(f"{query!r}: {len(found)} stories")
        for item in found:
            key = item["title"].lower()[:80]
            if key in seen:
                continue
            seen.add(key)
            merged.append(item)
    if not merged:
        print("No stories fetched; keeping existing data/news.json untouched.")
        return 0
    merged.sort(key=lambda it: it["time"], reverse=True)
    merged = merged[:MAX_ITEMS]
    payload = {
        "updatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "source": "Google News RSS",
        "items": merged,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    print(f"Wrote {len(merged)} stories to data/news.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
