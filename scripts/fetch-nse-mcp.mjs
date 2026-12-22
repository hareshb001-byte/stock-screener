// Fetch official NSE live quotes via NSE's public MCP server and write a
// compact same-origin snapshot the Bullopedia site can read (the MCP endpoint
// itself only allows NSE domains via CORS, so the browser cannot call it).
// No dependencies: Node 18+ global fetch. Run: node scripts/fetch-nse-mcp.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MCP_URL = "https://mcp.nseindia.in/cmmkt/mcp";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "nse-live.json");
const r2 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : null);

async function callTool(name, args, attempt = 0) {
  try {
    const res = await fetch(MCP_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      signal: AbortSignal.timeout(60000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const text = json?.result?.content?.[0]?.text;
    if (!text) throw new Error("empty MCP response");
    return JSON.parse(text);
  } catch (err) {
    if (attempt >= 2) throw err;
    await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
    return callTool(name, args, attempt + 1);
  }
}

const quotes = {};
let marketTime = null;
// cm_get_equity_stocks caps at 500 per call; prefix batches cover the market.
for (const prefix of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") {
  const data = await callTool("cm_get_equity_stocks", { limit: 500, symbolFilter: prefix });
  if (data.updatedAt) marketTime = data.updatedAt;
  for (const s of data.stocks || []) {
    if (!s.symbol || !(Number(s.lastTradedPrice) > 0)) continue;
    // Compact array per symbol: [ltp, open, high, low, prevClose, changePct, volume]
    quotes[s.symbol] = [
      r2(s.lastTradedPrice), r2(s.openPrice), r2(s.highPrice), r2(s.lowPrice),
      r2(s.preClosePrice), r2(s.perChange), Math.round(Number(s.volume) || 0)
    ];
  }
  console.log(prefix, data.returned, "total", Object.keys(quotes).length);
}

const indices = {};
try {
  const data = await callTool("cm_get_live_indices", { group: "all", nameFilter: "" });
  const keep = ["NIFTY 50", "NIFTY BANK", "NIFTY NEXT 50", "NIFTY MIDCAP 100", "NIFTY SMALLCAP 100", "NIFTY 500", "INDIA VIX"];
  for (const list of Object.values(data.indices || {})) {
    for (const ix of list || []) {
      if (keep.includes(ix.indexName)) {
        indices[ix.indexName] = {
          last: r2(ix.last), prevClose: r2(ix.previousClose),
          change: r2(ix.change), changePct: r2(ix.percChange),
          open: r2(ix.open), high: r2(ix.high), low: r2(ix.low)
        };
      }
    }
  }
} catch (err) {
  console.warn("indices fetch failed:", err.message);
}

const count = Object.keys(quotes).length;
if (count < 1000) throw new Error(`Only ${count} quotes from NSE MCP, refusing to write snapshot`);

const payload = {
  updatedAt: new Date().toISOString(),
  marketTime,
  source: "NSE MCP (official)",
  quoteFields: ["ltp", "open", "high", "low", "prevClose", "changePct", "volume"],
  count,
  quotes,
  indices
};
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(payload));
console.log(`Wrote ${OUT}: ${count} quotes, ${Object.keys(indices).length} indices, FSL=${JSON.stringify(quotes.FSL)}`);
