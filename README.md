# NSE Minervini AI Scanner & SEPA Mentor

A rule-based **Mark Minervini SEPA & VCP** chart analysis terminal for **all NSE India equities** (Large Cap, Mid Cap, Small/Micro Cap, and Recent IPOs).

## Features
- **8-Point Minervini Trend Template & Stage Analysis** (`Stage 1–4`, plus **IPO Primary Base** mode)
- **Annotated SEPA/VCP Study Chart** (50/200-day averages, staged contractions, pivot, stop, reward targets, breakout-volume and dry-up callouts; not a live trade signal)
- **10-Year Historical Back-Data & Study Replay Time Machine** (`+1M / +3M / +6M / +12M` forward outcome tracking)
- **Buy / Sell Analyst Desk & Position Size Calculator**
- **Full NSE Radar Scanner** (~2,618 equities across Large, Mid, Small, Micro & IPOs with pattern filters)
- **Radar scan auto-save** to IndexedDB in the current browser/device, restoring completed or interrupted results locally (not synced across devices)
- **Personal multi-list watchlists** with analyzer add/remove, local persistence, search, filters, sorting, and manual reorder; prices get a near-live overlay when the watchlist loads
- **Near-live selected-stock price (free, no API key):** the open stock auto-updates every 60 seconds during NSE hours (09:15–15:30 IST) from TradingView's public scanner feed, with Yahoo Finance intraday bars as fallback. The current session candle is merged into the daily chart, so the price, change %, volume and analysis stay current even if the daily snapshot is stale. Outside market hours it shows the last session close.
- **Market data diagnostics** show the feed source, the provider's market time and when the price was last checked, so any provider delay is visible instead of hidden
- **Full-NSE static snapshots refresh after market close** (16:45 IST, with an 08:45 IST retry) by merging the latest session bar for all ~2,618 symbols in a few batched requests; these power the radar scanner and daily history
- **Not a tick-by-tick real-time feed:** the free near-live sources can delay NSE quotes, and the radar scanner still runs on daily snapshot data. For true real-time data, a broker API (Upstox / Angel One / Fyers / Zerodha) with a small backend would be needed.
- **Dual Mode:** Runs locally via `start.bat` (`server.ps1`) or statically on **GitHub Pages**!
