# NSE Minervini AI Scanner & SEPA Mentor

A rule-based **Mark Minervini SEPA & VCP** chart analysis terminal for **all NSE India equities** (Large Cap, Mid Cap, Small/Micro Cap, and Recent IPOs).

## Features
- **8-Point Minervini Trend Template & Stage Analysis** (`Stage 1–4`, plus **IPO Primary Base** mode)
- **Annotated SEPA/VCP Study Chart** (50/200-day averages, staged contractions, pivot, stop, reward targets, breakout-volume and dry-up callouts; not a live trade signal)
- **10-Year Historical Back-Data & Study Replay Time Machine** (`+1M / +3M / +6M / +12M` forward outcome tracking)
- **Buy / Sell Analyst Desk & Position Size Calculator**
- **Full NSE Radar Scanner** (~2,618 equities across Large, Mid, Small, Micro & IPOs with pattern filters)
- **Radar scan auto-save** to IndexedDB in the current browser/device, restoring completed or interrupted results locally (not synced across devices)
- **Personal multi-list watchlists** with analyzer add/remove, local persistence, search, filters, sorting, and manual reorder; market fields reuse the existing delayed daily data feed
- **Market data diagnostics and refresh controls** with manual refresh and selected-stock refresh checks every 30 minutes during regular NSE trading hours while the app is open
- **Full-NSE static snapshots refresh once after market close** using paced Yahoo Finance requests to reduce rate-limit failures
- **Data is delayed daily OHLCV from Yahoo Finance, not a real-time quote feed**; static snapshots and provider rate limits can leave symbols stale
- **Dual Mode:** Runs locally via `start.bat` (`server.ps1`) or statically on **GitHub Pages**!
