// Frontend controller for NSE Minervini AI Scanner + Bullopedia Momentum Intelligence

(function () {
  const QUICK_PICKS = [
    { symbol: "TRENT.NS", label: "TRENT" },
    { symbol: "HAL.NS", label: "HAL" },
    { symbol: "BEL.NS", label: "BEL" },
    { symbol: "DIXON.NS", label: "DIXON" },
    { symbol: "KAYNES.NS", label: "KAYNES" },
    { symbol: "BSE.NS", label: "BSE" },
    { symbol: "RELIANCE.NS", label: "RELIANCE" },
    { symbol: "TCS.NS", label: "TCS" },
    { symbol: "ICICIBANK.NS", label: "ICICIBANK" },
    { symbol: "MCX.NS", label: "MCX" }
  ];

  const RADAR_SYMBOLS = [
    "TRENT.NS", "HAL.NS", "BEL.NS", "MAZDOCK.NS", "COCHINSHIP.NS",
    "SOLARINDS.NS", "DIXON.NS", "KAYNES.NS", "BSE.NS", "MCX.NS",
    "CDSL.NS", "PERSISTENT.NS", "COFORGE.NS", "KPITTECH.NS", "POWERINDIA.NS",
    "CGPOWER.NS", "ABB.NS", "SIEMENS.NS", "INDHOTEL.NS", "POLYCAB.NS",
    "TVSMOTOR.NS", "RELIANCE.NS", "ICICIBANK.NS", "HDFCBANK.NS", "TCS.NS"
  ];

  const STORAGE_DRAWINGS_KEY = "bullopedia_tv_drawings_v1";
  const STORAGE_VIEW_KEY = "bullopedia_tv_view_v1";
  const STORAGE_WATCHLISTS_KEY = "bullopedia_personal_watchlists_v1";
  const YAHOO_RELAY_TIMEOUT_MS = 20000;
  // Free near-live feed: poll Yahoo Finance intraday bars for the selected
  // stock every 15 seconds during NSE hours. This is not a tick-by-tick feed
  // and Yahoo may still delay NSE quotes, so the UI shows the market time
  // Yahoo reports rather than claiming the price is real-time.
  const NEAR_LIVE_POLL_INTERVAL_MS = 15 * 1000; // selected stock: har 15s asli update check
  const NEAR_LIVE_ERROR_RETRY_MS = 45 * 1000;
  const NEAR_LIVE_TIMEOUT_MS = 12 * 1000;

  const state = {
    symbol: "TRENT.NS",
    stockMeta: { symbol: "TRENT.NS", name: "Trent Ltd", sector: "Retail" },
    fullDailyBars: [],
    dailyBars: [],
    niftyDailyBars: null,
    nifty10yBars: null,
    smallcapBars: null,
    midcapBars: null,
    studyIndex: -1,
    nseUniverse: null,
    analysis: null,
    radarResults: [],
    radarScanning: false,
    radarAbort: false,
    radarTargetTotal: 0,
    radarScannedCount: 0,
    radarScanStatus: "none",
    radarScanUniverse: "ALL_NSE",
    radarSavedSymbols: new Set(),
    radarSaveMeta: null,
    radarSaveError: "",
    timeframe: "D",
    visibleDays: 100,
    drawMode: "none",
    draftTrendStart: null,
    mainChart: null,
    rsChart: null,
    searchDebounce: null,
    activeDropdownIdx: -1,
    dropdownItems: [],
    studyBox: null,
    patterns: null,
    redrawOverlay: null,
    chartLiveRefs: null,
    priceAnimRaf: 0,
    lastLiveCardRefresh: 0,
    lastUserScrollAt: 0,
    stage2Filter: "all",
    staticMode: null,
    chartMemCache: new Map(),
    shardMap: null,
    shardCache: new Map(),
    lastDataRefresh: null,
    lastRefreshAttempt: null,
    lastRefreshError: "",
    dataSource: "",
    refreshing: false,
    liveQuote: null,
    nseLive: null,
    tvFreshQuotes: null,
    tvFreshAt: 0,
    heatmapSourceText: "",
    liveError: "",
    livePollTimer: null,
    livePollInFlight: false,
    liveGapFillKey: "",
    watchlists: [{ id: "main", name: "Main Watchlist", symbols: [] }],
    activeWatchlistId: "main",
    watchlistFilter: "ALL",
    watchlistSort: "order",
    watchlistSearch: "",
    watchlistQuotes: new Map(),
    watchlistLoading: false,
    watchlistLoadRequestId: 0,
    watchlistStorageError: "",
    watchlistQuoteErrors: new Map(),
    watchlistSavedVisibility: null
  };

  const searchInput = document.getElementById("stockSearchInput");
  const analyzeBtn = document.getElementById("analyzeBtn");
  const searchDropdown = document.getElementById("searchDropdown");
  const quickChips = document.getElementById("quickChips");
  const alertBanner = document.getElementById("alertBanner");
  const chartLoading = document.getElementById("chartLoading");
  const serverStatus = document.getElementById("serverStatus");
  const refreshDataBtn = document.getElementById("refreshDataBtn");
  const heroStrip = document.getElementById("heroStrip");
  const scanRadarBtn = document.getElementById("scanRadarBtn");
  const stopRadarBtn = document.getElementById("stopRadarBtn");
  const radarUniverseSelect = document.getElementById("radarUniverseSelect");
  const radarPatternFilter = document.getElementById("radarPatternFilter");
  const radarSignalFilter = document.getElementById("radarSignalFilter");
  const radarSection = document.getElementById("radarSection");
  const radarQualifiedOnly = document.getElementById("radarQualifiedOnly");
  const radarProgressWrap = document.getElementById("radarProgressWrap");
  const radarProgressBar = document.getElementById("radarProgressBar");
  const closeRadarBtn = document.getElementById("closeRadarBtn");
  const radarSaveStatusEl = document.getElementById("scanSaveStatus");
  const viewSavedScanBtn = document.getElementById("viewSavedScanBtn");
  const studyDateInput = document.getElementById("studyDateInput");
  const studySlider = document.getElementById("studySlider");
  const studyModeBadge = document.getElementById("studyModeBadge");
  const studyOutcomeStrip = document.getElementById("studyOutcomeStrip");
  const studyLiveBtn = document.getElementById("studyLiveBtn");
  const chartHud = document.getElementById("chartHud");
  const chartHudToggle = document.getElementById("chartHudToggle");
  let chartHudHidden = false;
  try { chartHudHidden = localStorage.getItem("bullopediaChartHudHidden") === "1"; } catch {}
  function syncChartHudToggle(available) {
    if (!chartHudToggle) return;
    chartHudToggle.classList.toggle("hidden", !available);
    chartHudToggle.classList.toggle("is-hidden", chartHudHidden);
    chartHudToggle.setAttribute("aria-pressed", String(chartHudHidden));
    chartHudToggle.setAttribute("aria-label", chartHudHidden ? "HUD dikhao" : "HUD hide karo");
    chartHudToggle.title = chartHudHidden ? "HUD dikhao" : "HUD hide karo";
  }
  chartHudToggle?.addEventListener("click", () => {
    chartHudHidden = !chartHudHidden;
    try { localStorage.setItem("bullopediaChartHudHidden", chartHudHidden ? "1" : "0"); } catch {}
    chartHud?.classList.toggle("hud-user-hidden", chartHudHidden);
    syncChartHudToggle(true);
    saveCurrentViewPrefs();
  });
  const capitalInput = document.getElementById("capitalInput");
  const riskInput = document.getElementById("riskInput");
  const personalWatchlistTab = document.getElementById("personalWatchlistTab");
  const personalWatchlistPanel = document.getElementById("personalWatchlistPanel");
  const watchlistRows = document.getElementById("watchlistRows");
  const watchlistEmptyState = document.getElementById("watchlistEmptyState");
  const watchlistStatus = document.getElementById("watchlistStatus");
  const watchlistSelect = document.getElementById("watchlistSelect");
  const watchlistSearchInput = document.getElementById("watchlistSearchInput");
  const watchlistSort = document.getElementById("watchlistSort");
  const addToWatchlistBtn = document.getElementById("addToWatchlistBtn");
  let radarDbPromise = null;

  function openRadarDatabase() {
    if (!window.indexedDB) return Promise.reject(new Error("This browser does not support local scan storage."));
    if (!radarDbPromise) {
      radarDbPromise = new Promise((resolve, reject) => {
        const request = window.indexedDB.open("bullopedia-local-scans", 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains("results")) db.createObjectStore("results", { keyPath: "symbol" });
          if (!db.objectStoreNames.contains("metadata")) db.createObjectStore("metadata", { keyPath: "key" });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("Could not open local scan storage."));
      }).catch((error) => {
        radarDbPromise = null;
        throw error;
      });
    }
    return radarDbPromise;
  }

  function updateRadarSaveStatus() {
    const meta = state.radarSaveMeta;
    if (radarSaveStatusEl) {
      radarSaveStatusEl.classList.toggle("scan-save-error", Boolean(state.radarSaveError));
      radarSaveStatusEl.textContent = state.radarSaveError
        ? `Auto-save unavailable: ${state.radarSaveError}`
        : meta
          ? `${meta.status === "complete" ? "Saved scan" : meta.status === "running" ? "Interrupted scan" : "Partial scan"} · ${meta.scannedCount}/${meta.targetTotal} · this device only`
          : "Scans auto-save on this device";
    }
    if (viewSavedScanBtn) viewSavedScanBtn.classList.toggle("hidden", !meta);
  }

  function compactRadarResult(result) {
    return {
      ...result,
      _bars: Array.isArray(result._bars)
        ? result._bars.map((bar) => [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume])
        : []
    };
  }

  function restoreRadarResult(result) {
    return {
      ...result,
      _bars: Array.isArray(result._bars)
        ? result._bars.map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }))
        : []
    };
  }

  // v196 Haresh rule pakka: scan ek baar, dusri baar bilkul nahi.
  // Complete scan ka din localStorage me turant likho — tab band ho jaye
  // ya IndexedDB save adhoora rahe, dusri baar scan phir bhi nahi hoga.
  const istDayStr = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);
  const scanDoneToday = () => { try { return localStorage.getItem("bp-scan-done-day") === istDayStr(); } catch { return false; } };
  const markScanDone = (when = new Date()) => { try { localStorage.setItem("bp-scan-done-day", istDayStr(when)); } catch {} };

  async function persistRadarCheckpoint(status, { clear = false, results = null } = {}) {
    try {
      const db = await openRadarDatabase();
      const sourceResults = results || state.radarResults;
      const pendingResults = clear
        ? sourceResults
        : sourceResults.filter((result) => !state.radarSavedSymbols.has(result.symbol));
      const meta = {
        key: status === "complete" ? "latest" : "checkpoint",
        status,
        targetTotal: state.radarTargetTotal,
        scannedCount: state.radarScannedCount,
        universe: state.radarScanUniverse || radarUniverseSelect?.value || "ALL_NSE",
        qualifiedOnly: Boolean(radarQualifiedOnly?.checked),
        signalFilter: radarSignalFilter?.value || "ALL",
        patternFilter: radarPatternFilter?.value || "ALL",
        savedAt: new Date().toISOString(),
        dataVersion: 153,
        nseSnapshotAt: state.nseLive?.updatedAt || ""
      };

      await new Promise((resolve, reject) => {
        const transaction = db.transaction(["results", "metadata"], "readwrite");
        const resultStore = transaction.objectStore("results");
        if (clear) resultStore.clear();
        pendingResults.forEach((result) => {
          resultStore.put({ symbol: result.symbol, result: compactRadarResult(result) });
        });
        transaction.objectStore("metadata").put(meta);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error || new Error("Could not save scan results."));
        transaction.onabort = () => reject(transaction.error || new Error("Scan save was interrupted."));
      });

      if (clear) state.radarSavedSymbols = new Set();
      pendingResults.forEach((result) => state.radarSavedSymbols.add(result.symbol));
      // v196: running/paused checkpoint purane complete saved scan ko
      // kabhi na mitaye — warna dusri baar phir poora scan chalega.
      if (status === "complete" || state.radarSaveMeta?.status !== "complete") state.radarSaveMeta = meta;
      if (status === "complete") markScanDone();
      state.radarSaveError = "";
    } catch (error) {
      state.radarSaveError = error.message || "Browser storage is unavailable.";
      console.error("Could not auto-save NSE scan:", error);
    }
    updateRadarSaveStatus();
  }

  async function restoreSavedRadar(onMeta) {
    try {
      const db = await openRadarDatabase();
      // v195: pehle sirf meta — saved complete scan hai toh opening turant
      // 100% ho, 2600 results ka bhari load peeche chale, gate par nahi.
      const meta = await new Promise((resolve, reject) => {
        const transaction = db.transaction(["metadata"], "readonly");
        const metaRequest = transaction.objectStore("metadata").get("latest");
        transaction.oncomplete = () => resolve(metaRequest.result);
        transaction.onerror = () => reject(transaction.error || new Error("Could not restore saved scan."));
        transaction.onabort = () => reject(transaction.error || new Error("Saved scan restore was interrupted."));
      });
      if (meta) { state.radarSaveMeta = meta; if (meta.status === "complete" && meta.savedAt) markScanDone(new Date(meta.savedAt)); try { onMeta?.(meta); } catch {} }
      const records = await new Promise((resolve, reject) => {
        const transaction = db.transaction(["results"], "readonly");
        const resultsRequest = transaction.objectStore("results").getAll();
        transaction.oncomplete = () => resolve(resultsRequest.result || []);
        transaction.onerror = () => reject(transaction.error || new Error("Could not restore saved scan."));
        transaction.onabort = () => reject(transaction.error || new Error("Saved scan restore was interrupted."));
      });
      if (!meta || state.radarScanning) return;

      state.radarResults = records.map((record) => restoreRadarResult(record.result));
      state.radarSavedSymbols = new Set(state.radarResults.map((result) => result.symbol));
      state.radarSaveMeta = meta;
      state.radarTargetTotal = Number(meta.targetTotal) || 0;
      state.radarScannedCount = Number(meta.scannedCount) || 0;
      state.radarScanStatus = meta.status === "complete" ? "complete" : "paused";
      state.radarScanUniverse = meta.universe || "ALL_NSE";
      if (radarUniverseSelect && meta.universe) radarUniverseSelect.value = meta.universe;
      if (radarQualifiedOnly) radarQualifiedOnly.checked = meta.qualifiedOnly !== false;
      if (radarSignalFilter && meta.signalFilter) radarSignalFilter.value = meta.signalFilter;
      if (radarPatternFilter && meta.patternFilter) radarPatternFilter.value = meta.patternFilter;
      updateRadarSaveStatus();
      // v195: band radar table ka bhari render opening par nahi; tap par banege.
      if (!radarSection?.classList.contains("hidden")) renderRadarTable();
      syncBullopediaIntelligence();
      renderQuickChips();
      if (state.radarScanStatus === "complete") {
        const go = () => computeStage2FromRadar().catch(() => {});
        if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 6000 }); else setTimeout(go, 2500);
      }
      return meta;
    } catch (error) {
      state.radarSaveError = error.message || "Saved scan could not be restored.";
      updateRadarSaveStatus();
      console.error("Could not restore saved NSE scan:", error);
    }
  }

  function fmtInr(num) {
    if (num == null || !isFinite(num)) return "--";
    return "₹" + Number(num).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function formatIstTime(date) {
    if (!date) return "Not synced yet";
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).format(date) + " IST";
  }

  function formatIstDateTime(date) {
    if (!date) return "Not synced yet";
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true
    }).format(date) + " IST";
  }

  function getNseWeekdaysSince(dateValue) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue || "")) return null;
    const todayParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(new Date());
    const todayValues = Object.fromEntries(todayParts.map((part) => [part.type, part.value]));
    const today = new Date(`${todayValues.year}-${todayValues.month}-${todayValues.day}T00:00:00Z`);
    const latest = new Date(`${dateValue}T00:00:00Z`);
    if (!Number.isFinite(latest.getTime()) || latest > today) return 0;

    let weekdays = 0;
    for (let day = latest.getTime() + 86400000; day <= today.getTime(); day += 86400000) {
      const weekday = new Date(day).getUTCDay();
      if (weekday !== 0 && weekday !== 6 && !NSE_HOLIDAYS[new Date(day).toISOString().slice(0, 10)]) weekdays++;
    }
    return weekdays;
  }

  // v166 NSE trading holidays (equity) 2026-2027 — official circular list.
  // Holiday par workflow snapshot pichhle session ki candle nayi date se
  // bhej deta tha (25 Dec Christmas case: 83% stocks me fake candle).
  // Isliye session date hamesha aakhri trading day par map hoti hai, aur
  // upar advance banner me aane wali chhutti pehle se dikhti hai.
  const NSE_HOLIDAYS = {
    "2026-01-15": "Municipal Corporation Election, Maharashtra",
    "2026-01-26": "Republic Day",
    "2026-03-03": "Holi",
    "2026-03-26": "Shri Ram Navami",
    "2026-03-31": "Shri Mahavir Jayanti",
    "2026-04-03": "Good Friday",
    "2026-04-14": "Dr. Baba Saheb Ambedkar Jayanti",
    "2026-05-01": "Maharashtra Day",
    "2026-05-28": "Bakri Id",
    "2026-06-26": "Muharram",
    "2026-09-14": "Ganesh Chaturthi",
    "2026-10-02": "Mahatma Gandhi Jayanti",
    "2026-10-20": "Dussehra",
    "2026-11-10": "Diwali-Balipratipada",
    "2026-11-24": "Prakash Gurpurb Sri Guru Nanak Dev",
    "2026-12-25": "Christmas",
    "2027-01-26": "Republic Day",
    "2027-03-10": "Id-Ul-Fitr (Ramadan Eid)",
    "2027-03-22": "Holi",
    "2027-03-26": "Good Friday",
    "2027-04-14": "Dr. Baba Saheb Ambedkar Jayanti",
    "2027-04-15": "Shri Ram Navami",
    "2027-04-19": "Shri Mahavir Jayanti",
    "2027-05-17": "Bakri Id",
    "2027-06-16": "Muharram",
    "2027-10-29": "Diwali Laxmi Pujan (Muhurat trading)"
  };
  function istTodayStr(date = new Date()) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(date).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}`;
  }
  function shiftDateStr(dateStr, days) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }
  function isTradingDay(dateStr) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || "")) return false;
    const dow = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
    return dow !== 0 && dow !== 6 && !NSE_HOLIDAYS[dateStr];
  }
  // Snapshot ki date holiday/weekend ho toh woh candle aakhri trading
  // session ki hai — usi date par rakho, nayi fake candle kabhi mat banao.
  function tradingSessionDateFor(dateStr) {
    let d = dateStr;
    for (let i = 0; i < 10 && d && !isTradingDay(d); i++) d = shiftDateStr(d, -1);
    return d || dateStr;
  }
  function nextTradingDay(dateStr) {
    let d = shiftDateStr(dateStr, 1);
    for (let i = 0; i < 10 && !isTradingDay(d); i++) d = shiftDateStr(d, 1);
    return d;
  }
  function fmtDateStr(dateStr) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    return Number.isFinite(d.getTime())
      ? new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(d)
      : dateStr;
  }
  // Upar advance holiday banner: aaj chhutti hai ya 7 din ke andar
  // festival/holiday aa raha hai toh pehle se likha aayega.
  function renderHolidayBanner() {
    const el = document.getElementById("holidayBanner");
    if (!el) return;
    const today = istTodayStr();
    let text = "";
    if (NSE_HOLIDAYS[today]) {
      text = `🎉 Aaj market band hai — ${NSE_HOLIDAYS[today]} · Agla session ${fmtDateStr(nextTradingDay(today))}`;
    } else {
      for (let i = 1; i <= 7; i++) {
        const d = shiftDateStr(today, i);
        if (NSE_HOLIDAYS[d]) {
          const when = i === 1 ? "Kal" : `${i} din baad`;
          text = `📅 Advance: ${when} (${fmtDateStr(d)}) market band rahega — ${NSE_HOLIDAYS[d]}`;
          break;
        }
      }
    }
    el.hidden = !text;
    if (text && el.textContent !== text) el.textContent = text;
  }

  function getIstClock(date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const minutes = Number(values.hour) * 60 + Number(values.minute);
    const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri"].includes(values.weekday);
    const holiday = NSE_HOLIDAYS[istTodayStr(date)] || "";
    return {
      weekday,
      minutes,
      holiday,
      tradingDay: weekday && !holiday,
      // 09:15-15:30 IST, sirf trading day par — holiday par market band.
      // A few minutes of slack after the close lets the final candle
      // settle before polling stops for the day.
      regularHours: weekday && !holiday && minutes >= 555 && minutes <= 940
    };
  }

  function formatIstClockTime(date) {
    if (!date) return "--";
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    }).format(date) + " IST";
  }

  function updateIndexStrip() {
    const valueEl = document.getElementById("indexStripValue");
    const changeEl = document.getElementById("indexStripChange");
    const regimeEl = document.getElementById("indexStripRegime");
    const bars = state.nifty10yBars || state.niftyDailyBars;
    const nseNifty = state.nseLive?.indices?.["NIFTY 50"];
    if (valueEl && nseNifty?.last > 0 && nseLiveIsFresh()) {
      valueEl.textContent = nseNifty.last.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      if (changeEl && nseNifty.change != null) {
        const arrow = nseNifty.change >= 0 ? "▲" : "▼";
        changeEl.textContent = `${arrow} ${nseNifty.change >= 0 ? "+" : ""}${nseNifty.change.toFixed(2)} (${nseNifty.changePct >= 0 ? "+" : ""}${(nseNifty.changePct || 0).toFixed(2)}%)`;
        changeEl.className = `index-strip-change ${nseNifty.change >= 0 ? "up" : "down"}`;
      }
    } else if (valueEl && bars?.length >= 2) {
      const last = bars[bars.length - 1];
      const prev = bars[bars.length - 2];
      // v190: purani cached Nifty file (16 Dec par atki) par aaj ki candle
      // jud jaye toh change 16 Dec se gin liya jata tha (-195 galat).
      // Change sirf pichhle trading session se gino; gap ho toh NSE
      // snapshot ke aakhri close se, woh bhi na mile toh change mat dikhao.
      const prevSession = tradingSessionDateFor(shiftDateStr(last.time, -1));
      let prevClose = prev.time === prevSession ? prev.close : null;
      if (!(prevClose > 0) && nseNifty?.last > 0 && nseLiveSessionDate() === prevSession) {
        prevClose = nseNifty.last;
      }
      const diff = prevClose > 0 ? last.close - prevClose : null;
      const pct = prevClose > 0 ? (diff / prevClose) * 100 : 0;
      valueEl.textContent = last.close.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      if (changeEl) {
        if (diff == null) {
          changeEl.textContent = "--";
          changeEl.className = "index-strip-change";
        } else {
          const arrow = diff >= 0 ? "▲" : "▼";
          changeEl.textContent = `${arrow} ${diff >= 0 ? "+" : ""}${diff.toFixed(2)} (${diff >= 0 ? "+" : ""}${pct.toFixed(2)}%)`;
          changeEl.className = `index-strip-change ${diff >= 0 ? "up" : "down"}`;
        }
      }
    }
    const pill = document.getElementById("marketRegimePill");
    if (regimeEl && pill?.textContent?.trim()) regimeEl.textContent = pill.textContent.trim();
    try {
      if (valueEl?.textContent && valueEl.textContent !== "--") {
        localStorage.setItem("bullopediaNiftyStrip", JSON.stringify({
          v: valueEl.textContent, c: changeEl?.textContent || "", r: regimeEl?.textContent || ""
        }));
      }
    } catch {}
  }

  function renderFeedDiagnostics() {
    updateIndexStrip();
    const sessionEl = document.getElementById("marketSessionStatus");
    const sourceEl = document.getElementById("dataSourceStatus");
    const latestBarEl = document.getElementById("latestBarDate");
    const updatedEl = document.getElementById("lastUpdatedAt");
    const diagnosticEl = document.getElementById("feedDiagnosticText");
    const staticMode = state.staticMode;

    const clock = getIstClock();
    renderHolidayBanner();
    if (sessionEl) {
      sessionEl.textContent = clock.regularHours
        ? "● Near-live · regular hours"
        : clock.holiday
          ? `Market band · ${clock.holiday} holiday`
          : "Market closed · last session";
    }

    if (sourceEl) {
      sourceEl.textContent = state.liveQuote
        ? state.liveQuote.source
        : state.dataSource || (staticMode === null
          ? "Connecting…"
          : staticMode
            ? "GitHub Pages snapshot"
            : "Yahoo Finance via local API");
    }

    const latestBar = state.fullDailyBars[state.fullDailyBars.length - 1];
    const weekdaysSinceLatestBar = getNseWeekdaysSince(latestBar?.time);
    const potentiallyStale = weekdaysSinceLatestBar != null && weekdaysSinceLatestBar > 2;
    if (latestBarEl) {
      latestBarEl.textContent = latestBar?.time || "Waiting for data";
      latestBarEl.classList.toggle("stale", potentiallyStale);
    }
    if (updatedEl) {
      updatedEl.textContent = state.liveQuote
        ? formatIstDateTime(state.liveQuote.fetchedAt)
        : formatIstDateTime(state.lastDataRefresh);
    }
    if (refreshDataBtn) {
      refreshDataBtn.disabled = state.refreshing;
      refreshDataBtn.textContent = state.refreshing ? "Refreshing…" : "↻ Refresh data";
    }
    if (diagnosticEl) {
      const live = state.liveQuote;
      // v169: saved/last data sahi dikh raha hai toh laal error banner
      // nahi — raat ko fresh fetch fail hona normal hai, data hai toh shaant.
      const hasSavedData = Boolean(state.analysis && state.fullDailyBars.length >= 2);
      diagnosticEl.classList.toggle("error", Boolean(state.lastRefreshError && !live && !hasSavedData));
      diagnosticEl.classList.toggle("warning", !live && !state.lastRefreshError && potentiallyStale);
      const nseSuffix = state.nseLive?.updatedAt ? ` · ${nseLiveStatusText()}` : "";
      diagnosticEl.textContent = live
        ? `${clock.regularHours ? "Near-live" : "Last session"} · ${formatIstDateTime(live.fetchedAt)}${clock.regularHours ? " · auto 60s" : ""}${nseSuffix}`
        : state.liveError && hasSavedData
          ? `Saved data dikh raha hai · ${clock.regularHours ? "fresh data ka intezaar hai" : "market band hai, last session ka data hai"}${nseSuffix}`
          : state.liveError
            ? `Near-live feed unavailable (${state.liveError}) · showing daily snapshot data and retrying automatically.`
          : state.lastRefreshError && hasSavedData
            ? `Saved data dikh raha hai · ${clock.regularHours ? "fresh data ka intezaar hai" : "market band hai, last session ka data hai"}${nseSuffix}`
            : state.lastRefreshError
              ? `Refresh issue: ${state.lastRefreshError} · displaying the last loaded data where available.`
            : potentiallyStale
              ? `Latest candle is ${weekdaysSinceLatestBar} weekdays old. The provider may be stale; exchange holidays are not included in this estimate.`
              : state.lastDataRefresh
                ? `Daily history loaded · fetching the near-live price for the selected stock…${nseSuffix}`
                : "Connecting to the market data source…";
    }
  }

  function showAlert(msg) {
    if (!alertBanner) return;
    if (!msg) {
      alertBanner.classList.add("hidden");
      alertBanner.textContent = "";
      return;
    }
    alertBanner.textContent = msg;
    alertBanner.classList.remove("hidden");
  }

  function setLoading(isLoading) {
    if (chartLoading) chartLoading.classList.toggle("hidden", !isLoading);
  }

  // v148 Instant-open snapshot: app khulte hi saved Stage2/Gate/Breadth/
  // Heatmap/selected chart turant dikhe, fresh refresh peeche chale.
  // Pehle sirf Stage2+Nifty strip save hota tha; Gate/Breadth/Heatmap/
  // selected stock har open par dobara banta tha — isliye time lagta tha.
  const INSTANT_KEY = "bullopediaInstantV1";
  let instantSnap = null;
  try { instantSnap = JSON.parse(localStorage.getItem(INSTANT_KEY) || "null"); } catch {}
  if (instantSnap && instantSnap.v !== 1) instantSnap = null;
  let instantTimer = null;
  let instantLastWriteAt = 0;
  function saveInstant(patch = {}, force = false) {
    // v151: bada snapshot (Stage2+chart+heatmap) baar-baar stringify karke
    // phone atak raha tha. Write zyada se zyada har 4s, pagehide par force.
    if (!force && Date.now() - instantLastWriteAt < 4000) {
      instantSnap = { ...(instantSnap || {}), ...patch, v: 1 };
      clearTimeout(instantTimer);
      instantTimer = setTimeout(() => saveInstant({}, true), 4100);
      return false;
    }
    instantLastWriteAt = Date.now();
    instantSnap = { ...(instantSnap || {}), ...patch, v: 1, savedAt: patch.savedAt || Date.now() };
    const attempts = [
      instantSnap,
      { ...instantSnap, stage2: (instantSnap.stage2 || []).slice(0, 200) },
      { ...instantSnap, stage2: (instantSnap.stage2 || []).slice(0, 100), heatmapHtml: "", gateHtml: "" },
      { v: 1, savedAt: instantSnap.savedAt, symbol: instantSnap.symbol, stage2Filter: instantSnap.stage2Filter, scrollY: instantSnap.scrollY }
    ];
    for (const a of attempts) {
      try { localStorage.setItem(INSTANT_KEY, JSON.stringify(a)); instantSnap = a; return true; } catch {}
    }
    return false;
  }
  function scheduleInstantSave(patch = {}) {
    instantSnap = { ...(instantSnap || {}), ...patch, v: 1 };
    clearTimeout(instantTimer);
    instantTimer = setTimeout(() => saveInstant({}), 900);
  }
  function captureInstantDom(light = false) {
    const gate = document.getElementById("marketGate");
    const breadth = document.getElementById("marketBreadth");
    const heat = document.getElementById("heatmapGrid");
    const patch = { symbol: state.symbol, stage2Filter: state.stage2Filter || "all", scrollY: Math.round(window.scrollY || 0) };
    if (!light && gate && !gate.hidden && gate.innerHTML.trim()) { patch.gateHtml = gate.innerHTML; patch.gateClass = gate.className; }
    if (breadth && !breadth.hidden) {
      const t = (id) => document.getElementById(id)?.textContent || "";
      const w = (id) => document.getElementById(id)?.style.width || "";
      if (t("breadthAdv") && t("breadthAdv") !== "--") patch.breadth = {
        adv: t("breadthAdv"), dec: t("breadthDec"), unch: t("breadthUnch"), ad: t("breadthAD"),
        source: t("breadthSource"), advW: w("breadthAdvBar"), unchW: w("breadthUnchBar"), decW: w("breadthDecBar")
      };
    }
    if (!light && heat && heat.innerHTML.trim()) { patch.heatmapHtml = heat.innerHTML; patch.heatmapSource = document.getElementById("heatmapSource")?.textContent || ""; }
    return patch;
  }
  function saveInstantNow() { saveInstant(captureInstantDom(), true); }
  const compactBars = (bars, n) => (bars || []).slice(-n).map((b) => [b.time, b.open, b.high, b.low, b.close, b.volume || 0]);
  const expandBars = (rows) => (rows || []).map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, adjClose: close, volume }));
  function saveLastChart() {
    if (!state.fullDailyBars?.length || !state.symbol) return;
    saveInstant({
      ...captureInstantDom(),
      chart: {
        symbol: state.symbol, meta: state.stockMeta, savedAt: Date.now(),
        bars: compactBars(state.fullDailyBars, 420),
        nifty: compactBars(state.nifty10yBars || state.niftyDailyBars, 520)
      }
    });
  }
  // Persistent storage maango taaki phone browser data jaldi saaf na kare.
  try { navigator.storage?.persist?.().catch(() => {}); } catch {}

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatMarkdownInline(str) {
    return escapeHtml(str).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  }

  // v151: drawings memory cache — chart pan ke har frame par localStorage
  // parse hota tha, wahi chart lag ki ek badi wajah thi.
  let drawingsCache = null;
  function loadSavedDrawings() {
    if (drawingsCache) return drawingsCache;
    try {
      const raw = localStorage.getItem(STORAGE_DRAWINGS_KEY);
      drawingsCache = raw ? JSON.parse(raw) : {};
    } catch {
      drawingsCache = {};
    }
    return drawingsCache;
  }

  function saveDrawingsMap(mapObj) {
    drawingsCache = mapObj;
    try {
      localStorage.setItem(STORAGE_DRAWINGS_KEY, JSON.stringify(mapObj));
    } catch {}
  }

  function getStockDrawings(sym) {
    const map = loadSavedDrawings();
    const key = (sym || state.symbol || "DEFAULT").toUpperCase();
    return Array.isArray(map[key]) ? map[key] : [];
  }

  function setStockDrawings(sym, list) {
    const map = loadSavedDrawings();
    const key = (sym || state.symbol || "DEFAULT").toUpperCase();
    map[key] = Array.isArray(list) ? list : [];
    saveDrawingsMap(map);
  }

  // v156: Minervini/Clean TV/Bullopedia button ka ON state rang + aria dono saaf.
  function syncTechButtonStates() {
    const minBtn = document.getElementById("minerviniTechBtn");
    if (minBtn) { minBtn.classList.toggle("min-tech-on", Boolean(state.minerviniTech)); minBtn.setAttribute("aria-pressed", String(Boolean(state.minerviniTech))); }
    const cleanOn = document.body.classList.contains("clean-tv");
    const cleanBtn = document.getElementById("cleanTvBtn");
    if (cleanBtn) { cleanBtn.classList.toggle("clean-tv-on", cleanOn); cleanBtn.setAttribute("aria-pressed", String(cleanOn)); }
    const bpBtn = document.getElementById("bullopediaTechBtn");
    if (bpBtn) { bpBtn.classList.toggle("bp-tech-on", state.bullopediaTech !== false); bpBtn.setAttribute("aria-pressed", String(state.bullopediaTech !== false)); }
  }
  const TECH_TOGGLE_IDS = ["togEma10", "togEma20", "togSma50", "togSma150", "togSma200", "togVolAvg", "togVcpLines", "togBaseBox", "togConsolidation", "togPatterns", "togStageMarkers", "togMotherCandle", "togMotherTight", "togEpMarker", "togStageStrip"];
  function saveCurrentViewPrefs() {
    try {
      const toggles = {};
      TECH_TOGGLE_IDS.forEach((id) => {
        const el = document.getElementById(id);
        if (el) toggles[id] = Boolean(el.checked);
      });
      localStorage.setItem(
        STORAGE_VIEW_KEY,
        JSON.stringify({
          timeframe: state.timeframe,
          visibleDays: state.visibleDays,
          toggles,
          bullopediaTech: state.bullopediaTech !== false,
          minerviniTech: Boolean(state.minerviniTech),
          // v156: Minervini ON se pehle wale toggle save — app dobara khulne
          // ke baad OFF karne par bhi wahi purani setting wapas aaye.
          preMinTechToggles: state._preMinTechToggles || null,
          drawColor: document.getElementById("drawColorInput")?.value || "#f97316",
          drawWidth: document.getElementById("drawWidthSelect")?.value || "2",
          toolsOpen: document.body.classList.contains("chart-tools-open"),
          chartHudHidden,
          cleanTv: document.body.classList.contains("clean-tv"),
          v133Restore: true
        })
      );
    } catch {}
  }

  function loadCurrentViewPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_VIEW_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function toMonthlyBars(dailyBars) {
    if (!Array.isArray(dailyBars) || !dailyBars.length) return [];
    const map = new Map();
    for (const b of dailyBars) {
      if (!b?.time) continue;
      const monthKey = String(b.time).slice(0, 7) + "-01";
      const existing = map.get(monthKey);
      if (!existing) {
        map.set(monthKey, {
          time: monthKey,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume || 0
        });
      } else {
        existing.high = Math.max(existing.high, b.high);
        existing.low = Math.min(existing.low, b.low);
        existing.close = b.close;
        existing.volume += b.volume || 0;
      }
    }
    return Array.from(map.values());
  }

  function toYearlyBars(dailyBars) {
    if (!Array.isArray(dailyBars) || !dailyBars.length) return [];
    const map = new Map();
    for (const b of dailyBars) {
      if (!b?.time) continue;
      const yearKey = String(b.time).slice(0, 4) + "-01-01";
      const existing = map.get(yearKey);
      if (!existing) {
        map.set(yearKey, { time: yearKey, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume || 0 });
      } else {
        existing.high = Math.max(existing.high, b.high);
        existing.low = Math.min(existing.low, b.low);
        existing.close = b.close;
        existing.volume += b.volume || 0;
      }
    }
    return Array.from(map.values());
  }

  const yearlyBarsCache = new Map();
  const yearlyFetchInFlight = new Set();
  const yearlyFetchFailed = new Set();
  const yearlyFetchDone = new Set();

  function mergeYearlyWithLocal(yearlyBars, dailyBars) {
    const local = toYearlyBars(dailyBars);
    if (!local.length) return yearlyBars;
    const map = new Map(yearlyBars.map((b) => [b.time, { ...b }]));
    for (const lb of local) {
      const existing = map.get(lb.time);
      if (!existing) {
        map.set(lb.time, lb);
      } else if (lb.time === local[local.length - 1].time) {
        // Current year: local daily data is fresher (near-live merged).
        existing.high = Math.max(existing.high, lb.high);
        existing.low = Math.min(existing.low, lb.low);
        existing.close = lb.close;
        existing.volume = Math.max(existing.volume || 0, lb.volume || 0);
      }
    }
    return Array.from(map.values()).sort((x, y) => (x.time < y.time ? -1 : 1));
  }

  async function fetchYearlyHistory(symbol) {
    const clean = String(symbol || "").replace(/\.NS$/i, "").replace(/\.BO$/i, "");
    if (!clean || yearlyFetchInFlight.has(clean) || yearlyFetchFailed.has(clean) || yearlyFetchDone.has(clean)) return;
    yearlyFetchInFlight.add(clean);
    try {
      const cacheKey = `bullopediaYearly_${clean}`;
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
        if (cached?.bars?.length && cached.date === new Date().toISOString().slice(0, 10)) {
          yearlyBarsCache.set(clean, cached.bars);
          yearlyFetchDone.add(clean);
          return;
        }
      } catch {}
      const to = new Date().toISOString().slice(0, 10);
      const res = await fetch(`https://api.tejhq.dev/v1/ohlcv/nse/${encodeURIComponent(clean)}?from=1990-01-01&to=${to}`);
      if (!res.ok) throw new Error(`yearly history ${res.status}`);
      const json = await res.json();
      const rows = (json?.data || []).map((r) => ({
        time: r.date, open: Number(r.open), high: Number(r.high),
        low: Number(r.low), close: Number(r.close), volume: Number(r.volume || 0)
      })).filter((r) => r.time && isFinite(r.close));
      const yearly = toYearlyBars(rows);
      yearlyFetchDone.add(clean); // naya IPO ho toh bhi dobara fetch loop nahi
      if (yearly.length) {
        yearlyBarsCache.set(clean, yearly);
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ date: to, bars: yearly }));
        } catch {}
      }
    } catch {
      yearlyFetchFailed.add(clean); // ek baar fail = ruk jao, local yearly fallback
    } finally {
      yearlyFetchInFlight.delete(clean);
      if (state.timeframe === "Y" && state.analysis &&
          String(state.symbol || "").replace(/\.NS$/i, "") === clean) {
        renderCharts(state.analysis);
      }
    }
  }

  function calcEmaLast(values, period) {
    if (!Array.isArray(values) || values.length < period) return null;
    const k = 2 / (period + 1);
    let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
    for (let i = period; i < values.length; i++) {
      prev = values[i] * k + prev * (1 - k);
    }
    return prev;
  }

  function calcEmaSeries(values, period) {
    if (!Array.isArray(values) || values.length < period) return [];
    const k = 2 / (period + 1);
    const out = new Array(values.length).fill(null);
    let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
    out[period - 1] = prev;
    for (let i = period; i < values.length; i++) {
      prev = values[i] * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  }

  function calcSmaLast(values, period) {
    if (!Array.isArray(values) || values.length < period) return null;
    const sub = values.slice(-period);
    return sub.reduce((a, b) => a + b, 0) / period;
  }

  function calcReturnPct(bars, lookback) {
    if (!Array.isArray(bars) || bars.length <= lookback) return null;
    const cur = bars[bars.length - 1].close;
    const past = bars[bars.length - 1 - lookback].close;
    if (!past || past <= 0) return null;
    return ((cur - past) / past) * 100;
  }

  // v193 ek hi RS hisaab: saare scan stock ki tulna, 1-99 percentile.
  // Shaam wala script bhi yahi rsRaw + percentile use karta hai.
  function applyRsPercentile(results) {
    // v206 ek hisaab: RS percentile sirf 200+ bar wale stock me,
    // shaam wala script (make-stage2.py) bhi yahi universe leta hai.
    const rows = (results || []).filter((r) => r && r.rs && Number.isFinite(r.rs.rsRaw)
      && Array.isArray(r._bars) && r._bars.length >= 200);
    if (rows.length < 100) return;
    const ordered = [...rows].sort((a, b) => a.rs.rsRaw - b.rs.rsRaw);
    ordered.forEach((r, i) => {
      const rank = Math.max(1, Math.min(99, Math.round(((i + 1) / ordered.length) * 99)));
      const wasCounted = r._rsTtCounted ?? ((r.rs.rsScore ?? 0) >= 70);
      const nowCounted = rank >= 70;
      if (typeof r.passedCount === "number" && wasCounted !== nowCounted) {
        r.passedCount = Math.max(0, Math.min(8, r.passedCount + (nowCounted ? 1 : -1)));
      }
      r._rsTtCounted = nowCounted;
      r.rs = { ...r.rs, rsScore: rank, rsPercentile: true };
    });
  }
  function rsRankFor(symbol, fallback) {
    const sym = String(symbol || "").replace(".NS", "");
    const hit = (state.radarResults || []).find((r) => String(r.symbol || "").replace(".NS", "") === sym);
    if (hit?.rs?.rsPercentile) return hit.rs.rsScore;
    const saved = (typeof stage2BaseStocks !== "undefined" ? stage2BaseStocks : []).find((s) => s.s === sym);
    return saved?.rs ?? fallback ?? null;
  }

  function getBenchmarkForStock(metaOrRow) {
    const rawCap = String(
      metaOrRow?.capSegment ||
      metaOrRow?.capCategory ||
      metaOrRow?.sector ||
      ""
    ).toLowerCase();

    const niftyFallback = state.nifty10yBars || state.niftyDailyBars || null;

    if (rawCap.includes("large") || rawCap.includes("nifty 50")) {
      return { key: "LARGE", label: "Nifty 50", bars: niftyFallback };
    }
    if (rawCap.includes("mid")) {
      return {
        key: "MID",
        label: state.midcapBars?.length ? "Nifty Midcap 100" : "Nifty Midcap 100 (Nifty 50 Fallback)",
        bars: state.midcapBars?.length ? state.midcapBars : niftyFallback
      };
    }
    return {
      key: "SMALL",
      label: state.smallcapBars?.length ? "Nifty Smallcap 100" : "Nifty Smallcap 100 (Nifty 50 Fallback)",
      bars: state.smallcapBars?.length ? state.smallcapBars : niftyFallback
    };
  }

  function computeBenchmarkRsSeries(stockBars, benchBars, fallbackRs) {
    if (!Array.isArray(stockBars) || stockBars.length < 20 || !Array.isArray(benchBars) || benchBars.length < 20) {
      return {
        rsLine: fallbackRs?.rsLine || [],
        excess12M: fallbackRs?.excess12M ?? null,
        rsScore: fallbackRs?.rsScore ?? null,
        rsNewHigh: Boolean(fallbackRs?.rsNewHigh)
      };
    }

    const benchMap = new Map();
    for (const b of benchBars) {
      if (b?.time && Number.isFinite(b.close) && b.close > 0) {
        benchMap.set(b.time, Number(b.close));
      }
    }

    let lastBench = benchBars[benchBars.length - 1].close;
    const rawLine = [];
    for (const sb of stockBars) {
      if (benchMap.has(sb.time)) lastBench = benchMap.get(sb.time);
      if (lastBench > 0 && sb.close > 0) {
        rawLine.push({ time: sb.time, ratio: sb.close / lastBench });
      }
    }

    if (!rawLine.length) {
      return {
        rsLine: fallbackRs?.rsLine || [],
        excess12M: fallbackRs?.excess12M ?? null,
        rsScore: fallbackRs?.rsScore ?? null,
        rsNewHigh: Boolean(fallbackRs?.rsNewHigh)
      };
    }

    const baseRatio = rawLine[0].ratio || 1;
    const rsLine = rawLine.map((pt) => ({
      time: pt.time,
      value: Number(((pt.ratio / baseRatio) * 100).toFixed(2))
    }));

    const lookback = Math.min(252, stockBars.length - 1);
    const sNow = stockBars[stockBars.length - 1].close;
    const sPast = stockBars[stockBars.length - 1 - lookback].close;
    const bNow = lastBench;
    const bPast = benchMap.get(stockBars[stockBars.length - 1 - lookback].time) || benchBars[Math.max(0, benchBars.length - 1 - lookback)].close;

    const sRet = sPast > 0 ? ((sNow - sPast) / sPast) * 100 : 0;
    const bRet = bPast > 0 ? ((bNow - bPast) / bPast) * 100 : 0;
    const excess12M = Number((sRet - bRet).toFixed(1));

    const win = rsLine.slice(-252);
    const maxRs = Math.max(...win.map((x) => x.value));
    const curRs = rsLine[rsLine.length - 1].value;
    const rsNewHigh = curRs >= maxRs * 0.995;
    // v193: RS Rank sirf percentile wala; benchmark badalne se number nahi badlega.
    const rsScore = typeof fallbackRs?.rsScore === "number" ? fallbackRs.rsScore : null;

    return { rsLine, excess12M, rsScore, rsNewHigh };
  }

  function detectBullopediaSetupLogic(bars, analysis, patterns) {
    if (!Array.isArray(bars) || bars.length < 25) {
      return {
        setupName: "Scanning Structure",
        bullopediaLogic: "Bullopedia Logic: Need more bars"
      };
    }

    const last = bars[bars.length - 1];
    const prev = bars[bars.length - 2];
    const gapPct = prev && prev.close > 0 ? ((last.open - prev.close) / prev.close) * 100 : 0;
    const ext50 = Number(analysis?.indicators?.current?.ext50Pct ?? 0);
    const volRatio = Number(analysis?.indicators?.current?.volRatio ?? 1);
    const pivot = Number(analysis?.vcp?.pivotPrice || 0);
    const abovePivotPct = pivot > 0 ? ((last.close - pivot) / pivot) * 100 : 0;

    let setupName = "1) Big Base / SEPA";
    if (gapPct >= 8 || bars.slice(-5).some((b, idx, arr) => {
      const pBar = arr[idx - 1];
      return pBar && pBar.close > 0 && ((b.open - pBar.close) / pBar.close) * 100 >= 8;
    })) {
      setupName = "4) EP (Gap-Up / Earnings)";
    } else if (analysis?.isIpoMode) {
      setupName = "6) IPO Base";
    } else if (patterns?.primaryType === "flag" && patterns?.flagPattern) {
      setupName = "3) Flag / Character Change";
    } else {
      const recent20 = bars.slice(-20);
      const minLow20 = Math.min(...recent20.map((b) => b.low));
      const maxHigh20 = Math.max(...recent20.map((b) => b.high));
      const hadUndercut = recent20.slice(0, -3).some((b) => b.low <= minLow20 * 1.01) && last.close > minLow20 * 1.05;
      if (hadUndercut && ((maxHigh20 - minLow20) / maxHigh20) * 100 >= 10) {
        setupName = "7) Shakeout & Tightness";
      } else {
        const closes = bars.map((b) => b.close);
        const ema10 = calcEmaLast(closes, 10);
        const ema20 = calcEmaLast(closes, 20);
        if (ema10 && ema20 && last.close >= ema20 * 0.98 && last.close <= ema10 * 1.04 && Number(analysis?.stage?.code) === 2) {
          setupName = "5) 10/20 EMA Pullback";
        } else if (Number(analysis?.vcp?.baseWeeks || 0) >= 12) {
          setupName = "2) Continuation Base (3-6M)";
        }
      }
    }

    let bullopediaLogic = "Bullopedia Logic: Stage 2 + Base Check";
    if (ext50 > 18 || abovePivotPct > 6) {
      bullopediaLogic = "Bullopedia Logic: Extended — Wait Pullback";
    } else if (pivot > 0 && last.close >= pivot && volRatio >= 1.4) {
      bullopediaLogic = `Bullopedia Logic: Breakout + Vol (${volRatio.toFixed(1)}x)`;
    } else if (pivot > 0 && last.close < pivot && abovePivotPct >= -6) {
      bullopediaLogic = `Bullopedia Logic: Stalk Pivot (${volRatio.toFixed(1)}x)`;
    } else if (Number(analysis?.stage?.code) === 2) {
      bullopediaLogic = "Bullopedia Logic: Stage 2 Tightness Watch";
    } else {
      bullopediaLogic = "Bullopedia Logic: Non-Stage-2 Zone";
    }

    return { setupName, bullopediaLogic };
  }

  function extractSectorName(r) {
    const sym = String(r?.symbol || "").replace(/\.(NS|BO)$/, "");
    const THEME = {
      HAL: "Defence", BEL: "Defence", BDL: "Defence", MAZDOCK: "Defence", GRSE: "Defence",
      COCHINSHIP: "Defence", BHARATFORG: "Defence", SOLARINDS: "Defence", DATAPATTNS: "Defence",
      PARAS: "Defence", ASTRAMICRO: "Defence", ZENTEC: "Defence", MTARTECH: "Defence",
      MIDHANI: "Defence", BEML: "Defence", DCXINDIA: "Defence", IDEAFORGE: "Defence",
      APOLLO: "Defence", UNIMECH: "Defence", AVANTEL: "Defence",
      IRFC: "Railways", RVNL: "Railways", IRCON: "Railways", RAILTEL: "Railways",
      TITAGARH: "Railways", TEXRAIL: "Railways", JWL: "Railways", IRCTC: "Railways",
      CONCOR: "Railways", RITES: "Railways", KERNEX: "Railways", HBLENGINE: "Railways"
      , SBIN: "PSU Banks", PNB: "PSU Banks", BANKBARODA: "PSU Banks", CANBK: "PSU Banks",
      UNIONBANK: "PSU Banks", INDIANB: "PSU Banks", IOB: "PSU Banks", UCOBANK: "PSU Banks",
      MAHABANK: "PSU Banks", CENTRALBK: "PSU Banks", PSB: "PSU Banks", BANKINDIA: "PSU Banks",
      SUNPHARMA: "Pharma", DRREDDY: "Pharma", CIPLA: "Pharma", DIVISLAB: "Pharma",
      TORNTPHARM: "Pharma", LUPIN: "Pharma", AUROPHARMA: "Pharma", ALKEM: "Pharma",
      ZYDUSLIFE: "Pharma", MANKIND: "Pharma", GLENMARK: "Pharma", IPCALAB: "Pharma",
      LAURUSLABS: "Pharma", JBCHEPHARM: "Pharma", ABBOTINDIA: "Pharma", PFIZER: "Pharma",
      GLAXO: "Pharma", SANOFI: "Pharma", ERIS: "Pharma", AJANTPHARM: "Pharma",
      NATCOPHARM: "Pharma", GRANULES: "Pharma", WOCKPHARMA: "Pharma", BIOCON: "Pharma", SYNGENE: "Pharma",
      APOLLOHOSP: "Hospitals & Diagnostics", MAXHEALTH: "Hospitals & Diagnostics", FORTIS: "Hospitals & Diagnostics", NH: "Hospitals & Diagnostics",
      ASTERDM: "Hospitals & Diagnostics", KIMS: "Hospitals & Diagnostics", RAINBOW: "Hospitals & Diagnostics", MEDANTA: "Hospitals & Diagnostics",
      SHALBY: "Hospitals & Diagnostics", YATHARTH: "Hospitals & Diagnostics", PARKHOSPS: "Hospitals & Diagnostics", LALPATHLAB: "Hospitals & Diagnostics", VIJAYA: "Hospitals & Diagnostics",
      ACUTAAS: "Pharma", ANTHEM: "Pharma", CAPLIPOINT: "Pharma", COHANCE: "Pharma", CONCORDBIO: "Pharma",
      EMCURE: "Pharma", GLAND: "Pharma", NEULANDLAB: "Pharma", ONESOURCE: "Pharma", PPLPHARMA: "Pharma",
      RUBICON: "Pharma", SAILIFE: "Pharma", POLYMED: "Pharma"
    };
    if (THEME[sym]) return THEME[sym];
    const rawSec = r?.metaExtra?.sector || r?.sector || "";
    const cleaned = String(rawSec).split("·").pop().trim();
    if (cleaned && cleaned.toLowerCase() !== "nse equity" && cleaned.toLowerCase() !== "nse") {
      // NSE ke 22 macro sectors mein map karo
      // v197: bade mile-jule bucket alag — Process ko Chemicals aur
      // Manufacturing/Electronics ko Capital Goods me ghusane se garam
      // sector ka hisaab bigadta tha. Health Tech = Pharma (dawai),
      // Health Services = Hospitals & Diagnostics.
      // Note: APOLLO = Apollo Micro Systems (Defence sahi hai),
      // Apollo Tyres ka symbol APOLLOTYRE hai, woh Auto me hi hai.
      const NSE22 = {
        "Process Industries": "Chemicals & Process", "Producer Manufacturing": "Manufacturing",
        "Finance": "Financial Services", "Non-Energy Minerals": "Metals & Mining",
        "Technology Services": "Information Technology", "Industrial Services": "Services",
        "Health Technology": "Pharma", "Health Services": "Hospitals & Diagnostics",
        "Healthcare": "Pharma",
        "Consumer Non-Durables": "Fast Moving Consumer Goods",
        "Commercial Services": "Services", "Distribution Services": "Services",
        "Electronic Technology": "Electronics", "Transportation": "Services",
        "Retail Trade": "Consumer Services", "Energy Minerals": "Oil Gas & Consumable Fuels",
        "Communications": "Telecommunication", "Miscellaneous": "Diversified"
      };
      return NSE22[cleaned] || cleaned;
    }
    const cap = r?.metaExtra?.capSegment;
    if (cap) return `${cap} Universe`;
    return "NSE Equity Universe";
  }

  function buildSectorsFromRadar(results, niftyBars, dayOffset = 0) {
    const list = Array.isArray(results) && results.length
      ? results
      : (state.analysis && state.dailyBars.length ? [{ ...state.analysis, _bars: state.dailyBars }] : []);
    if (!list.length) return [];

    // v173: Nifty aur stocks ki date ek rakho. NSEI.json 16 Dec par atka
    // tha aur stocks 28 Dec ke the — isi mismatch se saare sector left
    // (IMPROVING/LAGGING) gir gaye aur LEADING khali dikha. Ab hisaab
    // Nifty ki aakhri date tak ke bars par hota hai, date label me dikhti hai.
    // v198: dayOffset 1 = pichhla trading day (sector badla nishan ke
    // liye kal ka score wahi formula, ek bar peeche ke asli bars par).
    const niftyUpTo = Array.isArray(niftyBars) && niftyBars.length > dayOffset
      ? niftyBars.slice(0, niftyBars.length - dayOffset) : null;
    const asOf = niftyUpTo && niftyUpTo.length
      ? niftyUpTo[niftyUpTo.length - 1].time : null;
    const aligned = (bars) => {
      if (!Array.isArray(bars)) return [];
      if (!asOf) return bars;
      let end = bars.length;
      while (end > 0 && bars[end - 1].time > asOf) end--;
      return end === bars.length ? bars : bars.slice(0, end);
    };
    const n1m = calcReturnPct(niftyUpTo, 21) ?? 0;
    const n3m = calcReturnPct(niftyUpTo, 63) ?? 0;
    const n6m = calcReturnPct(niftyUpTo, 126) ?? 0;
    // Ek stock ka 5995% wala data-jump (MELSTAR) poore sector ko kheench
    // raha tha — return ko ±60% par cap karo, sector ka sach bachega.
    const capRet = (v) => (v == null ? null : Math.max(-60, Math.min(60, v)));

    const groups = new Map();
    for (const r of list) {
      const secName = extractSectorName(r);
      if (!groups.has(secName)) groups.set(secName, []);
      groups.get(secName).push(r);
    }

    const sectorList = [];
    for (const [name, items] of groups.entries()) {
      const r1mArr = items.map((x) => capRet(calcReturnPct(aligned(x._bars), 21))).filter((v) => v != null);
      const r3mArr = items.map((x) => capRet(calcReturnPct(aligned(x._bars), 63))).filter((v) => v != null);
      const r6mArr = items.map((x) => capRet(calcReturnPct(aligned(x._bars), 126))).filter((v) => v != null);

      const avg1m = r1mArr.length ? r1mArr.reduce((a, b) => a + b, 0) / r1mArr.length : null;
      const avg3m = r3mArr.length ? r3mArr.reduce((a, b) => a + b, 0) / r3mArr.length : null;
      const avg6m = r6mArr.length ? r6mArr.reduce((a, b) => a + b, 0) / r6mArr.length : null;

      const rs1m = avg1m != null ? Number((avg1m - n1m).toFixed(1)) : null;
      const rs3m = avg3m != null ? Number((avg3m - n3m).toFixed(1)) : null;
      const rs6m = avg6m != null ? Number((avg6m - n6m).toFixed(1)) : null;

      let above20 = 0;
      let above50 = 0;
      let validBreadth = 0;
      let near52 = 0;
      let breakouts = 0;
      let breakdowns = 0;
      let qualified = 0;
      let tightBases = 0;
      for (const it of items) {
        const bars = aligned(it._bars);
        const closes = bars.map((b) => b.close);
        if (closes.length >= 20) {
          validBreadth++;
          const lastClose = closes[closes.length - 1];
          const e20 = calcEmaLast(closes, 20);
          if (e20 != null && lastClose > e20) above20++;
          const s50 = calcSmaLast(closes, 50);
          if (s50 != null && lastClose > s50) above50++;
          const high52 = Math.max(...bars.slice(-252).map((b) => b.high));
          if (high52 > 0 && lastClose >= high52 * 0.9) near52++;
          if (bars.length > 55) {
            const prior = bars.slice(-51, -1);
            if (lastClose >= Math.max(...prior.map((b) => b.high))) breakouts++;
            if (lastClose <= Math.min(...prior.map((b) => b.low))) breakdowns++;
          }
          if (it.buySell?.minerviniQualified) qualified++;
          if (it.vcp?.detected) tightBases++;
        }
      }

      const pct = (n) => (validBreadth > 0 ? Number(((n / validBreadth) * 100).toFixed(1)) : null);
      const pct20 = pct(above20);
      const pct50 = pct(above50);
      const pctNear52 = pct(near52);
      const pctQualified = pct(qualified);
      const pctTight = pct(tightBases);
      const breakoutScore = breakouts + breakdowns > 0
        ? (breakouts / (breakouts + breakdowns)) * 100
        : 50;
      const accel = rs1m != null && rs3m != null ? Number((rs1m - rs3m / 3).toFixed(1)) : null;

      const norm = (v, scale = 5) => (v == null ? 50 : Math.max(0, Math.min(100, 50 + v * scale)));
      // Bullopedia strong-sector note: breadth above 20 EMA, near 52W highs,
      // more breakouts than breakdowns, qualified Stage 2 count, tight bases,
      // relative strength vs market.
      const score = Math.round(
        (pct20 ?? 50) * 0.2 +
        (pctNear52 ?? 0) * 0.15 +
        breakoutScore * 0.15 +
        (pctQualified ?? 0) * 0.15 +
        norm(rs3m, 2.5) * 0.15 +
        (pct50 ?? 50) * 0.1 +
        Math.min(100, (pctTight ?? 0) * 3) * 0.1
      );

      const strongRs = (rs3m ?? 0) >= 0;
      const improving = (accel ?? 0) >= 0;
      const quadrant =
        strongRs && improving
          ? "LEADING"
          : !strongRs && improving
          ? "IMPROVING"
          : strongRs && !improving
          ? "WEAKENING"
          : "LAGGING";

      sectorList.push({
        name: `${name} (${items.length})`,
        _baseName: name,
        quadrant,
        score,
        rs1m: rs1m != null ? `${rs1m >= 0 ? "+" : ""}${rs1m}%` : null,
        rs3m: rs3m != null ? `${rs3m >= 0 ? "+" : ""}${rs3m}%` : null,
        rs6m: rs6m != null ? `${rs6m >= 0 ? "+" : ""}${rs6m}%` : null,
        above20Ema: pct20 != null ? `${pct20}%` : null,
        above50Dma: pct50 != null ? `${pct50}%` : null,
        _pct20: pct20,
        _pctNear52: pctNear52,
        _breakouts: breakouts,
        _breakdowns: breakdowns,
        _pctQualified: pctQualified,
        _count: items.length,
        _scoreNum: score,
        _rs3mNum: rs3m,
        _accel: accel,
        _asOf: asOf
      });
    }

    // v198 sector badla nishan: kal thanda (<45) + aaj garam (>=55) +
    // jump >=8. Qualified/tight flag dono din ek jaise rehte hain, isliye
    // jump sirf bars wale hisse (breadth/RS/breakout) se aata hai.
    // Kal ka data na ho toh nishan bilkul nahi — fake nahi.
    if (!dayOffset) {
      const prevList = buildSectorsFromRadar(results, niftyBars, 1);
      const prevMap = new Map(prevList.map((x) => [x._baseName, x]));
      for (const sec of sectorList) {
        const prev = prevMap.get(sec._baseName);
        if (prev && prev._asOf && sec._asOf && prev._asOf !== sec._asOf) {
          sec._prevScore = prev._scoreNum;
          sec._prevAsOf = prev._asOf;
          sec._badla = prev._scoreNum < 45 && sec._scoreNum >= 55 &&
            (sec._scoreNum - prev._scoreNum) >= 8;
        }
      }
    }

    sectorList.sort((a, b) => b._scoreNum - a._scoreNum);
    sectorList.forEach((s, idx) => {
      s.rank = idx + 1;
    });
    return sectorList;
  }

  function computeSmoothnessScore(bars, analysis) {
    if (!Array.isArray(bars) || bars.length < 30) return null;
    const slice = bars.slice(-30);
    const closes = slice.map((b) => b.close);
    const netMove = Math.abs(closes[closes.length - 1] - closes[0]);
    let path = 0;
    let gaps = 0;
    let upVol = 0;
    let downVol = 0;
    for (let i = 1; i < slice.length; i++) {
      const diff = Math.abs(closes[i] - closes[i - 1]);
      path += diff;
      const gapPct = Math.abs((slice[i].open - slice[i - 1].close) / slice[i - 1].close) * 100;
      if (gapPct > 6) gaps++;
      if (closes[i] >= closes[i - 1]) upVol += slice[i].volume || 0;
      else downVol += slice[i].volume || 0;
    }
    const er = path > 0 ? netMove / path : 0;
    const trendFactor = typeof analysis?.passedCount === "number" ? (analysis.passedCount / 8) * 45 : 20;
    const erFactor = Math.min(35, er * 45);
    const volFactor = upVol + downVol > 0 ? Math.min(20, (upVol / (upVol + downVol)) * 28) : 10;
    const penalty = gaps * 8;
    return Math.max(0, Math.min(100, Math.round(trendFactor + erFactor + volFactor - penalty)));
  }

  function computeTightnessAndEntry(bars, analysis) {
    if (!Array.isArray(bars) || bars.length < 22) {
      return {
        candleRangePct: null,
        atrContraction: null,
        volContraction: null,
        tightnessScore: null,
        distResistancePct: null,
        convictionScore: null,
        entryStatus: "WATCHLIST",
        setupRiskScore: null
      };
    }
    const last = bars[bars.length - 1];
    const prev = bars[bars.length - 2];
    const candleRangePct = prev.close > 0 ? Number((((last.high - last.low) / prev.close) * 100).toFixed(2)) : null;

    function trAt(idx) {
      const b = bars[idx];
      const pc = bars[idx - 1].close;
      return Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
    }

    const atr5Arr = [];
    const atr20Arr = [];
    for (let i = bars.length - 5; i < bars.length; i++) atr5Arr.push(trAt(i));
    for (let i = bars.length - 20; i < bars.length; i++) atr20Arr.push(trAt(i));
    const atr5 = atr5Arr.reduce((a, b) => a + b, 0) / atr5Arr.length;
    const atr20 = atr20Arr.reduce((a, b) => a + b, 0) / atr20Arr.length;
    const atrContraction = atr20 > 0 ? Number((atr5 / atr20).toFixed(2)) : null;

    const vol5 = bars.slice(-5).reduce((s, b) => s + (b.volume || 0), 0) / 5;
    const vol20 = bars.slice(-20).reduce((s, b) => s + (b.volume || 0), 0) / 20;
    const volContraction = vol20 > 0 ? Number((vol5 / vol20).toFixed(2)) : null;

    const boxHigh = Math.max(...bars.slice(-10).map((b) => b.high));
    const pivot = analysis?.vcp?.pivotPrice || boxHigh;
    const distResistancePct = pivot > 0 ? Number((((pivot - last.close) / pivot) * 100).toFixed(2)) : null;

    const priorTrendScore = typeof analysis?.passedCount === "number" ? Math.round((analysis.passedCount / 8) * 100) : null;
    const candleScore = candleRangePct != null ? Math.max(0, Math.min(100, (3.5 - candleRangePct) * 35)) : 50;
    const atrScore = atrContraction != null ? Math.max(0, Math.min(100, (1.2 - atrContraction) * 150)) : 50;
    const volScore = volContraction != null ? Math.max(0, Math.min(100, (1.15 - volContraction) * 140)) : 50;
    const proxScore = distResistancePct != null ? (distResistancePct >= 0 && distResistancePct <= 5 ? 90 : Math.max(0, 100 - Math.abs(distResistancePct) * 8)) : 50;

    let rawTight = Math.round(candleScore * 0.3 + atrScore * 0.3 + volScore * 0.2 + proxScore * 0.2);
    if (priorTrendScore != null && priorTrendScore < 70) {
      rawTight = Math.min(rawTight, 55);
    }

    const rvol = analysis?.indicators?.current?.volRatio ?? volContraction ?? 1;
    const ext50 = Math.abs(analysis?.indicators?.current?.ext50Pct ?? 0);
    let entryStatus = "WATCHLIST";
    if (last.close > pivot && rvol >= 1.5) {
      entryStatus = "BREAKOUT CONFIRMED";
    } else if (rawTight >= 75 && distResistancePct != null && distResistancePct <= 5 && ext50 <= 18) {
      entryStatus = "PRE-BREAKOUT";
    } else if (rawTight >= 60) {
      entryStatus = "TIGHTENING";
    }

    const setupRiskScore = Math.max(0, Math.min(100, Math.round(proxScore * 0.6 + (ext50 <= 15 ? 40 : 15))));
    const rsScore = typeof analysis?.rs?.rsScore === "number" ? analysis.rs.rsScore : null;
    const weights = [
      { w: 20, v: priorTrendScore },
      { w: 15, v: rsScore },
      { w: 25, v: rawTight },
      { w: 15, v: setupRiskScore }
    ].filter((x) => typeof x.v === "number");
    const wSum = weights.reduce((s, x) => s + x.w, 0);
    const convictionScore = wSum > 0 ? Math.round(weights.reduce((s, x) => s + x.v * x.w, 0) / wSum) : null;

    return {
      candleRangePct,
      atrContraction,
      volContraction,
      tightnessScore: rawTight,
      distResistancePct,
      convictionScore,
      entryStatus,
      setupRiskScore
    };
  }


  // Market Regime: ek hi saaf card (Gate logic bilkul wahi Minervini
  // Stage 2 wala — breadth sirf display hai, faisla Gate ka hi hai).
  function updateMarketRegimeTiles() {
    const set = (id, v) => { const n = document.getElementById(id); if (n && v) n.textContent = v; };
    const ad = document.getElementById("breadthAD")?.textContent?.trim();
    const adv = document.getElementById("breadthAdv")?.textContent?.trim();
    const dec = document.getElementById("breadthDec")?.textContent?.trim();
    if (ad && ad !== "--") set("regimeBreadth", "A/D " + ad);
    if (adv && dec && adv !== "--") set("regimeBreadthSub", adv + " upar · " + dec + " neeche");
    if (state._topSector) {
      set("regimeSector", state._topSector.name);
      set("regimeSectorSub", "Score " + state._topSector.score + (state._topSector.rs ? " · RS " + state._topSector.rs : ""));
    }
    if (state._stage2Count) set("regimeStage2", state._stage2Count.toLocaleString("en-IN") + " stocks");
    if (typeof dataSourceLabel === "function") set("regimeSource", dataSourceLabel());
  }

  function renderMarketGate() {
    const el = document.getElementById("marketGate");
    if (!el || !window.MinerviniEngine?.computeNiftyRegime) return;
    const bars = state.niftyDailyBars || state.nifty10yBars;
    if (!bars || bars.length < 220) return;
    const reg = window.MinerviniEngine.computeNiftyRegime(bars);
    const map = {
      success: ["RISK ON", "🟢 MARKET GATE OPEN — Stage 2 uptrend", "Minervini: buy leaders, full position size chalega.", "Stage 2 uptrend"],
      warning: ["SELECTIVE", "🟠 MARKET GATE HALF — Pullback / Selective", "Minervini: sirf A+ VCP, chhota size.", "Pullback / Selective"],
      danger: ["RISK OFF", "🔴 MARKET GATE BAND — Correction", "Minervini: naye buy mat karo, cash rakho. Watchlist banao, breakout ka wait karo.", "Correction"]
    };
    const [risk, title, sub, niftyTrend] = map[reg.tone] || map.warning;
    el.hidden = false;
    el.className = "market-gate gate-" + reg.tone;
    el.innerHTML = `
      <div class="regime-head"><h3>Market Regime</h3><span class="regime-gate-line">${title}</span></div>
      <strong class="regime-risk">${risk}</strong>
      <span class="regime-sub">${sub}</span>
      <span class="regime-source" id="regimeSource"></span>
      <div class="regime-tiles">
        <div class="regime-tile"><span class="regime-tile-label">Nifty Trend</span><strong>${niftyTrend}</strong><span>${escapeHtml(reg.detail || "")}</span></div>
        <div class="regime-tile"><span class="regime-tile-label">Breadth</span><strong id="regimeBreadth">--</strong><span id="regimeBreadthSub">A/D ratio</span></div>
        <div class="regime-tile"><span class="regime-tile-label">Strong Sector</span><strong id="regimeSector">--</strong><span id="regimeSectorSub">Sector score</span></div>
        <div class="regime-tile"><span class="regime-tile-label">Stage 2</span><strong id="regimeStage2">--</strong><span>Chartink criteria</span></div>
      </div>`;
    document.body.classList.toggle("market-gate-closed", reg.tone === "danger");
    updateMarketRegimeTiles();
    scheduleInstantSave(captureInstantDom(true));
  }

  function buildRegimeSnapshot() {
    const scBars = state.smallcapBars;
    const mcBars = state.midcapBars;
    let smallcapRegime = null;
    if (Array.isArray(scBars) && scBars.length >= 12) {
      const closes = scBars.map((b) => b.close);
      const ema10Series = calcEmaSeries(closes, 10);
      const lastClose = closes[closes.length - 1];
      const lastEma = ema10Series[ema10Series.length - 1];
      const prevEma = ema10Series[ema10Series.length - 2];
      const rising = lastEma != null && prevEma != null && lastEma > prevEma;
      if (lastEma != null) {
        smallcapRegime = lastClose > lastEma && rising
          ? "FAVOURABLE (Above Rising 10 EMA)"
          : lastClose > lastEma
          ? "MIXED (Above 10 EMA, Flat/Soft Slope)"
          : "CAUTIOUS / WEAK (Below 10 EMA)";
      }
    }

    let midcapTrend = null;
    if (Array.isArray(mcBars) && mcBars.length >= 12) {
      const closes = mcBars.map((b) => b.close);
      const ema10Series = calcEmaSeries(closes, 10);
      const lastClose = closes[closes.length - 1];
      const lastEma = ema10Series[ema10Series.length - 1];
      const prevEma = ema10Series[ema10Series.length - 2];
      const rising = lastEma != null && prevEma != null && lastEma > prevEma;
      if (lastEma != null) {
        midcapTrend = lastClose > lastEma && rising
          ? "FAVOURABLE (Above Rising 10 EMA)"
          : lastClose >= lastEma
          ? "MIXED (Above 10 EMA)"
          : "CAUTIOUS / WEAK (Below 10 EMA)";
      }
    }

    const validRows = state.radarResults;
    const above10Count = validRows.filter((r) => {
      const b = r._bars;
      if (!Array.isArray(b) || b.length < 11) return false;
      const e10 = calcEmaLast(b.map((x) => x.close), 10);
      return e10 != null && b[b.length - 1].close > e10;
    }).length;
    const above10EmaPct = validRows.length > 0 ? Number(((above10Count / validRows.length) * 100).toFixed(1)) : null;

    if (!midcapTrend && validRows.length > 0) {
      const midRows = validRows.filter((r) => {
        const tag = `${r.metaExtra?.capSegment || ""} ${r.metaExtra?.sector || ""} ${r.sector || ""}`;
        return /\bmid\b|midcap/i.test(tag);
      });
      if (midRows.length > 0) {
        const midAbove = midRows.filter((r) => {
          const b = r._bars;
          if (!Array.isArray(b) || b.length < 11) return false;
          const e10 = calcEmaLast(b.map((x) => x.close), 10);
          return e10 != null && b[b.length - 1].close > e10;
        }).length;
        const midPct = Number(((midAbove / midRows.length) * 100).toFixed(1));
        midcapTrend = midPct >= 55
          ? `FAVOURABLE BREADTH (${midPct}% > 10 EMA)`
          : `CAUTIOUS BREADTH (${midPct}% > 10 EMA)`;
      } else if (above10EmaPct != null) {
        midcapTrend = `UNIVERSE PROXY (${above10EmaPct}% > 10 EMA)`;
      }
    }

    if (!smallcapRegime && above10EmaPct != null) {
      smallcapRegime = above10EmaPct >= 55
        ? `FAVOURABLE BREADTH (${above10EmaPct}% > 10 EMA)`
        : `CAUTIOUS BREADTH (${above10EmaPct}% > 10 EMA)`;
    }

    return { smallcapRegime, midcapTrend, above10EmaPct, sourceText: (typeof dataSourceLabel === "function" ? dataSourceLabel() : "") };
  }

  function buildLimitedMinerviniBuyList(results, sectors = []) {
    applyRsPercentile(results);
    const sourceList = Array.isArray(results) && results.length ? results : [];
    if (!sourceList.length) return [];

    const sectorMap = new Map();
    for (const s of Array.isArray(sectors) ? sectors : []) {
      const baseKey = String(s._baseName || s.name || "").replace(/\s*\(\d+\)\s*$/, "").trim().toLowerCase();
      if (baseKey) sectorMap.set(baseKey, s);
      if (s.name) sectorMap.set(String(s.name).trim().toLowerCase(), s);
    }

    const mapped = sourceList
      // v174 Minervini Elite SEPA gate: Stage 4/extended andar nahi —
      // sirf Stage 2 + TT 7+ + RS 70+ (RS map ke andar phir check hota hai)
      .filter((r) => r && r.lastBar && Number.isFinite(Number(r.lastBar.close)) && Number(r.lastBar.close) > 0
        && r.stage?.code === 2 && (r.passedCount ?? 0) >= 7 && (r.rs?.rsScore ?? 0) >= 70)
      .map((r) => {
        const close = Number(r.lastBar.close);
        const p = r.mentor?.tradePlan || {};
        const rawPivot = Number(p.pivot || r.vcp?.pivotPrice || close);
        const pivot = Number.isFinite(rawPivot) && rawPivot > 0 ? rawPivot : close;
        const rawStop = Number(p.stop || r.buySell?.sell?.hardStop || close * 0.93);
        const stop = Number.isFinite(rawStop) && rawStop > 0 && rawStop < pivot ? rawStop : pivot * 0.93;

        const riskPct = Number((((pivot - stop) / pivot) * 100).toFixed(1));
        const extFromPivotPct = Number((((close - pivot) / pivot) * 100).toFixed(1));
        if (extFromPivotPct < -3 || extFromPivotPct > 5) return null; // v193 Elite: pivot paas wala hi

        const bench = getBenchmarkForStock(r.metaExtra || r);
        const rsBenchmark = bench.label;
        const capRs = computeBenchmarkRsSeries(r._bars || [], bench.bars, r.rs);

        const secName = extractSectorName(r);
        const secInfo = sectorMap.get(String(secName).toLowerCase());
        const sectorRank = secInfo?.rank ?? r.sectorRank ?? null;
        const sectorQuadrant = secInfo?.quadrant || r.sectorQuadrant || "NEUTRAL";
        const rsScore = typeof capRs.rsScore === "number" ? capRs.rsScore : (typeof r.rs?.rsScore === "number" ? r.rs.rsScore : null);
        const passed = typeof r.passedCount === "number" ? r.passedCount : null;

        let buyAction = r.buySell?.actionSignal || r.entryStatus || "STALK PIVOT";
        if (extFromPivotPct > 5) {
          buyAction = "EXTENDED (DO NOT CHASE)";
        }

        const metrics = computeTightnessAndEntry(r._bars || [], r);
        const sectorBonus = sectorRank === 1 ? 25 : sectorRank === 2 ? 18 : sectorRank === 3 ? 12 : 0;
        const quadrantBonus = sectorQuadrant === "LEADING" ? 12 : sectorQuadrant === "IMPROVING" ? 8 : 0;
        const rsBonus = rsScore != null ? Math.min(20, Math.max(0, (rsScore - 50) * 0.4)) : 5;
        const trendBonus = passed != null ? (passed / 8) * 20 : 10;

        const rankScore =
          (metrics.tightnessScore ?? 55) * 0.35 +
          trendBonus +
          sectorBonus +
          quadrantBonus +
          rsBonus +
          (riskPct <= 7 ? 15 : 5) +
          (extFromPivotPct <= 5 ? 10 : -15);

        return {
          symbol: String(r.symbol || r.ticker || "--").replace(".NS", ""),
          sector: secName,
          sectorRank,
          sectorQuadrant,
          rsBenchmark,
          rsScore,
          priorTrendScore: passed != null ? Math.round((passed / 8) * 100) : null,
          tightnessScore: metrics.tightnessScore,
          riskPct,
          buyZoneText: `₹${pivot.toFixed(1)} – ₹${(pivot * 1.05).toFixed(1)}`,
          stopText: `₹${stop.toFixed(1)}`,
          buyAction,
          whyReason: `${sectorRank ? `Sec #${sectorRank} (${sectorQuadrant})` : sectorQuadrant} · RS Rank ${rsScore ?? "--"} · Ext ${extFromPivotPct >= 0 ? "+" : ""}${extFromPivotPct}%`,
          _rankScore: rankScore, _r: r, _extPct: extFromPivotPct
        };
      })
      .filter(Boolean)
      .sort((a, b) => b._rankScore - a._rankScore);

    // v178 Minervini Elite: setup ka naam + ek line wajah, sirf top 6 par
    // (poori list par bhari detector nahi chalega, smooth rahega).
    return mapped.slice(0, 6).map((item) => {
      const r = item._r;
      let setupName = "Stage 2 Setup";
      try {
        const mt = detectMotherTight(r._bars || []);
        const wb = window.MinerviniEngine?.toWeeklyBars
          ? detectLatestWeeklyBase(window.MinerviniEngine.toWeeklyBars(r._bars || [])) : null;
        if (mt?.fresh) setupName = "Mother Tight";
        else if (wb && wb.status !== "Ban raha hai") setupName = "Weekly Base";
        else if (r.vcp?.detected && r.vcp?.isRightTight) setupName = "VCP Tight";
        else if (r.vcp?.detected) setupName = "VCP";
        else if (wb) setupName = "Weekly Base";
      } catch {}
      const ext = item._extPct;
      const pivotText = ext == null ? "" : ext >= 0 && ext <= 5 ? "Breakout zone me hai"
        : ext >= -3 && ext < 0 ? "Pivot bilkul paas hai"
        : ext < -3 ? `Pivot se ${Math.abs(ext)}% neeche` : "Pivot se aage nikal gaya";
      const sectorText = item.sectorRank && item.sectorRank <= 3 ? "Strong sector"
        : item.sectorQuadrant === "LEADING" ? "Leading sector"
        : item.sectorQuadrant === "IMPROVING" ? "Improving sector" : item.sector;
      const { _r, _extPct, ...rest } = item;
      return { ...rest, setupName,
        whyReason: [sectorText, `RS ${item.rsScore ?? "--"}`, pivotText].filter(Boolean).join(" · ") };
    });
  }

  function toBullopediaRow(analysis, bars, metaExtra = {}, sectorRankMap = null) {
    const capCategory = metaExtra.capSegment || "Smallcap";
    const bench = getBenchmarkForStock({ ...metaExtra, capCategory });
    const rsBenchmark = bench.label;
    const capRs = computeBenchmarkRsSeries(bars, bench.bars, analysis.rs);
    const metrics = computeTightnessAndEntry(bars, analysis);
    const rawSec = metaExtra.sector || state.stockMeta.sector || "NSE Equity";
    const secName = extractSectorName({ ...analysis, metaExtra: { ...metaExtra, sector: rawSec } });
    const sectorRank = sectorRankMap && sectorRankMap.has(secName) ? sectorRankMap.get(secName) : null;

    return {
      symbol: analysis.symbol.replace(".NS", ""),
      capCategory,
      sector: secName,
      sectorRaw: rawSec,
      sectorRank,
      rsBenchmark,
      rsScore: capRs.rsScore ?? analysis.rs?.rsScore ?? null,
      priorTrendScore: typeof analysis.passedCount === "number" ? Math.round((analysis.passedCount / 8) * 100) : null,
      smoothnessScore: computeSmoothnessScore(bars, analysis),
      fiiChange: null,
      deliveryVol: null,
      instFootprint: null,
      candleRangePct: metrics.candleRangePct,
      atrContraction: metrics.atrContraction,
      volContraction: metrics.volContraction,
      tightnessScore: metrics.tightnessScore,
      distResistancePct: metrics.distResistancePct,
      convictionScore: metrics.convictionScore,
      entryStatus: metrics.entryStatus,
      stageCode: analysis.stage?.code ?? null,
      tt: typeof analysis.passedCount === "number" ? analysis.passedCount : null,
      setupRiskScore: metrics.setupRiskScore
    };
  }


  let stage2Loaded = false;
  let lastStage2Count = 0;
  // v164: IPO Base alag section nahi — Bullopedia Stage 2 ke andar hi
  // ek filter chip hai. IPO candidates yahan rehte hain aur paintStage2
  // unhe Stage 2 list mein merge karta hai (jo Stage 2 mein pehle se hai
  // woh duplicate nahi hota; jo sirf IPO hai woh sirf IPO Base filter
  // mein dikhta hai, Stage 2 count/Sab list kharab nahi hoti).
  let stage2BaseStocks = [];
  let stage2BaseLabel = "";
  let ipoBaseStocks = [];
  // v172: FII Badha filter — Additional Info data (data/additional-info.json)
  // se har stock ka FII/DII quarter change. Data na ho toh stock list mein
  // nahi aata, koi number invent nahi hota.
  let fiiHoldings = null;
  let fiiHoldingsLoading = false;
  function ensureFiiHoldings() {
    if (fiiHoldings || fiiHoldingsLoading) return;
    fiiHoldingsLoading = true;
    fetch("./data/additional-info.json", { cache: "no-cache" })
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then((j) => {
        const map = {};
        const chg = (h) => (h && h.latest != null && h.prev != null && !isNaN(Number(h.latest)) && !isNaN(Number(h.prev)))
          ? Math.round((Number(h.latest) - Number(h.prev)) * 100) / 100 : null;
        for (const [sym, e] of Object.entries((j && j.stocks) || {})) {
          const fiiChg = chg(e && e.fii);
          if (fiiChg == null) continue;
          map[sym] = { fiiChg, diiChg: chg(e && e.dii),
            latestQ: (e.fii && e.fii.latestQ) || "", prevQ: (e.fii && e.fii.prevQ) || "" };
        }
        fiiHoldings = map;
        // Data baad mein aaya toh chip count/list sahi karne ke liye repaint.
        if (stage2BaseStocks.length) paintStage2(stage2BaseStocks, stage2BaseLabel, { restore: true });
      })
      .catch(() => { fiiHoldings = {}; })
      .finally(() => { fiiHoldingsLoading = false; });
  }
  const fiiOf = (st) => (fiiHoldings && st && fiiHoldings[st.s]) || null;
  function countUpBadge(badge, target) {
    const from = lastStage2Count; lastStage2Count = target;
    if (!badge) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || Math.abs(target - from) < 5) {
      badge.textContent = target + " stocks"; return;
    }
    const t0 = performance.now(), dur = 600;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      badge.textContent = Math.round(from + (target - from) * e) + " stocks";
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  // v206: saved list ke purane setup taaza price se jaancho — fail ya
  // extended setup chip list me jhootha na dikhe. Scan-once rule waisa
  // hi hai, ye sirf dikhane se pehle ki sach jaanch hai, naya scan nahi.
  function sanitizeSetupFreshness(list) {
    for (const s of list || []) {
      if (!s || !(s.c > 0)) continue;
      if (s.mt && s.mtEntry > 0) {
        s.mtDist = Math.round(((s.c / s.mtEntry) - 1) * 1000) / 10;
        if (s.mtStatus === "Breakout" && s.c < s.mtEntry) {
          s.mt = false; s.mtStatus = "Fail";
        } else if (s.c > s.mtEntry * 1.05) {
          s.mt = false; s.mtStatus = "Extended";
        } else if (s.mtStatus === "Ready" && s.c >= s.mtEntry) {
          s.mtStatus = "Breakout"; s.mtAge = 0;
        }
      }
      if (s.wb && s.wbHi > 0) {
        s.wbDist = Math.round(((s.c / s.wbHi) - 1) * 1000) / 10;
        // Weekly Base breakout 5% se upar jaana fail nahi hai (age
        // rule scan me hai) — sirf distance/status taaza karo.
        if (s.wbStatus === "Breakout" && s.c < s.wbHi) {
          s.wbStatus = "Ready";
        } else if (s.wbStatus === "Ready" && s.c >= s.wbHi) {
          s.wbStatus = "Breakout";
        }
      }
      if (s.hb && s.hbPrev > 0) {
        if (s.c <= s.hbPrev) { s.hb = false; s.hbPct = null; }
        else s.hbPct = Math.round(((s.c / s.hbPrev) - 1) * 10000) / 100;
      }
    }
    return list;
  }
  function paintStage2(stocks, label, opts = {}) {
    const baseStocks = sanitizeSetupFreshness((stocks || []).filter((s) => s && !s.ipoOnly));
    if (baseStocks.length) {
      stage2BaseStocks = baseStocks;
      if (label) stage2BaseLabel = label;
    }
    if (baseStocks.length && !opts.restore) {
      try { localStorage.setItem("bullopediaStage2Cache", JSON.stringify({ stocks: baseStocks.slice(0, 400), label })); } catch {}
      scheduleInstantSave({ stage2: baseStocks.slice(0, 400), stage2Label: label || "" });
    }
    const wrap = document.getElementById("stage2List");
    if (!wrap || !baseStocks.length) return;
    // v176: purana phone cache Weekly Base (wb) field ke bina save tha —
    // chip count 0 aur list khali dikhti thi. Aisi list aaye toh fresh
    // stage2.json (wb ke saath) laakar dobara paint karo, ek hi baar.
    if ((!baseStocks.some((s) => "wb" in s) || !baseStocks.some((s) => "hb" in s)) && !state._wbFallbackTried) {
      state._wbFallbackTried = true;
      fetch("./stage2.json", { cache: "no-cache" }).then((r) => r.ok ? r.json() : null).then((data) => {
        if (data?.stocks?.some((s) => "wb" in s)) paintStage2(data.stocks, "Chartink scanner ke stocks · " + (data.updated || "") + " · tap = chart khulega");
      }).catch(() => {});
    }
    ensureFiiHoldings();
    // IPO Base merge: Stage 2 wale stock par IPO jaankari chipka do,
    // baaki IPO candidates sirf IPO Base filter ke liye jodo.
    const ipoBySymbol = new Map((ipoBaseStocks || []).map((s) => [s.s, s]));
    const merged = baseStocks.map((s) => {
      const ipo = ipoBySymbol.get(s.s);
      return ipo ? { ...s, ipo: true, ipoOnly: false, ipoStatus: ipo.status, ipoDays: ipo.days, ipoEntry: ipo.entry, ipoRisk: ipo.risk, ipoRange10: ipo.range10 } : s;
    });
    for (const ipo of ipoBaseStocks || []) {
      if (merged.some((s) => s.s === ipo.s)) continue;
      merged.push({ ...ipo, ipo: true, ipoOnly: true, ipoStatus: ipo.status, ipoDays: ipo.days, ipoEntry: ipo.entry, ipoRisk: ipo.risk, ipoRange10: ipo.range10, tt: null, stage: null, base: null, buy: ipo.status === "Breakout", score: 0 });
    }
    stocks = merged;
    const badge = document.getElementById("stage2CountBadge");
    countUpBadge(badge, baseStocks.length);
    state._stage2Count = baseStocks.length;
    updateMarketRegimeTiles();
    const note = document.getElementById("stage2Note");
    if (note && label) note.textContent = label;
    const rowHtml = (st, i) => {
      const inIpoFilter = state.stage2Filter === "ipobase";
      const inFiiFilter = state.stage2Filter === "fiibadha";
      const inWbFilter = state.stage2Filter === "weeklybase";
      const inHbFilter = state.stage2Filter === "hareshbreak";
      const fh = inFiiFilter ? fiiOf(st) : null;
      const fiiText = fh ? ` · FII ▲ +${fh.fiiChg.toFixed(2)} pts${fh.latestQ && fh.prevQ ? ` (${fh.latestQ} vs ${fh.prevQ})` : ""}${fh.diiChg != null ? ` · DII ${fh.diiChg > 0 ? "▲ +" : fh.diiChg < 0 ? "▼ " : "■ "}${fh.diiChg.toFixed(2)} pts` : ""}` : "";
      const status = inHbFilter && st.hb ? ("HARESH BREAK +" + st.hbPct + "%")
        : inWbFilter && st.wb ? ("WEEKLY BASE · " + String(st.wbStatus || "").toUpperCase())
        : fh ? ("FII ▲ +" + fh.fiiChg.toFixed(2))
        : inIpoFilter && st.ipo ? ("IPO BASE · " + String(st.ipoStatus || "").toUpperCase())
        : st.mt ? ("MOTHER TIGHT" + (st.mtStatus ? " · " + st.mtStatus.toUpperCase() : "")) : st.tight ? "VCP TIGHT" : st.buy ? "BREAKOUT" : st.vcp ? "VCP" : (st.p >= 0 ? "+" : "") + Number(st.p || 0).toFixed(2) + "%";
      const tone = (inHbFilter && st.hb) || (inWbFilter && st.wb && st.wbStatus !== "Ban raha hai") || fh || st.mt || st.tight || st.buy || (inIpoFilter && st.ipo && st.ipoStatus !== "Ban raha hai") ? "bp-status-good" : st.vcp || (inIpoFilter && st.ipo) ? "bp-status-mid" : "";
      return `
      <div class="bp-stock-wrap">
      <button type="button" class="bp-stock-row${st.buy ? " bp-breakout-row" : ""}" data-stage2-symbol="${escapeHtml(st.s)}">
        <span class="elite-rank">${i + 1}</span>
        <span class="elite-main">
          <span class="elite-sym">${escapeHtml(st.s)}</span>
          <span class="elite-sub">${escapeHtml(st.n || "")}${inHbFilter && st.hb ? ` · ${st.hbYear} high ₹${Number(st.hbPrev).toLocaleString("en-IN")} · +${st.hbPct}% upar · Stage 2 · RS ${st.rs ?? "--"}` : inWbFilter && st.wb ? ` · ${st.wbWeeks} hafte base ₹${Number(st.wbLo).toLocaleString("en-IN")}–₹${Number(st.wbHi).toLocaleString("en-IN")} · ${st.wbDist >= 0 ? "+" : ""}${st.wbDist}% · RS ${st.rs ?? "--"}` : inIpoFilter && st.ipo ? ` · IPO ${st.ipoDays} din pehle list · RS ${st.rs ?? "--"} · Entry ₹${Number(st.ipoEntry).toLocaleString("en-IN")} · Risk ${st.ipoRisk}% · Base ${st.ipoRange10}% tight` : st.tt != null ? ` · ${st.stage === 2 ? "Stage 2" : st.stage ? "Stage " + st.stage + " (watch)" : "Stage --"} · RS ${st.rs ?? "--"} · TT ${st.tt}/8${st.mt && st.mtEntry != null ? ` · Entry ₹${Number(st.mtEntry).toLocaleString("en-IN")} · Risk ${st.mtRisk}%` : st.dist != null ? ` · Pivot ${st.dist >= 0 ? "+" : ""}${st.dist}%` : ""}` : ""}${escapeHtml(fiiText)}</span>
        </span>
        <span class="bp-row-right">
          <span class="bp-conviction">₹${Number(st.c).toLocaleString("en-IN")}</span>
          <span class="bp-status ${tone}">${status}</span>
        </span>
      </button>
      </div>`;
    };
    // App-smooth v146: ek delegation listener (300 rows par 300 listener nahi)
    // + badi list chunk mein paint, tap/scroll kabhi atke nahi.
    if (!wrap.dataset.delegated) {
      wrap.dataset.delegated = "1";
      wrap.addEventListener("click", (e) => {
        const row = e.target.closest("[data-stage2-symbol]");
        if (row) toggleStage2Detail(row);
      });
    }
    const paint = (list) => {
      const token = (state._stage2PaintToken = (state._stage2PaintToken || 0) + 1);
      const CHUNK = 40;
      wrap.innerHTML = list.slice(0, CHUNK).map(rowHtml).join("");
      if (list.length <= CHUNK) return;
      let i = CHUNK;
      const step = () => {
        if (token !== state._stage2PaintToken) return; // naya filter aa gaya, purana paint roko
        wrap.insertAdjacentHTML("beforeend", list.slice(i, i + CHUNK).map((st, j) => rowHtml(st, i + j)).join(""));
        i += CHUNK;
        if (i < list.length) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    const toggleStage2Detail = (row) => {
      // Full Bullopedia stock data opens below the list (chart + analysis),
      // list stays visible so the next stock is one tap away.
      let host = document.getElementById("stage2InlineHost");
      if (!host) {
        host = document.createElement("div");
        host.id = "stage2InlineHost";
        document.getElementById("stage2Section")?.after(host);
      }
      if (!state._analyzerHome) {
        state._analyzerHome = ["heroStrip", "fivePillarCard", "bullopediaAnalysisCard"].map((id) => {
          const node = document.getElementById(id);
          const marker = document.createComment("home:" + id);
          node?.parentNode?.insertBefore(marker, node);
          return { node, marker };
        });
        const main = document.querySelector("main.workspace");
        const marker = document.createComment("home:workspace");
        main?.parentNode?.insertBefore(marker, main);
        state._analyzerHome.push({ node: main, marker });
      }
      state._analyzerHome.forEach(({ node }) => { if (node) host.appendChild(node); });
      if (state.stage2Filter === "weeklybase" && state.timeframe !== "W") {
        state.timeframe = "W";
        state.visibleDays = 300;
        document.querySelectorAll(".tf-btn").forEach((b) => b.classList.toggle("active", b.dataset.tf === "W"));
      }
      selectStock(getWatchlistMeta(row.dataset.stage2Symbol + ".NS"));
      document.body.classList.remove("stock-mode");
      setTimeout(() => {
        window.dispatchEvent(new Event("resize"));
        host.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 350);
    };
    const hasMinervini = stocks.some((s) => s.tt != null);
    const filters = [
      ["all", "Sab", (s) => !s.ipoOnly],
      ["top20", "Daily Top 20", (s) => s.stage === 2 && s.tt >= 7 && s.rs >= 70],
      ["sepa", "SEPA Qualified", (s) => s.stage === 2 && s.tt >= 7 && s.rs >= 70],
      ["tt8", "Trend Template 8/8", (s) => s.tt === 8],
      ["vcp", "VCP Ready", (s) => s.vcp && s.tt >= 7],
      ["vcptight", "VCP Tight", (s) => s.tight && s.tt >= 7],
      ["weeklybase", "Weekly Base", (s) => s.wb && !s.ipoOnly],
      ["mothertight", "Mother Tight", (s) => s.mt && !s.ipoOnly],
      // v199 HARESH BREAK (Haresh ki strategy): Stage 2 stock jo previous
      // calendar year ke high ko break karke upar hai, woh active.
      ["hareshbreak", "HARESH BREAK", (s) => s.hb && s.stage === 2 && !s.ipoOnly],
      ["ipobase", "IPO Base", (s) => s.ipo],
      ["fiibadha", "FII Badha ▲", (s) => { const h = fiiOf(s); return !s.ipoOnly && !!h && h.fiiChg > 0; }],
      ["stalk", "Pivot Stalk", (s) => s.tt >= 7 && s.dist != null && s.dist >= -8 && s.dist < 0],
      ["buy", "Breakout Buy", (s) => !s.ipoOnly && (s.buy || (s.tt >= 7 && s.dist != null && s.dist >= 0 && s.dist <= 5 && (s.vol || 0) >= 1.35))],
      ["rs90", "RS Leader 90+", (s) => s.rs >= 90 && !s.ipoOnly],
      ["fresh", "Fresh Base #1", (s) => s.stage === 2 && s.base === 1 && s.tt >= 7],
      ["pocket", "Pocket Pivot", (s) => s.pocket > 0 && s.tt >= 7],
      ["dryup", "Volume Dry-Up", (s) => s.tt >= 7 && s.vol != null && s.vol <= 0.7 && s.dist != null && s.dist >= -8 && s.dist <= 2]
    ];
    let chipBar = document.getElementById("stage2Filters");
    if (!chipBar) {
      chipBar = document.createElement("div");
      chipBar.id = "stage2Filters";
      chipBar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;margin:0 0 8px;";
      wrap.parentNode.insertBefore(chipBar, wrap);
    }
    const applyFilter = (key) => {
      state.stage2Filter = key;
      if (!opts.restore) scheduleInstantSave({ stage2Filter: key });
      const f = filters.find(([k]) => k === key) || filters[0];
      let list = stocks.filter(f[2]);
      if (key === "top20") list = [...list].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 20);
      if (key === "ipobase") {
        const rank = (s) => s.ipoStatus === "Breakout" ? 0 : s.ipoStatus === "Ready" ? 1 : 2;
        list = [...list].sort((a, b) => rank(a) - rank(b) || (b.rs ?? 0) - (a.rs ?? 0) || (a.ipoRange10 ?? 99) - (b.ipoRange10 ?? 99));
      }
      if (key === "weeklybase") {
        // Breakout pehle, phir Ready (base top ke sabse paas), phir Ban raha.
        const rank = (s) => s.wbStatus === "Breakout" ? 0 : s.wbStatus === "Ready" ? 1 : 2;
        list = [...list].sort((a, b) => rank(a) - rank(b)
          || Math.abs(a.wbDist ?? 99) - Math.abs(b.wbDist ?? 99)
          || (b.wbWeeks || 0) - (a.wbWeeks || 0));
      }
      if (key === "fiibadha") {
        // Sabse zyada FII badha sabse upar.
        list = [...list].sort((a, b) => (fiiOf(b)?.fiiChg ?? -99) - (fiiOf(a)?.fiiChg ?? -99) || (b.rs ?? 0) - (a.rs ?? 0));
      }
      if (key === "hareshbreak") {
        // Fresh break pehle: break % sabse kam = abhi-abhi previous year
        // high ke upar gaya, woh sabse upar.
        list = [...list].sort((a, b) => (a.hbPct ?? 99) - (b.hbPct ?? 99) || (b.rs ?? 0) - (a.rs ?? 0));
      }
      if (note) note.textContent = key === "ipobase"
        ? "Recent IPO · primary base · Stage 2 structure · tap = chart khulega"
        : key === "weeklybase"
        ? "Weekly lamba tight base · breakout ke paas wale upar · tap = Weekly chart khulega"
        : key === "fiibadha"
        ? "FII holding sabse zyada badha · har row me quarter likha hai (sab stock ka quarter ek nahi hota) · tap = chart khulega"
        : key === "hareshbreak"
        ? "HARESH BREAK · Stage 2 stock previous year high ke upar active · fresh break pehle · tap = chart khulega"
        : (label || stage2BaseLabel || note.textContent);
      if (key === "mothertight") {
        // Fresh-first: aaj ka breakout, phir Ready (trigger ke sabse paas),
        // phir 1-4 din purana breakout, phir Ban raha hai.
        const rank = (s) => s.mtStatus === "Breakout" && (s.mtAge ?? 9) === 0 ? 0
          : s.mtStatus === "Ready" ? 1
          : s.mtStatus === "Breakout" ? 2 : 3;
        list = [...list].sort((a, b) => rank(a) - rank(b)
          || (a.mtAge ?? 0) - (b.mtAge ?? 0)
          || (b.mtDist ?? -99) - (a.mtDist ?? -99)
          || (b.mtScore || 0) - (a.mtScore || 0));
      }
      chipBar.querySelectorAll("button").forEach((b) => {
        const active = b.dataset.filter === key;
        // v154: .chip-btn ka background !important hai, inline style dab jata tha
        // isliye selected filter orange dikhta hi nahi tha. .active class hi
        // orange theme laati hai — tap par bhi, saved filter restore par bhi.
        b.classList.toggle("active", active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
        if (active) b.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
      });
      paint(list.slice(0, 25));
      const moreBtn = document.getElementById("stage2MoreBtn");
      if (moreBtn) {
        moreBtn.hidden = list.length <= 25;
        moreBtn.textContent = "Saare " + list.length + " stocks dekho";
        moreBtn.onclick = () => { paint(list); moreBtn.hidden = true; };
      }
      if (!list.length) wrap.innerHTML = `<p class="muted-note">${key === "hareshbreak" ? "Abhi koi Stage 2 stock previous year high ke upar nahi hai — scan pura hone par yahan HARESH BREAK active stock aayenge." : key === "weeklybase" ? "Abhi koi Weekly Base setup criteria par nahi hai — scan pura hone par yahan asli weekly base wale stock aayenge." : key === "ipobase" ? "Abhi koi IPO base setup criteria par nahi hai — scan pura hone par yahan sahi IPO stocks aayenge." : key === "fiibadha" ? "FII data load ho raha hai — thodi der mein yahan FII badhe stocks aayenge." : "Is filter mein abhi koi stock nahi hai."}</p>`;
    };
    // v193 simple: main 6 chip, baki "Aur" ke andar.
    const MAIN_CHIPS = ["all", "top20", "vcptight", "weeklybase", "mothertight", "hareshbreak", "fiibadha"];
    const chipHtml = ([k, label, fn]) =>
      `<button type="button" data-filter="${k}" class="chip-btn" ${!hasMinervini && k !== "all" && k !== "ipobase" && k !== "fiibadha" ? "disabled style=\"opacity:.45;\"" : ""}>${label} · ${k === "top20" ? Math.min(20, stocks.filter(fn).length) : stocks.filter(fn).length}</button>`;
    const showAllChips = state._stage2AllChips || MAIN_CHIPS.includes(state.stage2Filter || "all") === false;
    chipBar.innerHTML = filters.filter(([k]) => showAllChips || MAIN_CHIPS.includes(k)).map(chipHtml).join("")
      + (showAllChips ? "" : `<button type="button" data-more-chips="1" class="chip-btn">Aur ▾</button>`);
    chipBar.querySelectorAll("button[data-filter]").forEach((b) => b.addEventListener("click", () => applyFilter(b.dataset.filter)));
    chipBar.querySelector("[data-more-chips]")?.addEventListener("click", () => {
      state._stage2AllChips = true; paintStage2(stage2BaseStocks, stage2BaseLabel, { restore: true });
    });
    applyFilter(state.stage2Filter || "all");
  }

  // v193 chart+Verdict pehle, baki card band — tap se khulta hai
  ["fivePillarCard", "bullopediaAnalysisCard"].forEach((id) => {
    document.getElementById(id)?.addEventListener("click", (e) => e.currentTarget.classList.toggle("bp-open"));
  });
  document.getElementById("toggleStage2Btn")?.addEventListener("click", (e) => {
    const list = document.getElementById("stage2List");
    const filters = document.getElementById("stage2Filters");
    const more = document.getElementById("stage2MoreBtn");
    const hide = list.style.display !== "none";
    list.style.display = hide ? "none" : "";
    if (filters) filters.style.display = hide ? "none" : "flex";
    if (more) more.style.display = hide ? "none" : "";
    e.currentTarget.textContent = hide ? "Show" : "Hide";
    try { localStorage.setItem("bullopediaStage2Hidden", hide ? "1" : "0"); } catch {}
  });
  if (localStorage.getItem("bullopediaStage2Hidden") === "1") {
    document.getElementById("toggleStage2Btn")?.click();
  }


  // Hide/Show for every home section, state saved
  ["bullopediaIntelligencePanel"].forEach((id) => {
    const section = document.getElementById(id);
    const header = section?.querySelector(".card-header");
    if (!section || !header || header.querySelector("[data-hide-toggle]")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip-btn";
    btn.dataset.hideToggle = id;
    btn.textContent = "Hide";
    header.appendChild(btn);
    const apply = (hide) => {
      [...section.children].forEach((child) => {
        if (child !== header) child.style.display = hide ? "none" : "";
      });
      btn.textContent = hide ? "Show" : "Hide";
      try { localStorage.setItem("bullopediaHide_" + id, hide ? "1" : "0"); } catch {}
    };
    btn.addEventListener("click", () => apply(btn.textContent === "Hide"));
    if (localStorage.getItem("bullopediaHide_" + id) === "1") apply(true);
  });

  async function renderStage2() {
    if (stage2Loaded) return;
    stage2Loaded = true;
    try {
      const res = await fetch("./stage2.json", { cache: "no-cache" });
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      paintStage2(data.stocks || [], "Chartink scanner ke stocks · " + (data.updated || "") + " · tap = chart khulega");
    } catch {}
  }

  // Bullopedia Stage 2 = Haresh's Chartink "Combined Winners" criteria,
  // recomputed on every scan (intraday bars included in market hours):
  // A1: close/close(22d ago) > 1.2 | A2: close/close(66d ago) >= 1.3 |
  // B: mcap >= 1000cr, close > 0.75 x 252d high, above 50 SMA.
  // All: above 200 SMA and close x 20d avg volume > 10 crore.
  async function computeStage2FromRadar() {
    const results = (state.radarResults || []).filter((r) => Array.isArray(r._bars) && r._bars.length >= 200);
    if (results.length < 1000) return;
    applyRsPercentile(state.radarResults);
    const mcap = new Map();
    try {
      const symbols = results.map((r) => r.metaExtra?.symbol || r.symbol);
      for (let i = 0; i < symbols.length; i += 500) {
        const chunk = symbols.slice(i, i + 500);
        const tickerToSymbol = new Map(chunk.map((s) => [tradingViewTicker(s), s]).filter(([t]) => t));
        const res = await fetch("https://scanner.tradingview.com/india/scan", {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=UTF-8" },
          body: JSON.stringify({
            symbols: { tickers: [...tickerToSymbol.keys()], query: { types: [] } },
            columns: ["market_cap_basic"]
          })
        });
        if (!res.ok) continue;
        const json = await res.json();
        for (const row of json?.data || []) {
          const sym = tickerToSymbol.get(row.s);
          if (sym && Number.isFinite(Number(row.d?.[0]))) mcap.set(sym, Number(row.d[0]));
        }
      }
    } catch {}
    const sma = (arr, k) => arr.slice(-k).reduce((a, b) => a + b, 0) / k;
    const out = [];
    state.stage2Analysis = new Map();
    for (const r of results) {
      const bars = r._bars;
      const closes = bars.map((b) => b.close);
      const highs = bars.map((b) => b.high);
      const vols = bars.map((b) => b.volume || 0);
      const n = closes.length;
      const close = closes[n - 1];
      if (!(close > 0)) continue;
      const liquid = close * sma(vols, 20) > 1e8;
      const above200 = close > sma(closes, 200);
      if (!liquid || !above200) continue;
      const a1 = n > 22 && close / closes[n - 23] > 1.2;
      const a2 = n > 66 && close / closes[n - 67] >= 1.3;
      const sym = r.metaExtra?.symbol || r.symbol;
      const capCr = (mcap.get(sym) || 0) / 1e7;
      const b = capCr >= 1000 && close > 0.75 * Math.max(...highs.slice(-253, -1)) && close > sma(closes, 50);
      if (!(a1 || a2 || b)) continue;
      state.stage2Analysis.set(String(sym).replace(/\.NS$/, ""), r);
      const prev = closes[n - 2] || close;
      const mtFound = detectMotherTight(bars);
      // v175 Weekly Base scanner: asli weekly bars se lamba tight base.
      const wbFound = window.MinerviniEngine?.toWeeklyBars
        ? detectLatestWeeklyBase(window.MinerviniEngine.toWeeklyBars(bars)) : null;
      // v199 HARESH BREAK: previous calendar year (IST current year - 1)
      // ka high asli bars se; Stage 2 + price uske upar = active.
      // Saal badle toh rule khud shift, koi hardcode saal nahi.
      const hbYear = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", year: "numeric" }).format(new Date())) - 1;
      const hbPrevHighs = bars.filter((b) => String(b.time || "").startsWith(String(hbYear))).map((b) => b.high).filter((h) => h > 0);
      const hbPrev = hbPrevHighs.length ? Math.max(...hbPrevHighs) : null;
      const hbActive = r.stage?.code === 2 && hbPrev != null && close > hbPrev;
      out.push({
        s: String(sym).replace(/\.NS$/, ""),
        n: r.metaExtra?.name || "",
        c: Math.round(close * 100) / 100,
        p: Math.round(((close / prev) - 1) * 10000) / 100,
        tt: r.passedCount ?? null,
        rs: r.rs?.rsScore ?? null,
        vcp: !!r.vcp?.detected,
        dist: r.distFromPivotPct != null ? Math.round(r.distFromPivotPct * 10) / 10 : null,
        vol: r.indicators?.current?.volRatio != null ? Math.round(r.indicators.current.volRatio * 100) / 100 : null,
        stage: r.stage?.code ?? null,
        base: r.baseCount?.number ?? null,
        pocket: r.indicators?.current?.pocketPivots ?? 0,
        buy: !!r.buySell?.buy?.allowed,
        mt: !!(mtFound?.fresh && (r.passedCount ?? 0) >= 6),
        mtScore: mtFound ? mtFound.score : null,
        mtStatus: mtFound ? mtFound.status : null,
        mtAge: mtFound ? mtFound.breakoutAge : null,
        mtDist: mtFound ? Math.round(mtFound.distToTriggerPct * 10) / 10 : null,
        mtEntry: mtFound ? Math.round(mtFound.entry * 100) / 100 : null,
        mtStop: mtFound ? Math.round(mtFound.stop * 100) / 100 : null,
        mtRisk: mtFound ? Math.round(mtFound.riskPct * 10) / 10 : null,
        tight: !!(r.vcp?.detected && r.vcp?.isRightTight && (r.vcp?.last5RangePct ?? 99) <= 6.5 && (r.vcp?.technicalRiskPct ?? r.vcp?.riskPct ?? 99) <= 8),
        wb: !!wbFound,
        wbStatus: wbFound ? wbFound.status : null,
        wbWeeks: wbFound ? wbFound.weeks : null,
        wbLo: wbFound ? Math.round(wbFound.lo) : null,
        wbHi: wbFound ? Math.round(wbFound.hi) : null,
        wbDist: wbFound ? Math.round(wbFound.distPct * 10) / 10 : null,
        wbRange: wbFound ? Math.round(wbFound.rangePct * 10) / 10 : null,
        wbScore: wbFound ? Math.round(wbFound.score) : null,
        hb: hbActive,
        hbPrev: hbPrev != null ? Math.round(hbPrev * 100) / 100 : null,
        hbPct: hbActive ? Math.round(((close / hbPrev) - 1) * 10000) / 100 : null,
        hbYear,
        range5: r.vcp?.last5RangePct != null ? Math.round(r.vcp.last5RangePct * 10) / 10 : null,
        entry: r.vcp?.pivotPrice ? Math.round(r.vcp.pivotPrice * 100) / 100 : null,
        sl: r.vcp?.stopLoss ? Math.round(r.vcp.stopLoss * 100) / 100 : null,
        _barDate: bars[n - 1].time,
        score: Math.round(((r.passedCount || 0) * 10 + (r.rs?.rsScore || 0)
          + (r.vcp?.detected ? 15 : 0) + (mtFound?.fresh ? 12 : 0)
          + ((r.vcp?.detected && r.vcp?.isRightTight && (r.vcp?.last5RangePct ?? 99) <= 6.5) ? 25 : 0)
          - Math.abs(r.distFromPivotPct ?? 10) * 2
          + ((state.sectorScoreMap?.get(extractSectorName(r)) || 0) / 2)) * 10) / 10
      });
    }
    // Day % from NSE official snapshot, TradingView fallback
    // (shard prev-close can be stale after corporate actions)
    try {
      const quotes = nseLiveQuotes(out.map((s) => s.s + ".NS"));
      const missing = out.map((s) => s.s + ".NS").filter((sym) => !quotes.has(sym));
      if (missing.length) {
        (await fetchTradingViewQuotes(missing)).forEach((q, sym) => quotes.set(sym, q));
      }
      for (const s of out) {
        const q = quotes.get(s.s + ".NS");
        if (q && q.changePct != null && (!q.sessionDate || q.sessionDate >= s._barDate)) { s.p = Math.round(q.changePct * 100) / 100; s.c = q.price; }
      }
    } catch {}
    for (const s of out) delete s._barDate;
    out.sort((x, y) => y.p - x.p);
    if (out.length) {
      const when = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date());
      paintStage2(out, "Chartink criteria · refresh " + when + " IST · tap = chart khulega");
    }
  }


  // ---- IPO Base filter (v164, Stage 2 ke andar) ----
  // Recent IPO (listing ~18 mahine ke andar) jo primary base bana rahe
  // hain: Stage 2 IPO structure, high ke paas, tight base, liquid.
  // Stage 2 list 200-bar maangti hai isliye naye IPO wahan chhoot jaate
  // the — ye section unhi ke liye hai. Extra: shard mein na hone wale
  // naye IPO bhi scan mein bahar se laaye jaate hain (neeche scan wala
  // hissa), aur young-bar stocks bhi yahan ginne jaate hain chahe
  // universe flag purana ho.
  let ipoBasePaintedSig = "";
  function ipoBaseCandidates(results) {
    const out = [];
    for (const r of results || []) {
      const bars = r._bars || [];
      const n = bars.length;
      if (n < 5 || !r.lastBar || !(r.lastBar.close > 0)) continue; // v170: naye IPO ke bars kam hote hain
      const meta = r.metaExtra || {};
      const listingAgeDays = meta.listingDate
        ? (Date.parse(bars[n - 1].time) - Date.parse(meta.listingDate)) / 864e5 : null;
      // v163 fix: shard mein HAR stock ke max ~340 bars hote hain, isliye
      // bars ki ginti / isIpoMode (200 SMA na hona) IPO ka saboot nahi hai —
      // usse purane stocks bhi IPO Base mein aa rahe the (galat data).
      // Sirf asli listing date se recent IPO (550 din ke andar) hi chalega.
      const isIpo = listingAgeDays != null && isFinite(listingAgeDays)
        && listingAgeDays >= 0 && listingAgeDays <= 550;
      if (!isIpo) continue;
      const close = r.lastBar.close;
      const cur = r.indicators?.current || {};
      const rs = r.rs?.rsScore ?? null;
      if (rs == null || rs < 65) continue; // RS na ho toh IPO base pakka nahi
      if ((cur.pctBelowHigh52 ?? 99) > 25) continue;
      if (cur.ema20 != null && close < cur.ema20) continue;
      if (cur.sma50 != null && close < cur.sma50) continue;
      if ((cur.ext50Pct ?? 0) > 22) continue;
      // Liquidity: 20 din ka average turnover kam se kam ₹2 crore.
      const vols = bars.slice(-20).map((b) => b.volume || 0);
      const turnoverCr = close * (vols.reduce((a, b) => a + b, 0) / Math.max(1, vols.length)) / 1e7;
      if (turnoverCr < 2) continue;
      // Tight base: VCP ya aakhri 5/10 din ki range chhoti.
      const rangePct = (k) => {
        const s = bars.slice(-k);
        const hi = Math.max(...s.map((b) => b.high));
        const lo = Math.min(...s.map((b) => b.low));
        return lo > 0 ? ((hi - lo) / lo) * 100 : 99;
      };
      const range5 = r.vcp?.last5RangePct ?? rangePct(5);
      const range10 = rangePct(10);
      const tight = Boolean(r.vcp?.detected) || range5 <= 8 || range10 <= 12;
      if (!tight) continue;
      const stage2 = r.stage?.code === 2;
      const building = !stage2 && r.stage?.code === 1
        && (cur.pctBelowHigh52 ?? 99) <= 20 && range10 <= 12;
      if (!stage2 && !building) continue;
      // Entry pivot: VCP pivot, warna 20-din high. Stop: VCP stop,
      // warna 10-din low, Minervini 8% cap ke andar.
      const pivot = r.vcp?.pivotPrice > 0 ? r.vcp.pivotPrice
        : Math.max(...bars.slice(-20).map((b) => b.high));
      const rawStop = r.vcp?.stopLoss > 0 && r.vcp.stopLoss < pivot ? r.vcp.stopLoss
        : Math.min(...bars.slice(-10).map((b) => b.low));
      const stop = Math.max(rawStop, pivot * 0.92);
      const dist = ((close - pivot) / pivot) * 100;
      if (dist > 5 || dist < -12) continue; // extended ya base se bahut neeche
      const volRatio = cur.volRatio ?? null;
      const status = dist >= 0 && (volRatio ?? 0) >= 1.35 ? "Breakout"
        : dist >= -5 ? "Ready" : "Ban raha hai";
      out.push({
        s: String(r.symbol || "").replace(/\.NS$/, ""),
        n: meta.name || r.name || "",
        c: Math.round(close * 100) / 100,
        p: Math.round((r.changePct || 0) * 100) / 100,
        rs, days: Math.round(listingAgeDays),
        listing: meta.listingDate || "",
        status,
        entry: Math.round(pivot * 100) / 100,
        stop: Math.round(stop * 100) / 100,
        risk: Math.round(((pivot - stop) / pivot) * 1000) / 10,
        dist: Math.round(dist * 10) / 10,
        range10: Math.round(range10 * 10) / 10,
        turnoverCr: Math.round(turnoverCr * 10) / 10,
        vcp: Boolean(r.vcp?.detected)
      });
    }
    const rank = (x) => x.status === "Breakout" ? 0 : x.status === "Ready" ? 1 : 2;
    out.sort((a, b) => rank(a) - rank(b) || (b.rs ?? 0) - (a.rs ?? 0)
      || a.range10 - b.range10 || b.turnoverCr - a.turnoverCr);
    return out;
  }

  // v164: IPO Base ab alag section nahi hai — candidates Stage 2 list
  // mein merge hote hain aur "IPO Base" filter chip se dikhte hain.
  // Tap par wahi Stage 2 wala pura chart/analysis neeche khulta hai.
  function paintIpoBase(stocks, label, opts = {}) {
    ipoBaseStocks = Array.isArray(stocks) ? stocks : [];
    if (!opts.restore) {
      try { localStorage.setItem("bullopediaIpoBaseCacheV2", JSON.stringify({ stocks: ipoBaseStocks.slice(0, 120), label })); } catch {}
    }
    // Stage 2 list pehle se paint hai toh IPO chip/count turant refresh
    // karo; nahi hai toh agla paintStage2 khud merge kar lega.
    if (stage2BaseStocks.length) paintStage2(stage2BaseStocks, stage2BaseLabel, { restore: true });
  }

  function computeIpoBaseFromRadar() {
    applyRsPercentile(state.radarResults);
    const results = state.radarResults || [];
    if (results.length < 100) return;
    const sig = results.length + "|" + state.radarScanStatus + "|" + (state.nseLive?.updatedAt || "");
    if (sig === ipoBasePaintedSig) return;
    ipoBasePaintedSig = sig;
    const stocks = ipoBaseCandidates(results);
    const when = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date());
    paintIpoBase(stocks, "Recent IPO · primary base · Stage 2 structure · refresh " + when + " IST · tap = chart khulega");
  }

  try {
    localStorage.removeItem("bullopediaIpoBaseCache"); // v162 ki galat list saaf
    localStorage.removeItem("bullopediaIpoBaseHidden"); // v164: alag section gaya
    const ipoCache = JSON.parse(localStorage.getItem("bullopediaIpoBaseCacheV2") || "null");
    if (ipoCache?.stocks?.length) ipoBaseStocks = ipoCache.stocks;
  } catch {}

  function renderStrongSectors(sectors) {
    const wrap = document.getElementById("strongSectorsList");
    if (!wrap) return;
    const top = (sectors || []).filter((s) => s._count >= 8).slice(0, 6);
    if (!top.length) {
      wrap.innerHTML = `<p class="muted-note">Scan chal raha hai — strong sectors yahan khud aa jayenge.</p>`;
      return;
    }
    const quadAll = (sectors || []).filter((s) => s._count >= 8 && s._rs3mNum != null);
    // 22 bubble ek quadrant me ghus jaate the — map par top 12 sector
    // (score se) + LEADING hamesha, baki neeche list me hain hi.
    const quadSectors = quadAll.slice(0, 12);
    for (const s of quadAll) if (s.quadrant === "LEADING" && !quadSectors.includes(s)) quadSectors.push(s);
    // v173: fixed scale par saare bubble left chipak rahe the. Ab scale
    // asli range se banta hai (zero hamesha beech me), bubble chhote hain
    // aur overlap hatane ke liye halka dhakka lagta hai — quadrant ki
    // side kabhi nahi badalti, naam pura padha jata hai.
    const quadShort = (name) => {
      const map = { "Fast Moving Consumer Goods": "FMCG", "Information Technology": "IT", "Automobile and Auto Components": "Auto", "Consumer Services": "Cons Svc", "Consumer Durables": "Cons Dur", "Oil Gas & Consumable Fuels": "Oil & Gas", "Media Entertainment & Publication": "Media", "Financial Services": "Finance", "Capital Goods": "Cap Goods", "Construction Materials": "Constr Mat", "Construction": "Constr", "Telecommunication": "Telecom", "Metals & Mining": "Metals", "Healthcare": "Health", "Textiles": "Textiles", "Realty": "Realty", "Defence": "Defence", "Pharma": "Pharma", "Hospitals": "Hospitals & Diagnostics", "Railways": "Railways", "PSU Banks": "PSU Banks", "Power": "Power", "Chemicals": "Chemicals", "Services": "Services", "Utilities": "Utilities" };
      return map[name] || String(name || "").split(/\s+/).slice(0, 2).join(" ").slice(0, 11);
    };
    const maxNeg = Math.max(4, ...quadSectors.map((s) => Math.max(0, -s._rs3mNum)));
    const maxPos = Math.max(2, ...quadSectors.map((s) => Math.max(0, s._rs3mNum)));
    const maxUp = Math.max(3, ...quadSectors.map((s) => Math.max(0, s._accel || 0)));
    const maxDown = Math.max(2, ...quadSectors.map((s) => Math.max(0, -(s._accel || 0))));
    const pts = quadSectors.map((s) => ({
      s,
      label: quadShort(s._baseName),
      x0: s._rs3mNum >= 0 ? 50 + (s._rs3mNum / maxPos) * 40 : 50 - (-s._rs3mNum / maxNeg) * 40,
      y0: (s._accel || 0) >= 0 ? 50 - ((s._accel || 0) / maxUp) * 38 : 50 + (-(s._accel || 0) / maxDown) * 38,
    }));
    pts.forEach((p) => { p.x = p.x0; p.y = p.y0; });
    for (let iter = 0; iter < 300; iter++) {
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const a = pts[i], b = pts[j];
          const needX = (a.label.length + b.label.length) * 0.85 + 3;
          const dx = b.x - a.x, dy = b.y - a.y;
          if (Math.abs(dx) < needX && Math.abs(dy) < 8.5) {
            const overlapY = 8.5 - Math.abs(dy);
            const overlapX = needX - Math.abs(dx);
            if (overlapX < overlapY * 1.6) {
              const dirX = dx >= 0 ? 1 : -1;
              a.x -= (overlapX / 2) * dirX; b.x += (overlapX / 2) * dirX;
            } else {
              const dir = dy >= 0 ? 1 : -1;
              a.y -= (overlapY / 2) * dir; b.y += (overlapY / 2) * dir;
            }
          }
        }
      }
      for (const p of pts) {
        const half = p.label.length * 0.85 + 1.5;
        p.x = Math.max(half, Math.min(100 - half, p.x));
        p.y = Math.max(6, Math.min(94, p.y));
        if (p.s._rs3mNum < 0) p.x = Math.min(p.x, 49);
        if (p.s._rs3mNum > 0) p.x = Math.max(p.x, 51);
        if ((p.s._accel || 0) > 0) p.y = Math.min(p.y, 48);
        if ((p.s._accel || 0) < 0) p.y = Math.max(p.y, 52);
        p.x += (p.x0 - p.x) * 0.02;
        p.y += (p.y0 - p.y) * 0.02;
      }
    }
    const dot = (p) => {
      const s = p.s;
      const color = s.quadrant === "LEADING" ? "#34d399" : s.quadrant === "IMPROVING" ? "#38bdf8" : s.quadrant === "WEAKENING" ? "#fb923c" : "#f87171";
      return `<button type="button" class="quad-dot" data-strong-sector="${escapeHtml(s._baseName)}" title="${escapeHtml(s._baseName)} · ${s.quadrant} · Score ${s._scoreNum}${s._badla ? ` · kal ${s._prevScore} → aaj ${s._scoreNum}` : ""}" style="left:${p.x.toFixed(1)}%;top:${p.y.toFixed(1)}%;background:${color};">${p.label}</button>`;
    };
    const asOfText = quadSectors[0]?._asOf
      ? new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(quadSectors[0]._asOf + "T00:00:00Z"))
      : "";
    const quadHtml = `
      <div class="sector-quad">
        <span class="quad-label quad-tl">IMPROVING</span>
        <span class="quad-label quad-tr">LEADING</span>
        <span class="quad-label quad-bl">LAGGING</span>
        <span class="quad-label quad-br">WEAKENING</span>
        ${pts.map(dot).join("")}
      </div>
      <p class="muted-note" style="margin:6px 0 4px;">Map par top sector hain, baki neeche list me. Dot tap karo — stocks khulenge. Right = Nifty se strong, upar = momentum badh raha.${asOfText ? ` Sector data · ${asOfText} tak.` : ""}</p>`;
    wrap.innerHTML = quadHtml + top.map((s, i) => `
      <button type="button" class="sector-row" data-strong-sector="${escapeHtml(s._baseName)}">
        <span class="elite-rank">${i + 1}</span>
        <span class="elite-main">
          <span class="elite-sym">${escapeHtml(s._baseName)}${s._badla ? " 🔥▲" : ""}</span>
          <span class="elite-sub">${s._count} stocks · ${s._pct20 ?? "--"}% above 20 EMA · ${s._pctNear52 ?? "--"}% near 52W high · Breakouts ${s._breakouts} vs breakdowns ${s._breakdowns}</span>
          <span class="sector-bar"><span style="width:${s._scoreNum}%"></span></span>
        </span>
        <span class="sector-score">${s._scoreNum}</span>
      </button>`).join("");
    wrap.querySelectorAll("[data-strong-sector]").forEach((row) => {
      row.addEventListener("click", () => {
        window.dispatchEvent(new CustomEvent("bullopedia:openSector", { detail: { sector: row.dataset.strongSector } }));
        document.getElementById("bullopediaIntelligencePanel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }



  function renderSectorHeatmap(sectors) {
    const wrap = document.getElementById("sectorHeatmap");
    const grid = document.getElementById("heatmapGrid");
    if (!wrap || !grid) return;
    const list = (sectors || []).filter((s) => s._count >= 8).slice(0, 24);
    if (list.length < 4) { wrap.hidden = true; return; }
    const short = (name) => {
      const map = { "Fast Moving Consumer Goods": "FMCG", "Information Technology": "IT", "Automobile and Auto Components": "Auto", "Consumer Services": "Cons Svc", "Consumer Durables": "Cons Dur", "Oil Gas & Consumable Fuels": "Oil & Gas", "Media Entertainment & Publication": "Media", "Financial Services": "Finance", "Capital Goods": "Cap Goods", "Construction Materials": "Constr Mat", "Construction": "Constr", "Telecommunication": "Telecom", "Metals & Mining": "Metals", "Healthcare": "Health" };
      return map[name] || String(name || "").split(/\s+/).slice(0, 2).join(" ").slice(0, 12);
    };
    const heat = (score) => score >= 55 ? "hot" : score >= 45 ? "warm" : score >= 35 ? "cool" : "cold";
    grid.innerHTML = list.map((s) => `
      <button type="button" class="heat-tile heat-${heat(s._scoreNum)}" data-heat-sector="${escapeHtml(s._baseName)}" title="${escapeHtml(s._baseName)} · ${s.quadrant} · Score ${s._scoreNum}${s._badla ? ` · kal ${s._prevScore} → aaj ${s._scoreNum}` : ""}">
        <span class="heat-name">${escapeHtml(short(s._baseName))}${s._badla ? " 🔥▲" : ""}</span>
        <span class="heat-meta">${s._badla ? `kal ${s._prevScore} → aaj ${s._scoreNum}` : `${s._scoreNum}${s.rs3m ? " · RS " + s.rs3m : ""}`}</span>
      </button>`).join("") +
      (list.some((s) => s._badla)
        ? `<p class="muted-note" style="grid-column:1/-1;margin:4px 0 0;">🔥▲ = kal thanda, aaj garam</p>`
        : "");
    wrap.hidden = false;
    if (typeof updateHeatmapSourceLabel === "function") updateHeatmapSourceLabel();
    if (list[0]) state._topSector = { name: list[0]._baseName, score: list[0]._scoreNum, rs: list[0].rs3m || "" };
    updateMarketRegimeTiles();
    scheduleInstantSave(captureInstantDom(true));
    grid.querySelectorAll("[data-heat-sector]").forEach((tile) => {
      tile.addEventListener("click", () => {
        window.dispatchEvent(new CustomEvent("bullopedia:openSector", { detail: { sector: tile.dataset.heatSector } }));
        document.getElementById("bullopediaIntelligencePanel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  // v151: ye sabse bhari function hai (2618 rows + sectors + heatmap +
  // Stage2). Pehle har stock open/live/scan tick par seedha chalta tha aur
  // phone hang hota tha. Ab calls coalesce hokar idle mein ek baar, aur
  // data waisa hi ho toh dobara bilkul nahi.
  let syncIntelQueued = false;
  let syncIntelSig = "";
  function syncBullopediaIntelligence(force = false) {
    if (syncIntelQueued && !force) return;
    syncIntelQueued = true;
    const run = () => {
      syncIntelQueued = false;
      const sig = [state.radarResults?.length || 0, Math.floor((state.radarScannedCount || 0) / 250),
        state.radarScanStatus, state.symbol, state.analysis?.lastBar?.close || "",
        state.heatmapSourceText || "", state.nseLive?.updatedAt || ""].join("|");
      if (!force && sig === syncIntelSig && state.radarResults?.length) return;
      syncIntelSig = sig;
      syncBullopediaIntelligenceNow();
    };
    if (force) { syncIntelQueued = false; run(); return; }
    if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 1200 });
    else setTimeout(run, 60);
  }
  function syncBullopediaIntelligenceNow() {
    renderMarketGate();
    if (!window.BullopediaIntelligence || typeof window.BullopediaIntelligence.setData !== "function") return;
    const niftyAll = state.nifty10yBars || state.niftyDailyBars;
    const sectors = buildSectorsFromRadar(state.radarResults, niftyAll);
    state.sectorScoreMap = new Map(sectors.map((s) => [s._baseName, s._scoreNum]));
    state.heatmapSourceText = dataSourceLabel(); // v152: hamesha date/time/source, purana label chipka nahi rahega
    renderStrongSectors(sectors);
    renderSectorHeatmap(sectors);
    renderMarketBreadth();
    renderStage2();
    computeIpoBaseFromRadar();
    const sectorRankMap = new Map(sectors.map((s) => [s._baseName, s.rank]));

    const rows = [];
    const seen = new Set();

    for (const r of state.radarResults) {
      const row = toBullopediaRow(r, r._bars || [], r.metaExtra || {}, sectorRankMap);
      if (!seen.has(row.symbol)) {
        seen.add(row.symbol);
        rows.push(row);
      }
    }

    if (state.analysis && state.dailyBars.length) {
      const localMatch = (window.NSE_STOCKS || []).find((s) => s.symbol === state.symbol);
      const curRow = toBullopediaRow(
        state.analysis,
        state.dailyBars,
        {
          sector: localMatch?.sector || state.stockMeta.sector,
          capSegment: localMatch?.capSegment
        },
        sectorRankMap
      );
      if (!seen.has(curRow.symbol)) {
        rows.unshift(curRow);
      }
    }

    window.BullopediaIntelligence.setData({
      stocks: rows,
      sectors,
      regime: buildRegimeSnapshot(),
      buyCandidates: buildLimitedMinerviniBuyList(state.radarResults, sectors)
    });
  }

  // Bullopedia 5-Pillar pre-breakout score: Linear Base, Smooth Price
  // Action, Healthy Volume, Strong RS, Strong Sector.
  function fivePillarScore(bars, analysis, sectorScore) {
    if (!Array.isArray(bars) || bars.length < 40) return null;
    const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));
    const last = bars[bars.length - 1];
    const base = bars.slice(-30);
    const rangePct = last.close > 0
      ? ((Math.max(...base.map((b) => b.high)) - Math.min(...base.map((b) => b.low))) / last.close) * 100
      : 30;
    const avgRange = base.reduce((sum, b) => sum + (b.close > 0 ? ((b.high - b.low) / b.close) * 100 : 0), 0) / base.length;
    const avgWick = base.reduce((sum, b) => {
      const range = b.high - b.low;
      return sum + (range > 0 ? (range - Math.abs(b.close - b.open)) / range : 0);
    }, 0) / base.length;
    const linear = clamp(115 - rangePct * 2.6 - avgRange * 7 - Math.max(0, avgWick - 0.55) * 90);
    const smooth = computeSmoothnessScore(bars, analysis) ?? 50;
    const vol5 = bars.slice(-5).reduce((sum, b) => sum + (b.volume || 0), 0) / 5;
    const vol20 = bars.slice(-20).reduce((sum, b) => sum + (b.volume || 0), 0) / 20;
    const dryUp = vol20 > 0 ? vol5 / vol20 : 1;
    let upVol = 0;
    let downVol = 0;
    for (let i = bars.length - 30; i < bars.length; i++) {
      if (bars[i].close >= bars[i - 1].close) upVol += bars[i].volume || 0;
      else downVol += bars[i].volume || 0;
    }
    const upShare = upVol + downVol > 0 ? upVol / (upVol + downVol) : 0.5;
    const volume = clamp((dryUp <= 0.8 ? 55 : dryUp <= 1 ? 42 : 25) + upShare * 45 + (analysis?.vcp?.volumeDryUp ? 8 : 0));
    const rs = typeof analysis?.rs?.rsScore === "number" ? analysis.rs.rsScore : 50;
    const sector = typeof sectorScore === "number" ? sectorScore : 50;
    const pillars = [
      { name: "Linear Base", value: linear },
      { name: "Smooth", value: clamp(smooth) },
      { name: "Volume", value: volume },
      { name: "RS", value: clamp(rs) },
      { name: "Sector", value: clamp(sector) }
    ];
    const total = clamp(pillars.reduce((sum, p) => sum + p.value, 0) / pillars.length - (linear < 35 ? 8 : 0));
    return { total, pillars, choppy: linear < 35 };
  }

  function renderFivePillars(a) {
    const wrap = document.getElementById("fivePillarCard");
    if (!wrap) return;
    const sectorName = extractSectorName({ symbol: a?.symbol || state.symbol, metaExtra: { sector: state.stockMeta.sector } });
    const result = fivePillarScore(state.dailyBars, a, state.sectorScoreMap?.get(sectorName));
    if (!result) { wrap.classList.add("hidden"); return; }
    wrap.classList.remove("hidden");
    document.getElementById("pillarTotal").textContent = result.total;
    document.getElementById("pillarVerdict").textContent =
      result.total >= 75 ? "Strong pre-breakout candidate" :
      result.total >= 60 ? "Good structure, watch closely" :
      result.choppy ? "Choppy base — avoid for now" : "Structure not ready yet";
    document.getElementById("pillarBars").innerHTML = result.pillars.map((p) => `
      <div class="pillar-row">
        <span class="pillar-name">${p.name}</span>
        <span class="pillar-bar"><span style="width:${p.value}%"></span></span>
        <span class="pillar-value">${p.value}</span>
      </div>`).join("");
  }

  function renderBullopediaAnalysis(a) {
    const wrap = document.getElementById("bullopediaAnalysisCard");
    if (!wrap || !state.dailyBars.length) return;
    const bars = state.dailyBars;
    const last = bars[bars.length - 1];
    const sectorName = extractSectorName({ symbol: a?.symbol || state.symbol, metaExtra: { sector: state.stockMeta.sector } });
    const pillar = fivePillarScore(bars, a, state.sectorScoreMap?.get(sectorName));
    const setup = detectBullopediaSetupLogic(bars, a, state.patterns);
    const closes = bars.map((b) => b.close);
    const ema20 = calcEmaLast(closes, 20);
    const pivot = Number(a?.vcp?.pivotPrice || 0);
    const zoneTop = bars.length > 260
      ? Math.max(...bars.slice(-252, -5).map((b) => b.high))
      : 0;
    const checks = [
      ["Stage 2 uptrend", Number(a?.stage?.code) === 2],
      ["High RS (80+)", (a?.rs?.rsScore ?? 0) >= 80],
      ["Linear base", (pillar?.pillars[0].value ?? 0) >= 60],
      ["Smooth mover", (pillar?.pillars[1].value ?? 0) >= 60],
      ["Healthy volume", (pillar?.pillars[2].value ?? 0) >= 60],
      ["Strong sector", (pillar?.pillars[4].value ?? 0) >= 55],
      ["Young base (#1/#2)", (a?.baseCount?.number ?? 9) <= 2],
      ["Above 20 EMA", ema20 != null && last.close > ema20],
      ["Near pivot (stalk zone)", pivot > 0 && last.close >= pivot * 0.94 && last.close <= pivot * 1.03]
    ];
    const passed = checks.filter((c) => c[1]).length;
    wrap.classList.remove("hidden");
    document.getElementById("analysisSetup").textContent = setup.setupName.replace(/^\d+\)\s*/, "");
    document.getElementById("analysisLogic").textContent = setup.bullopediaLogic.replace("Bullopedia Logic: ", "");
    document.getElementById("analysisScore").textContent = `${passed}/${checks.length}`;
    document.getElementById("analysisChecklist").innerHTML = checks.map(([label, ok]) =>
      `<span class="check-chip ${ok ? "ok" : "no"}">${ok ? "✓" : "✗"} ${label}</span>`).join("");
    const bits = [];
    if (pivot > 0) bits.push(last.close >= pivot
      ? `Pivot ₹${pivot.toFixed(1)} ke upar hai — volume confirmation dekho`
      : `Trigger: ₹${pivot.toFixed(1)} ke upar breakout`);
    if (zoneTop > last.close && last.close > zoneTop * 0.8) {
      bits.push(`Supply zone ₹${zoneTop.toFixed(1)} (${(((zoneTop - last.close) / last.close) * 100).toFixed(1)}% upar)`);
    }
    document.getElementById("analysisTrigger").textContent = bits.join(" · ");
    // Minervini Sell Rules
    const sma50 = calcSmaLast(closes, 50);
    const ema10 = calcEmaLast(closes, 10);
    const ext50 = sma50 ? ((last.close - sma50) / sma50) * 100 : 0;
    const last5 = bars.slice(-5);
    const bigDown = last5.some((b, i) => i > 0 && ((b.close - last5[i-1].close) / last5[i-1].close) * 100 <= -4);
    const sellChecks = [
      ["20 EMA ke upar (trend safe)", ema20 != null && last.close > ema20],
      ["50 SMA ke upar", sma50 != null && last.close > sma50],
      ["Climax nahi (50 SMA se 25% se kam upar)", ext50 < 25],
      ["Badi girawat wala din nahi (5 din)", !bigDown],
      ["Stage 2 mein hai (3/4 nahi)", Number(a?.stage?.code) === 2]
    ];
    const sellOk = sellChecks.filter((c) => c[1]).length;
    const verdict = sellOk === 5 ? "🟢 HOLD — koi sell signal nahi"
      : sellOk >= 3 ? "🟠 DHYAAN DO — kuch sell signal aa rahe hain"
      : "🔴 SELL / EXIT — Minervini sell rules trigger ho rahe hain";
    const sellEl = document.getElementById("sellRules");
    if (sellEl) sellEl.innerHTML = `<strong>Minervini Sell Rules — ${verdict}</strong><div class="analysis-checklist" style="margin-top:6px;">` +
      sellChecks.map(([label, ok]) => `<span class="check-chip ${ok ? "ok" : "no"}">${ok ? "✓" : "✗"} ${label}</span>`).join("") + "</div>";
  }

  // Bullopedia notes scoring: fresh Stage 2 / young base, high RS, tight
  // VCP or flag/cup, volume dry-up or shakeout, price near the pivot.
  function bullopediaScore(r) {
    if (!r?.buySell?.minerviniQualified) return -1;
    let score = 0;
    score += (r.passedCount || 0) * 4;
    score += Math.min(30, (r.rs?.rsScore || 0) * 0.3);
    if (r.baseCount?.number && r.baseCount.number <= 2) score += 12;
    if (r.vcp?.detected) score += 14;
    if (r.patterns?.primaryType === "flag") score += 10;
    else if (r.patterns?.primaryType === "cup") score += 8;
    if (r.footprints?.vdu) score += 6;
    if (r.footprints?.shakeout) score += 6;
    const pivot = r.vcp?.pivotPrice;
    const close = r.lastBar?.close;
    if (pivot && close) {
      const distPct = ((close - pivot) / pivot) * 100;
      if (distPct >= -5 && distPct <= 3) score += 14;
      else if (distPct > 3 && distPct <= 8) score += 6;
    }
    if (["BUY NOW", "BUY ON VOLUME", "STALK PIVOT"].includes(r.buySell.actionSignal)) score += 10;
    const pillar = fivePillarScore(r._bars, r, state.sectorScoreMap?.get(extractSectorName(r)));
    if (pillar) score += pillar.total * 0.35;
    return score;
  }

  function suggestionPicks() {
    const scored = (state.radarResults || [])
      .map((r) => ({ r, score: bullopediaScore(r) }))
      .filter((x) => x.score > 0 && (x.r.lastBar?.close || 0) * (x.r.lastBar?.volume || 0) >= 5e6)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
    if (scored.length >= 5) {
      return scored.map(({ r }) => ({
        symbol: r.symbol,
        label: r.symbol.replace(".NS", ""),
        title: `Bullopedia pick · RS ${r.rs?.rsScore ?? "--"} · Base #${r.baseCount?.number || 1} · ${r.buySell.actionSignal}`
      }));
    }
    return QUICK_PICKS;
  }

  function renderQuickChips() {
    const picks = suggestionPicks();
    const heroChips = document.getElementById("heroChips");
    if (heroChips) {
      heroChips.innerHTML = "";
      picks.forEach((item) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "hero-chip";
        btn.textContent = item.label;
        if (item.title) btn.title = item.title;
        btn.addEventListener("click", () => {
          const match = (window.NSE_STOCKS || []).find((s) => s.symbol === item.symbol);
          selectStock(match || { symbol: item.symbol, name: item.label, sector: "NSE Equity" });
          document.getElementById("heroStrip")?.scrollIntoView({ behavior: "smooth" });
        });
        heroChips.appendChild(btn);
      });
    }
    if (!quickChips) return;
    quickChips.innerHTML = "";
    picks.forEach((item) => {
      const btn = document.createElement("button");
      btn.className = "chip-btn" + (state.symbol === item.symbol ? " active" : "");
      btn.textContent = item.label;
      if (item.title) btn.title = item.title;
      btn.addEventListener("click", () => {
        const match = (window.NSE_STOCKS || []).find((s) => s.symbol === item.symbol);
        selectStock(match || { symbol: item.symbol, name: item.label, sector: "NSE Equity" });
      });
      quickChips.appendChild(btn);
    });
  }

  function localSearch(query) {
    const q = query.trim().toLowerCase().replace(/\.ns$/, "");
    if (!q) return [];
    const list = window.NSE_STOCKS || [];
    const scored = [];
    for (const s of list) {
      const sym = s.symbol.replace(".NS", "").toLowerCase();
      const name = s.name.toLowerCase();
      let score = 0;
      if (sym === q) score = 100;
      else if (sym.startsWith(q)) score = 80;
      else if (name.startsWith(q)) score = 70;
      else if (sym.includes(q)) score = 50;
      else if (name.includes(q)) score = 40;
      if (score > 0) scored.push({ ...s, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 10);
  }

  async function ensureShardMap() {
    if (state.shardMap) return state.shardMap;
    try {
      const res = await fetch("./data/shard-map.json");
      if (res.ok) {
        state.shardMap = await res.json();
        return state.shardMap;
      }
    } catch {}
    return {};
  }

  async function fetchShard(shardName) {
    if (state.shardCache.has(shardName)) {
      const hit = state.shardCache.get(shardName);
      state.shardCache.delete(shardName); state.shardCache.set(shardName, hit);
      return hit;
    }
    const res = await fetch(`./data/shards/${shardName}`);
    if (!res.ok) throw new Error(`Shard ${shardName} unavailable`);
    const data = await res.json();
    state.shardCache.set(shardName, data);
    // v178 smooth: saare 44 shard (34MB) memory me rakhne se phone chipakta
    // tha. Sirf taaza 6 rakho, baaki browser cache se turant wapas aayenge.
    while (state.shardCache.size > 6) state.shardCache.delete(state.shardCache.keys().next().value);
    return data;
  }

  function compactBarsToParsed(symbol, arr) {
    const bars = arr.map((row) => ({
      time: row[0],
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      adjClose: Number(row[4]),
      volume: Number(row[5] || 0)
    }));
    return { meta: { symbol }, bars };
  }

  async function detectBackendMode() {
    if (state.staticMode !== null) return state.staticMode;
    if (window.location.hostname.endsWith(".github.io")) {
      state.staticMode = true;
    } else {
      try {
        const res = await fetch("/api/health", { cache: "no-store" });
        state.staticMode = !res.ok;
      } catch {
        state.staticMode = true;
      }
    }
    if (state.staticMode) {
      const sp = serverStatus?.querySelector("span:last-child");
      if (sp) sp.textContent = "Market data · near-live";
    }
    renderFeedDiagnostics();
    return state.staticMode;
  }

  async function fetchYahooViaRelay(yahooUrl) {
    const relays = [
      {
        mk: (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
        unwrap: (j) => j
      },
      {
        mk: (u) => `https://api.allorigins.win/get?url=${encodeURIComponent(u)}`,
        unwrap: (j) => (j && typeof j.contents === "string" ? JSON.parse(j.contents) : j)
      }
    ];
    let lastErr = null;
    for (const r of relays) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), YAHOO_RELAY_TIMEOUT_MS);
      try {
        const res = await fetch(r.mk(yahooUrl), { signal: ctrl.signal });
        clearTimeout(timer);
        if (!res.ok) continue;
        const raw = await res.json();
        const json = r.unwrap(raw);
        if (json?.chart || json?.quotes) return json;
      } catch (e) {
        clearTimeout(timer);
        lastErr = e?.name === "AbortError"
          ? new Error(`Yahoo Finance data relay timed out after ${YAHOO_RELAY_TIMEOUT_MS / 1000} seconds.`)
          : e;
      }
    }
    throw lastErr || new Error("Live quote relay busy; try one of the pre-synced NSE Leaders or retry.");
  }

  async function remoteSearch(query) {
    try {
      const isStatic = await detectBackendMode();
      let data;
      if (isStatic) {
        const yUrl = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=15&newsCount=0&enableFuzzyQuery=true&region=IN&lang=en-IN`;
        data = await fetchYahooViaRelay(yUrl);
      } else {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        if (!res.ok) return [];
        data = await res.json();
      }
      const quotes = data?.quotes || [];
      return quotes
        .filter((q) => q.symbol && (q.symbol.endsWith(".NS") || q.exchange === "NSI") && q.quoteType === "EQUITY")
        .map((q) => ({
          symbol: q.symbol.endsWith(".NS") ? q.symbol : `${q.symbol}.NS`,
          name: q.longname || q.shortname || q.symbol,
          sector: q.sector || q.industry || "NSE Equity"
        }));
    } catch {
      return [];
    }
  }

  function renderDropdown(items) {
    if (!searchDropdown) return;
    state.dropdownItems = items;
    state.activeDropdownIdx = -1;
    if (!items.length) {
      searchDropdown.classList.add("hidden");
      searchDropdown.innerHTML = "";
      return;
    }
    searchDropdown.innerHTML = items
      .map(
        (item, idx) => `
      <div class="dropdown-item" data-idx="${idx}">
        <div>
          <span class="dropdown-sym">${escapeHtml(item.symbol.replace(".NS", ""))}</span>
          <span class="dropdown-name">${escapeHtml(item.name)}</span>
        </div>
        <span class="dropdown-sec">${escapeHtml(item.sector || "NSE")}</span>
      </div>`
      )
      .join("");
    searchDropdown.classList.remove("hidden");

    searchDropdown.querySelectorAll(".dropdown-item").forEach((el) => {
      el.addEventListener("click", () => {
        const idx = Number(el.dataset.idx);
        const picked = state.dropdownItems[idx];
        if (picked) selectStock(picked, { scrollToChart: true });
      });
    });
  }

  async function handleSearchInput() {
    if (!searchInput) return;
    const val = searchInput.value.trim();
    if (!val) {
      renderDropdown([]);
      return;
    }
    // Pura NSE universe (2,618 stock) pehle load karo — sirf 173 leader
    // wali list se baaki stock search mein aate hi nahi the.
    await ensureNseUniverse();
    if (searchInput.value.trim() !== val) return;
    const local = localSearch(val);
    renderDropdown(local);
    if (local.length >= 8) return;

    clearTimeout(state.searchDebounce);
    state.searchDebounce = setTimeout(async () => {
      const remote = await remoteSearch(val);
      const merged = [...local];
      const seen = new Set(local.map((x) => x.symbol));
      for (const r of remote) {
        if (!seen.has(r.symbol)) {
          seen.add(r.symbol);
          merged.push(r);
        }
      }
      if (searchInput.value.trim() === val) {
        renderDropdown(merged.slice(0, 12));
      }
    }, 240);
  }

  async function resolveAndAnalyzeQuery(rawQuery) {
    const q = String(rawQuery || "").trim();
    if (!q) return;
    renderDropdown([]);

    await ensureNseUniverse();
    const upper = q.toUpperCase();
    const local = localSearch(q);
    if (local.length && (local[0].symbol.replace(".NS", "") === upper || local[0].score >= 70)) {
      selectStock(local[0], { scrollToChart: true });
      return;
    }

    const remote = await remoteSearch(q);
    if (remote.length) {
      selectStock(remote[0], { scrollToChart: true });
      return;
    }

    if (local.length) {
      selectStock(local[0], { scrollToChart: true });
      return;
    }

    // Galat naam/symbol: nakli chart kholne ke bajaye saaf batao.
    if (searchDropdown) {
      searchDropdown.innerHTML = `<div class="dropdown-item dropdown-empty">Stock nahi mila — naam ya symbol dobara check karo</div>`;
      searchDropdown.classList.remove("hidden");
    }
  }

  function scrollToChartDirect() {
    const chartCard = document.querySelector(".chart-card");
    if (!chartCard) return;
    const topbarH = document.querySelector(".topbar")?.getBoundingClientRect().height || 0;
    const y = chartCard.getBoundingClientRect().top + window.scrollY - topbarH - 8;
    window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
  }

  function selectStock(meta, { scrollToChart = false } = {}) {
    document.body.classList.add("stock-mode");
    showAnalyzerView();
    state.symbol = meta.symbol;
    state.stockMeta = meta;
    scheduleInstantSave({ symbol: meta.symbol });
    state.draftTrendStart = null;
    if (searchInput) searchInput.value = "";
    if (scrollToChart) searchInput?.blur();
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("symbol", meta.symbol.replace(".NS", ""));
      window.history.replaceState({}, "", url.toString());
    } catch {}
    renderDropdown([]);
    renderQuickChips();
    if (scrollToChart) {
      // Search se seedha chart: pehle loading chart par le jao, data aane
      // par upar ke card khulne se chart neeche khisak jata hai, isliye
      // load ke baad ek baar phir chart par set karo.
      requestAnimationFrame(scrollToChartDirect);
      loadAndAnalyze(meta.symbol).finally(() => {
        if (state.symbol === meta.symbol) requestAnimationFrame(scrollToChartDirect);
      });
    } else {
      loadAndAnalyze(meta.symbol);
    }
  }

  async function fetchChartBars(symbol, range = "2y", { refresh = false } = {}) {
    const cleanSym = symbol.trim().toUpperCase();
    const key = `${cleanSym}|${range}`;
    if (!refresh && state.chartMemCache.has(key)) return state.chartMemCache.get(key);

    const isStatic = await detectBackendMode();
    if (isStatic) {
      if (!refresh && cleanSym === "^NSEI") {
        try {
          const snapRes = await fetch(`./data/NSEI.json?t=${Date.now()}`, { cache: "no-store" });
          if (snapRes.ok) {
            const snapJson = await snapRes.json();
            if (snapJson?.chart?.result?.[0]) {
              const parsed = window.MinerviniEngine.parseYahooChart(snapJson);
              // Snapshot purana ho (NSEI.json 16 Dec par atka tha) toh
              // Gate/RS purane Nifty par chalte hain — fresh Yahoo try
              // karo, fail ho toh snapshot hi fallback rahega.
              const snapAge = getNseWeekdaysSince(parsed.bars[parsed.bars.length - 1]?.time);
              if (snapAge != null && snapAge > 2 && !state._niftyBgRefresh) {
                // Chart ko relay ke intezaar mein mat roko: snapshot se
                // turant kholo, fresh Nifty peeche se aakar khud lag jayega.
                state._niftyBgRefresh = true;
                const yUrl = `https://query1.finance.yahoo.com/v8/finance/chart/%5ENSEI?range=${encodeURIComponent(range)}&interval=1d&includePrePost=false`;
                fetchYahooViaRelay(yUrl).then((json) => {
                  const fresh = window.MinerviniEngine.parseYahooChart(json);
                  if (fresh.bars.length > 220) {
                    fresh.dataSource = "Yahoo Finance via public relay";
                    state.chartMemCache.set(key, fresh);
                    state.nifty10yBars = fresh.bars;
                    state.niftyDailyBars = fresh.bars.slice(-520);
                    if (state.analysis && !state.refreshing) runStudySlice();
                    renderFeedDiagnostics();
                    syncBullopediaIntelligence(true); // v173: fresh Nifty par sector quadrant bhi naya bane
                  }
                }).catch(() => {}).finally(() => { state._niftyBgRefresh = false; });
              }
              parsed.dataSource = "GitHub Pages snapshot";
              state.chartMemCache.set(key, parsed);
              return parsed;
            }
          }
        } catch {}
      }

      if (!refresh && (range === "10y" || range === "5y")) {
        try {
          const snapRes = await fetch(`./data/leaders/${encodeURIComponent(cleanSym)}.json`);
          if (snapRes.ok) {
            const snapJson = await snapRes.json();
            if (snapJson?.chart?.result?.[0]) {
              const parsed = window.MinerviniEngine.parseYahooChart(snapJson);
              // Leader files hold the long history but refresh rarely;
              // overlay the daily shard so recent candles are not stale.
              try {
                const sMap = await ensureShardMap();
                const shardName = sMap[cleanSym];
                if (shardName) {
                  const shard = await fetchShard(shardName);
                  if (Array.isArray(shard[cleanSym]) && shard[cleanSym].length) {
                    parsed.bars = mergeLiveBars(
                      parsed.bars,
                      compactBarsToParsed(cleanSym, shard[cleanSym]).bars
                    );
                  }
                }
              } catch {}
              parsed.dataSource = "GitHub Pages snapshot";
              state.chartMemCache.set(key, parsed);
              return parsed;
            }
          }
        } catch {}
      }

      if (!refresh) {
        try {
          const sMap = await ensureShardMap();
          const shardName = sMap[cleanSym];
          if (shardName) {
            const shard = await fetchShard(shardName);
            if (Array.isArray(shard[cleanSym]) && shard[cleanSym].length >= 25) {
              const parsed = compactBarsToParsed(cleanSym, shard[cleanSym]);
              parsed.dataSource = "GitHub Pages cached shard";
              state.chartMemCache.set(key, parsed);
              return parsed;
            }
          }
        } catch {}
      }

      // v169: refresh par fresh fetch fail/insufficient bars de toh
      // saved snapshot/shard fallback lagega — raat ko laal error nahi.
      const trySavedChart = async () => {
        if (cleanSym === "^NSEI") {
          try {
            const snapRes = await fetch(`./data/NSEI.json?t=${Date.now()}`, { cache: "no-store" });
            if (snapRes.ok) {
              const parsed = window.MinerviniEngine.parseYahooChart(await snapRes.json());
              if (parsed.bars.length >= 2) { parsed.dataSource = "GitHub Pages snapshot"; return parsed; }
            }
          } catch {}
        }
        if (range === "10y" || range === "5y") {
          try {
            const snapRes = await fetch(`./data/leaders/${encodeURIComponent(cleanSym)}.json`);
            if (snapRes.ok) {
              const parsed = window.MinerviniEngine.parseYahooChart(await snapRes.json());
              if (parsed.bars.length >= 2) { parsed.dataSource = "GitHub Pages snapshot"; return parsed; }
            }
          } catch {}
        }
        try {
          const sMap = await ensureShardMap();
          const shardName = sMap[cleanSym];
          if (shardName) {
            const shard = await fetchShard(shardName);
            if (Array.isArray(shard[cleanSym]) && shard[cleanSym].length >= 2) {
              const parsed = compactBarsToParsed(cleanSym, shard[cleanSym]);
              parsed.dataSource = "GitHub Pages cached shard";
              return parsed;
            }
          }
        } catch {}
        const cached = state.chartMemCache.get(key);
        return cached?.bars?.length >= 2 ? cached : null;
      };
      try {
      // Naya IPO shard mein nahi hota (GUJVICTORY jaisa) — bahar se
      // daily history laakar chart banao, khaali mat chhodo.
      try {
        const toD = new Date().toISOString().slice(0, 10);
        const fromD = new Date(Date.now() - 550 * 864e5).toISOString().slice(0, 10);
        // v171: tejhq ko bare symbol chaiya (ATOMBERG), .NS ke saath 400 deta hai —
        // isiliye naye IPO (ATOMBERG/TMCINDIA) ka chart nahi khul raha tha.
        const tejSym = cleanSym.replace(/\.(NS|BO)$/i, "");
        const tRes = await fetch(`https://api.tejhq.dev/v1/ohlcv/nse/${encodeURIComponent(tejSym)}?from=${fromD}&to=${toD}`);
        if (tRes.ok) {
          const tJson = await tRes.json();
          const tBars = (tJson?.data || []).map((r) => ({
            time: r.date, open: Number(r.open), high: Number(r.high),
            low: Number(r.low), close: Number(r.close), volume: Number(r.volume || 0)
          })).filter((r) => r.time && isFinite(r.close) && r.close > 0);
          if (tBars.length >= 2) {
            const parsed = { bars: tBars, meta: { symbol: cleanSym }, dataSource: "NSE history (naya IPO fallback)" };
            state.chartMemCache.set(key, parsed);
            return parsed;
          }
        }
      } catch {}

      const enc = encodeURIComponent(cleanSym);
      const cacheBuster = refresh ? `&refresh=${Date.now()}` : "";
      const yUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${enc}?range=${encodeURIComponent(range)}&interval=1d&includePrePost=false&events=div,splits${cacheBuster}`;
      const json = await fetchYahooViaRelay(yUrl);
      const parsed = window.MinerviniEngine.parseYahooChart(json);
      if (!parsed.bars || parsed.bars.length < 2) {
        throw new Error("Insufficient historical bars returned (need at least 2 trading days).");
      }
      parsed.dataSource = "Yahoo Finance via public relay";
      state.chartMemCache.set(key, parsed);
      return parsed;
      } catch (freshErr) {
        const saved = await trySavedChart();
        if (saved) { state.chartMemCache.set(key, saved); return saved; }
        throw freshErr;
      }
    }

    const refreshParam = refresh ? "&refresh=1" : "";
    const res = await fetch(`/api/chart?symbol=${encodeURIComponent(cleanSym)}&range=${encodeURIComponent(range)}&interval=1d${refreshParam}`, {
      cache: refresh ? "no-store" : "default"
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || `Failed to fetch ${symbol}`);
    const parsed = window.MinerviniEngine.parseYahooChart(json);
    parsed.dataSource = "Yahoo Finance via local API";
    state.chartMemCache.set(key, parsed);
    return parsed;
  }

  // ---- Free near-live quote for the selected stock ----
  // Primary source is TradingView's public scanner endpoint, which sends
  // CORS headers and returns the current session OHLCV in one small request.
  // Yahoo intraday bars (via the existing relay / local API) are the
  // fallback and can also fill a few missing daily candles. Neither is a
  // tick feed: we poll every 15 seconds and show the provider's market time.

  function istDateFromEpochSeconds(seconds) {
    const ist = new Date(Number(seconds) * 1000 + 5.5 * 3600 * 1000);
    const yyyy = ist.getUTCFullYear();
    const mm = String(ist.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(ist.getUTCDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  function tradingViewTicker(symbol) {
    const clean = String(symbol || "").trim().toUpperCase();
    if (clean === "^NSEI") return "NSE:NIFTY";
    if (!clean || clean.startsWith("^")) return null;
    // TradingView keeps "&" (M&M) but turns "-" into "_" (BAJAJ_AUTO).
    const base = clean.replace(/\.(NS|BO)$/, "").replace(/-/g, "_");
    return `NSE:${base}`;
  }

  async function fetchTradingViewQuotes(symbols) {
    const tickerToSymbol = new Map();
    for (const symbol of symbols) {
      const ticker = tradingViewTicker(symbol);
      if (ticker) tickerToSymbol.set(ticker, symbol);
    }
    if (!tickerToSymbol.size) return new Map();

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), NEAR_LIVE_TIMEOUT_MS);
    try {
      const res = await fetch("https://scanner.tradingview.com/india/scan", {
        method: "POST",
        signal: ctrl.signal,
        // text/plain keeps this a CORS "simple request": the scanner's
        // preflight response does not allow a JSON content-type header.
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: JSON.stringify({
          symbols: { tickers: [...tickerToSymbol.keys()], query: { types: [] } },
          columns: ["close", "open", "high", "low", "volume", "change", "update_time", "time"]
        })
      });
      if (!res.ok) throw new Error(`TradingView scanner returned ${res.status}`);
      const json = await res.json();
      const quotes = new Map();
      for (const row of json?.data || []) {
        const symbol = tickerToSymbol.get(row.s);
        const [close, open, high, low, volume, changePct, updateTime, barTime] = row.d || [];
        if (!symbol || !Number.isFinite(Number(close)) || Number(close) <= 0) continue;
        const sessionDate = tradingSessionDateFor(Number.isFinite(Number(barTime)) && Number(barTime) > 0
          ? istDateFromEpochSeconds(barTime)
          : istDateFromEpochSeconds(updateTime || Date.now() / 1000));
        const bar = {
          time: sessionDate,
          open: Number.isFinite(Number(open)) ? Number(open) : Number(close),
          high: Number.isFinite(Number(high)) ? Number(high) : Number(close),
          low: Number.isFinite(Number(low)) ? Number(low) : Number(close),
          close: Number(close),
          adjClose: Number(close),
          volume: Number.isFinite(Number(volume)) ? Number(volume) : 0
        };
        quotes.set(symbol, {
          symbol,
          price: bar.close,
          changePct: Number.isFinite(Number(changePct)) ? Number(changePct) : null,
          bars: [bar],
          sessionDate,
          marketTime: Number.isFinite(Number(updateTime)) && Number(updateTime) > 0
            ? new Date(Number(updateTime) * 1000)
            : new Date(),
          fetchedAt: new Date(),
          source: "TradingView near-live"
        });
      }
      return quotes;
    } finally {
      clearTimeout(timer);
    }
  }

  // Official NSE data, fresh-first:
  // 1) data/nse-live.json snapshot (GitHub workflow -> NSE MCP). GitHub's
  //    free schedule often runs late, so a snapshot is only "fresh" in
  //    market hours when it is from today (IST) and <=20 min old.
  // 2) If that snapshot is stale, the browser tries NSE MCP directly.
  //    NSE currently sends duplicate CORS headers, so most browsers block
  //    this; if NSE fixes CORS this starts working with no code change.
  // 3) If direct is blocked, stale NSE prices are NOT used: scanner/Stage 2
  //    prices come fresh from TradingView and are labelled as such.
  const NSE_FRESH_MAX_AGE_MS = 20 * 60 * 1000;
  function nseLiveAgeMs() {
    const t = Date.parse(state.nseLive?.marketTime || state.nseLive?.updatedAt || "");
    return Number.isFinite(t) ? Date.now() - t : Infinity;
  }
  function nseLiveIsFresh() {
    const ageMs = nseLiveAgeMs();
    if (!Number.isFinite(ageMs)) return false;
    // Holiday/weekend wala snapshot aakhri close hai, fresh kabhi nahi.
    const snapIst = istDateFromEpochSeconds(Date.parse(state.nseLive.marketTime || state.nseLive.updatedAt) / 1000);
    if (!isTradingDay(snapIst)) return false;
    if (getIstClock().regularHours) {
      const todayIst = istDateFromEpochSeconds(Date.now() / 1000);
      const dataIst = istDateFromEpochSeconds(Date.parse(state.nseLive.marketTime || state.nseLive.updatedAt) / 1000);
      return dataIst === todayIst && ageMs <= NSE_FRESH_MAX_AGE_MS;
    }
    return ageMs < 4 * 24 * 60 * 60 * 1000;
  }
  // v153 data accuracy: market band/weekend par snapshot "live" nahi hota,
  // par wohi aakhri official close hai. Shard ki aadhi candle (sirf open)
  // par scan chalega toh Stage 2/RS/TT/pivot galat banege — isliye close
  // snapshot scan par hamesha lagega, jab tak woh latest close hai.
  // Purana snapshot nayi shard candle ko overwrite nahi karega: bar sirf
  // same-date par replace ya newer-date par append hota hai (neeche).
  function nseSnapshotUsableForScan() {
    if (!state.nseLive?.quotes || !Object.keys(state.nseLive.quotes).length) return false;
    if (getIstClock().regularHours) return nseLiveIsFresh();
    const ageMs = nseLiveAgeMs();
    return Number.isFinite(ageMs) && ageMs >= -60 * 60 * 1000 && ageMs < 7 * 24 * 60 * 60 * 1000;
  }
  function nseLiveSessionDate() {
    const t = Date.parse(state.nseLive?.marketTime || state.nseLive?.updatedAt || "");
    // v166: 25 Dec holiday snapshot ki candle asal me 24 Dec session ki
    // thi — date ko aakhri trading day par map karo, fake candle nahi.
    return Number.isFinite(t) ? tradingSessionDateFor(istDateFromEpochSeconds(t / 1000)) : "";
  }
  function nseLiveWhenText() {
    const t = new Date(state.nseLive?.marketTime || state.nseLive?.updatedAt || "");
    if (!Number.isFinite(t.getTime())) return "";
    return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(t) + " IST";
  }
  function nseLiveStatusText() {
    if (!state.nseLive?.updatedAt) return "";
    if (nseLiveIsFresh()) return `NSE official fresh · ${nseLiveWhenText()}`;
    if (getIstClock().regularHours) return `NSE official purana · ${nseLiveWhenText()} · fresh price TradingView se`;
    const snapIst = istDateFromEpochSeconds(Date.parse(state.nseLive.marketTime || state.nseLive.updatedAt) / 1000);
    if (!isTradingDay(snapIst)) return `NSE official aakhri close · ${fmtDateStr(nseLiveSessionDate())}`;
    return `NSE official · ${nseLiveWhenText()}`;
  }

  let nseDirectPromise = null;
  let nseDirectLastTry = 0;
  async function nseMcpCall(name, args) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch("https://mcp.nseindia.in/cmmkt/mcp", {
        method: "POST",
        signal: ctrl.signal,
        headers: { "Content-Type": "application/json", "Accept": "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
      });
      if (!res.ok) throw new Error(`NSE MCP ${res.status}`);
      const json = await res.json();
      const text = json?.result?.content?.[0]?.text;
      if (!text) throw new Error("NSE MCP empty");
      return JSON.parse(text);
    } finally { clearTimeout(timer); }
  }
  // Browser-direct NSE official snapshot. One probe call first so a CORS
  // block fails fast instead of firing 36 doomed requests on the phone.
  async function fetchNseDirectIfStale() {
    if (!getIstClock().regularHours || nseLiveIsFresh()) return false;
    if (nseDirectPromise) return nseDirectPromise;
    if (Date.now() - nseDirectLastTry < 10 * 60 * 1000) return false;
    nseDirectLastTry = Date.now();
    nseDirectPromise = (async () => {
      try {
        await nseMcpCall("cm_get_stock_quote", { symbol: "RELIANCE" });
        const quotes = {};
        let marketTime = null;
        const prefixes = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("");
        for (let i = 0; i < prefixes.length; i += 6) {
          const batch = await Promise.all(prefixes.slice(i, i + 6).map((prefix) =>
            nseMcpCall("cm_get_equity_stocks", { limit: 500, symbolFilter: prefix }).catch(() => null)));
          for (const data of batch) {
            if (!data) continue;
            if (data.updatedAt) marketTime = data.updatedAt;
            for (const st of data.stocks || []) {
              if (!st.symbol || !(Number(st.lastTradedPrice) > 0)) continue;
              const r2 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : null);
              quotes[st.symbol] = [r2(st.lastTradedPrice), r2(st.openPrice), r2(st.highPrice), r2(st.lowPrice),
                r2(st.preClosePrice), r2(st.perChange), Math.round(Number(st.volume) || 0)];
            }
          }
        }
        if (Object.keys(quotes).length < 1000) return false;
        state.nseLive = {
          updatedAt: new Date().toISOString(), marketTime,
          source: "NSE MCP direct (official)", count: Object.keys(quotes).length,
          quotes, indices: state.nseLive?.indices || {}
        };
        renderFeedDiagnostics();
        renderMarketBreadth();
        applyNseLiveToRows();
        return nseLiveIsFresh();
      } catch { return false; }
      finally { nseDirectPromise = null; }
    })();
    return nseDirectPromise;
  }


  // v150 Breadth/Heatmap fresh: NSE snapshot stale (>20 min ya aaj ka nahi,
  // market hours mein) ho toh Breadth aur Sector Heatmap fresh TradingView
  // price se bante hain, label ke saath. NSE fresh aate hi wapas NSE official.
  // Breadth sirf display hai — Market Gate ka faisla Minervini Stage 2 se hi.
  function istClockText(date) {
    return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).format(date) + " IST";
  }
  // v152: label mein sirf time nahi, date + market haal bhi — band market
  // mein close wala data live jaisa na lage.
  function istDateTimeText(date) {
    const d = date instanceof Date ? date : new Date(date);
    if (!Number.isFinite(d.getTime())) return "";
    return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(d) + " IST";
  }
  function dataSourceLabel() {
    const clock = getIstClock();
    if (clock.regularHours && nseLiveIsFresh()) return "NSE official fresh · " + istDateTimeText(state.nseLive.marketTime || state.nseLive.updatedAt);
    if (clock.regularHours && tvFreshIsUsable()) return "TradingView fresh · " + istDateTimeText(state.tvFreshAt) + " · NSE purana";
    if (state.nseLive?.updatedAt && !clock.regularHours) return `Market band${clock.holiday ? ` · ${clock.holiday}` : ""} · aakhri close ${fmtDateStr(nseLiveSessionDate())} · NSE official`;
    if (state.nseLive?.updatedAt) return "NSE official purana · " + istDateTimeText(state.nseLive.marketTime || state.nseLive.updatedAt) + " · fresh price TradingView se";
    return clock.regularHours ? "Scanner data · fresh aa raha hai" : "Market band · scanner close data";
  }
  function tvFreshIsUsable() {
    if (!state.tvFreshQuotes || state.tvFreshQuotes.size < 1000) return false;
    if (!getIstClock().regularHours) return false;
    if (Date.now() - state.tvFreshAt > 10 * 60 * 1000) return false;
    const todayIst = istDateFromEpochSeconds(Date.now() / 1000);
    let today = 0;
    for (const q of state.tvFreshQuotes.values()) if (q.sessionDate === todayIst) today++;
    return today >= 1000;
  }
  function updateHeatmapSourceLabel() {
    const el = document.getElementById("heatmapSource");
    if (!el) return;
    if (state.heatmapSourceText) { el.textContent = state.heatmapSourceText; return; }
    el.textContent = "🟢 hara = strong · 🔴 laal = kamzor · tap = stocks";
  }
  // Fresh quote (NSE ya TradingView) radar rows par lagao taaki sector score
  // aaj ke price par bane, purani shard candle par nahi.
  function applyFreshQuotesToRadar(quotes) {
    if (!state.radarResults?.length || !quotes?.size) return false;
    let changed = false;
    for (const r of state.radarResults) {
      const sym = String(r.symbol || "");
      const q = quotes.get(sym) || quotes.get(sym.replace(/\.(NS|BO)$/, ""));
      if (!q || !(q.price > 0)) continue;
      if (Number.isFinite(q.changePct) && r.changePct !== q.changePct) { r.changePct = q.changePct; changed = true; }
      if (r.lastBar && r.lastBar.close !== q.price) { r.lastBar.close = q.price; changed = true; }
      const bars = r._bars;
      if (Array.isArray(bars) && bars.length && q.sessionDate) {
        const last = bars[bars.length - 1];
        if (last.time === q.sessionDate) {
          const nb = q.bars?.[0];
          // Aadhi shard candle ko poori official candle se badlo —
          // open/high/low/close/volume sab, sirf close nahi.
          if (nb && (last.open !== nb.open || last.high !== nb.high || last.low !== nb.low || last.close !== nb.close || (last.volume || 0) !== (nb.volume || 0))) {
            last.open = nb.open; last.high = nb.high; last.low = nb.low;
            last.close = nb.close; last.adjClose = nb.close; last.volume = nb.volume || 0;
            r.lastBar = last; changed = true;
          } else if (!nb && last.close !== q.price) { last.close = q.price; last.high = Math.max(last.high || q.price, q.price); last.low = Math.min(last.low || q.price, q.price); changed = true; }
        } else if (q.sessionDate > last.time && q.bars?.[0] && !sameCandle(last, q.bars[0])) {
          bars.push(q.bars[0]); r.lastBar = q.bars[0]; changed = true;
        }
      }
    }
    return changed;
  }
  function rebuildHeatmapFresh(sourceText) {
    if (!state.radarResults || state.radarResults.length < 100) return false;
    const sectors = buildSectorsFromRadar(state.radarResults, state.nifty10yBars || state.niftyDailyBars);
    if (!sectors.length) return false;
    state.sectorScoreMap = new Map(sectors.map((x) => [x._baseName, x._scoreNum]));
    state.heatmapSourceText = sourceText;
    renderStrongSectors(sectors);
    renderSectorHeatmap(sectors);
    updateHeatmapSourceLabel();
    return true;
  }

  // Market Breadth tile: NSE official fresh ho toh NSE se, stale ho toh
  // fresh TradingView se, warna scanner radar. Source + time saaf dikhta hai.
  function renderMarketBreadth() {
    const el = document.getElementById("marketBreadth");
    if (!el) return;
    let adv = 0, dec = 0, unch = 0, source = "";
    const quotes = state.nseLive?.quotes;
    // Market hours mein purana NSE breadth mat dikhao — woh kal ka hota hai.
    if (quotes && Object.keys(quotes).length > 100 && nseLiveIsFresh()) {
      for (const q of Object.values(quotes)) {
        const pct = Array.isArray(q) ? q[5] : q?.changePct;
        if (!Number.isFinite(pct)) continue;
        if (pct > 0) adv++; else if (pct < 0) dec++; else unch++;
      }
      source = dataSourceLabel();
    } else if (tvFreshIsUsable()) {
      const todayIst = istDateFromEpochSeconds(Date.now() / 1000);
      for (const q of state.tvFreshQuotes.values()) {
        if (q.sessionDate !== todayIst || !Number.isFinite(q.changePct)) continue;
        if (q.changePct > 0) adv++; else if (q.changePct < 0) dec++; else unch++;
      }
      source = dataSourceLabel();
    } else if (state.radarResults?.length > 100) {
      for (const r of state.radarResults) {
        const pct = r.changePct;
        if (!Number.isFinite(pct)) continue;
        if (pct > 0) adv++; else if (pct < 0) dec++; else unch++;
      }
      source = dataSourceLabel();
    }
    const total = adv + dec + unch;
    if (total < 100) { el.hidden = true; return; }
    const breadthSig = adv + "/" + dec + "/" + unch + "/" + source;
    if (state._breadthSig === breadthSig && !el.hidden) return; // v151: same breadth dobara paint/save nahi
    state._breadthSig = breadthSig;
    el.hidden = false;
    const set = (id, v) => { const n = document.getElementById(id); if (n) n.textContent = v; };
    set("breadthAdv", adv.toLocaleString("en-IN"));
    set("breadthDec", dec.toLocaleString("en-IN"));
    set("breadthUnch", unch.toLocaleString("en-IN"));
    set("breadthAD", dec ? (adv / dec).toFixed(2) : "—");
    set("breadthSource", source);
    const bar = (id, n) => { const b = document.getElementById(id); if (b) b.style.width = (n / total * 100).toFixed(1) + "%"; };
    bar("breadthAdvBar", adv); bar("breadthUnchBar", unch); bar("breadthDecBar", dec);
    updateMarketRegimeTiles();
    scheduleInstantSave(captureInstantDom(true));
  }

  // NSE stale hai toh poore universe ka fresh TradingView price lao (scan ka
  // intezaar nahi) aur Breadth + Heatmap usi se fresh rakho. Har 2-min wale
  // fetchNseLive cycle se chalta hai, beech mein throttle hai.
  let tvFreshPromise = null;
  let tvFreshLastTry = 0;
  async function refreshTvBreadthHeatmapIfStale() {
    if (!getIstClock().regularHours || nseLiveIsFresh()) return false;
    if (document.hidden || navigator.connection?.saveData) return false;
    if (tvFreshPromise) return tvFreshPromise;
    if (Date.now() - tvFreshLastTry < 90 * 1000) return false;
    tvFreshLastTry = Date.now();
    tvFreshPromise = (async () => {
      try {
        const universe = await ensureNseUniverse();
        const symbols = (universe.length ? universe : (window.NSE_STOCKS || [])).map((x) => x.symbol).filter(Boolean);
        if (symbols.length < 1000) return false;
        const quotes = new Map();
        for (let i = 0; i < symbols.length; i += 500) {
          const batch = await fetchTradingViewQuotes(symbols.slice(i, i + 500));
          batch.forEach((q, sym) => quotes.set(sym, q));
        }
        const todayIst = istDateFromEpochSeconds(Date.now() / 1000);
        let today = 0;
        for (const q of quotes.values()) if (q.sessionDate === todayIst) today++;
        if (today < 1000) return false;
        state.tvFreshQuotes = quotes;
        state.tvFreshAt = Date.now();
        applyFreshQuotesToRadar(quotes);
        renderMarketBreadth();
        rebuildHeatmapFresh(dataSourceLabel());
        return true;
      } catch { return false; }
      finally { tvFreshPromise = null; }
    })();
    return tvFreshPromise;
  }

  // Naya NSE snapshot aate hi list ke price turant badlo — pura scan
  // (15 min wala) ka intezaar nahi. Stage 2 filter/scroll bhi nahi hilega.
  // Breadth/Heatmap bhi wapas NSE official fresh par aa jate hain.
  function applyNseLiveToRows() {
    const quotes = state.nseLive?.quotes;
    if (!quotes || !nseSnapshotUsableForScan()) return;
    // Snapshot scan ki aakhri candle se purana ho toh price mat badlo.
    const radarLastDate = (state.radarResults || []).reduce((m, r) => {
      const d = r._bars?.[r._bars.length - 1]?.time || r.lastBar?.time || "";
      return d > m ? d : m;
    }, "");
    if (radarLastDate && nseLiveSessionDate() < radarLastDate) return;
    document.querySelectorAll("[data-stage2-symbol]").forEach((row) => {
      const q = quotes[row.dataset.stage2Symbol];
      if (!Array.isArray(q) || !(q[0] > 0)) return;
      const priceEl = row.querySelector(".bp-conviction");
      if (priceEl) {
        const prevPx = Number(String(priceEl.textContent).replace(/[^0-9.]/g, ""));
        priceEl.textContent = "₹" + Number(q[0]).toLocaleString("en-IN");
        if (prevPx && Number(q[0]) !== prevPx) {
          priceEl.classList.remove("bp-flash-up", "bp-flash-down");
          void priceEl.offsetWidth;
          priceEl.classList.add(Number(q[0]) > prevPx ? "bp-flash-up" : "bp-flash-down");
        }
      }
    });
    const sessionDate = istDateFromEpochSeconds(Date.parse(state.nseLive.marketTime || state.nseLive.updatedAt) / 1000);
    const fresh = new Map();
    for (const [base, q] of Object.entries(quotes)) {
      if (!Array.isArray(q) || !(q[0] > 0)) continue;
      fresh.set(base + ".NS", {
        price: q[0], changePct: Number.isFinite(q[5]) ? q[5] : null, sessionDate,
        bars: [{ time: sessionDate, open: q[1] > 0 ? q[1] : q[0], high: q[2] > 0 ? q[2] : q[0], low: q[3] > 0 ? q[3] : q[0], close: q[0], adjClose: q[0], volume: q[6] || 0 }]
      });
    }
    if (!state.radarScanning && state.radarResults?.length) {
      if (applyFreshQuotesToRadar(fresh)) renderRadarTable();
      rebuildHeatmapFresh(dataSourceLabel());
    }
    renderMarketBreadth();
  }

  // v151: fetchNseLive interval+focus+visibility+online+scan sabse ek saath
  // chal padta tha — har call 3177 quotes parse + 3 baar breadth/heatmap
  // paint. Ab ek hi in-flight, 40s throttle, render sirf badlav par.
  let nseLivePromise = null;
  let nseLiveLastFetchAt = 0;
  async function fetchNseLive(options = {}) {
    if (nseLivePromise) return nseLivePromise;
    if (!options.force && Date.now() - nseLiveLastFetchAt < 40000) return;
    nseLiveLastFetchAt = Date.now();
    nseLivePromise = (async () => {
      let changed = false;
      try {
        const res = await fetch(`./data/nse-live.json?t=${Date.now()}`, { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (data?.quotes && Object.keys(data.quotes).length) {
            const prevTime = Date.parse(state.nseLive?.marketTime || state.nseLive?.updatedAt || "") || 0;
            const nextTime = Date.parse(data.marketTime || data.updatedAt || "") || 0;
            if (nextTime >= prevTime && data.updatedAt !== state.nseLive?.updatedAt) {
              state.nseLive = data;
              changed = true;
            }
          }
        }
      } catch {}
      const directOk = await fetchNseDirectIfStale();
      if (changed || directOk) {
        renderFeedDiagnostics();
        renderMarketBreadth();
        applyNseLiveToRows();
      }
      if (!options.skipTvFallback) await refreshTvBreadthHeatmapIfStale();
    })();
    try { await nseLivePromise; } finally { nseLivePromise = null; }
  }

  // Map of "SYMBOL.NS" -> quote in the same shape fetchTradingViewQuotes
  // returns, for symbols present in the fresh NSE snapshot.
  function nseLiveQuotes(symbols) {
    const out = new Map();
    if (!nseSnapshotUsableForScan()) return out;
    const sessionDate = nseLiveSessionDate();
    for (const symbol of symbols) {
      const base = String(symbol || "").replace(/\.(NS|BO)$/, "");
      const q = state.nseLive.quotes[base];
      if (!Array.isArray(q) || !(q[0] > 0)) continue;
      const [ltp, open, high, low, , changePct, volume] = q;
      out.set(symbol, {
        symbol,
        price: ltp,
        changePct: Number.isFinite(changePct) ? changePct : null,
        bars: [{
          time: sessionDate,
          open: open > 0 ? open : ltp,
          high: high > 0 ? high : ltp,
          low: low > 0 ? low : ltp,
          close: ltp,
          adjClose: ltp,
          volume: volume || 0
        }],
        sessionDate,
        fetchedAt: new Date(state.nseLive.updatedAt),
        source: "NSE official"
      });
    }
    return out;
  }

  function aggregateYahooIntraday(symbol, json) {
    const result = json?.chart?.result?.[0];
    const timestamps = result?.timestamp || [];
    const quote = result?.indicators?.quote?.[0] || {};
    const byDate = new Map();
    for (let i = 0; i < timestamps.length; i++) {
      const open = Number(quote.open?.[i]);
      const high = Number(quote.high?.[i]);
      const low = Number(quote.low?.[i]);
      const close = Number(quote.close?.[i]);
      if (![open, high, low, close].every(Number.isFinite) || close <= 0) continue;
      const date = istDateFromEpochSeconds(timestamps[i]);
      const existing = byDate.get(date);
      if (!existing) {
        byDate.set(date, {
          time: date, open, high, low, close, adjClose: close,
          volume: Number(quote.volume?.[i] || 0)
        });
      } else {
        existing.high = Math.max(existing.high, high);
        existing.low = Math.min(existing.low, low);
        existing.close = close;
        existing.adjClose = close;
        existing.volume += Number(quote.volume?.[i] || 0);
      }
    }
    const bars = [...byDate.values()].sort((a, b) => a.time.localeCompare(b.time));
    if (!bars.length) throw new Error("No intraday bars returned");
    const round2 = (value) => Math.round(value * 100) / 100;
    for (const bar of bars) {
      bar.open = round2(bar.open);
      bar.high = round2(bar.high);
      bar.low = round2(bar.low);
      bar.close = round2(bar.close);
      bar.adjClose = bar.close;
    }
    const meta = result.meta || {};
    const marketPrice = Number(meta.regularMarketPrice);
    if (Number.isFinite(marketPrice) && marketPrice > 0) {
      const last = bars[bars.length - 1];
      last.close = marketPrice;
      last.adjClose = marketPrice;
      last.high = Math.max(last.high, marketPrice);
      last.low = Math.min(last.low, marketPrice);
    }
    const lastBar = bars[bars.length - 1];
    return {
      symbol,
      price: lastBar.close,
      changePct: null,
      bars,
      sessionDate: lastBar.time,
      marketTime: Number.isFinite(Number(meta.regularMarketTime))
        ? new Date(Number(meta.regularMarketTime) * 1000)
        : new Date(),
      fetchedAt: new Date(),
      source: "Yahoo Finance near-live"
    };
  }

  async function fetchYahooNearLiveQuote(symbol, { fillGaps = false } = {}) {
    const cleanSym = symbol.trim().toUpperCase();
    // First fetch for a stock pulls 5 days of 5-minute bars so a stale
    // snapshot gets its missing daily candles filled in; later polls only
    // need today's 1-minute bars.
    const range = fillGaps ? "5d" : "1d";
    const interval = fillGaps ? "5m" : "1m";
    const isStatic = await detectBackendMode();
    let json;
    if (isStatic) {
      const yUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanSym)}?range=${range}&interval=${interval}&includePrePost=false&_=${Date.now()}`;
      json = await fetchYahooViaRelay(yUrl);
    } else {
      const res = await fetch(
        `/api/chart?symbol=${encodeURIComponent(cleanSym)}&range=${range}&interval=${interval}&refresh=1`,
        { cache: "no-store" }
      );
      json = await res.json();
      if (!res.ok) throw new Error(json.error || "Local market data API unavailable");
    }
    return aggregateYahooIntraday(cleanSym, json);
  }

  async function fetchNearLiveQuote(symbol) {
    const errors = [];
    try {
      // Fetch Nifty 50 in the same batch so RS/regime use the same
      // near-live session as the selected stock.
      const quotes = await fetchTradingViewQuotes([symbol, "^NSEI"]);
      const quote = quotes.get(symbol);
      if (quote) {
        quote.benchmarkBar = quotes.get("^NSEI")?.bars?.[0] || null;
        return quote;
      }
      errors.push("TradingView returned no quote");
    } catch (err) {
      errors.push(err?.name === "AbortError" ? "TradingView timed out" : (err.message || "TradingView unavailable"));
    }
    try {
      return await fetchYahooNearLiveQuote(symbol, {
        fillGaps: state.liveQuote?.symbol !== symbol
      });
    } catch (err) {
      errors.push(err.message || "Yahoo relay unavailable");
    }
    throw new Error(errors.join(" · "));
  }

  function mergeLiveBars(existingBars, liveBars) {
    const byDate = new Map(existingBars.map((bar) => [bar.time, { ...bar }]));
    for (const live of liveBars) {
      const existing = byDate.get(live.time);
      if (!existing && sameCandle(existingBars[existingBars.length - 1], live)) {
        continue; // holiday duplicate — wahi candle nayi date se aayi hai
      }
      if (!existing) {
        byDate.set(live.time, { ...live });
      } else {
        byDate.set(live.time, {
          ...existing,
          open: live.open || existing.open,
          high: Math.max(existing.high, live.high),
          low: Math.min(existing.low, live.low),
          close: live.close,
          adjClose: live.close,
          volume: Math.max(existing.volume || 0, live.volume || 0)
        });
      }
    }
    return [...byDate.values()].sort((a, b) => a.time.localeCompare(b.time));
  }


  // ---- TradingView-jaisi smoothness (v147) ----
  // Asli update har 15s check hota hai. Do asli price ke beech sirf
  // dikhne wala safar 650ms mein smooth ghumta hai — nakli price kabhi
  // nahi banta, aakhri value hamesha provider ki asli value hoti hai.
  // Live update par pura chart dobara NAHI banta: sirf last candle,
  // Price line aur hero price jagah par update hote hain, isliye auto
  // refresh par chart upar-neeche jump nahi karta, viewport waisa rehta hai.
  function animateLivePrice(fromPx, toPx, onStep, rafKey = "priceAnimRaf") {
    if (state[rafKey]) cancelAnimationFrame(state[rafKey]);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (reduced || !Number.isFinite(fromPx) || fromPx <= 0 || fromPx === toPx) { onStep(toPx, true); return; }
    const start = performance.now(), dur = 650;
    const step = (now) => {
      const k = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - k, 3);
      onStep(fromPx + (toPx - fromPx) * eased, k >= 1);
      if (k < 1) state[rafKey] = requestAnimationFrame(step);
      else state[rafKey] = 0;
    };
    state[rafKey] = requestAnimationFrame(step);
  }

  function updateChartLiveInPlace(previousLast, newLast) {
    const refs = state.chartLiveRefs;
    if (!refs || refs.symbol !== state.symbol || refs.timeframe !== state.timeframe) return false;
    if (!refs.candle || !refs.displayBars?.length) return false;
    const last = refs.displayBars[refs.displayBars.length - 1];
    // Nayi session candle aayi ho toh full render sahi hai; same candle
    // ka price badla ho toh jagah par update — jump bilkul nahi.
    if (state.timeframe === "D" && last.time !== newLast.time) return false;
    const fromPx = Number(previousLast?.close) || last.close;
    last.high = Math.max(last.high, newLast.high, newLast.close);
    last.low = Math.min(last.low, newLast.low, newLast.close);
    if (state.timeframe === "D") { last.open = newLast.open || last.open; last.volume = newLast.volume || last.volume; }
    const hpEl = document.getElementById("heroPrice");
    animateLivePrice(fromPx, newLast.close, (px, done) => {
      last.close = px;
      try {
        refs.candle.update({ time: last.time, open: last.open, high: Math.max(last.high, px), low: Math.min(last.low, px), close: px });
        refs.priceLine?.applyOptions({ price: px });
      } catch {}
      if (hpEl && hpEl.dataset.sym === state.symbol) hpEl.textContent = fmtInr(px);
      if (done) {
        last.close = newLast.close;
        try {
          refs.candle.update({ time: last.time, open: last.open, high: last.high, low: last.low, close: newLast.close });
          refs.vol?.update({ time: last.time, value: last.volume || 0, color: newLast.close >= last.open ? "rgba(8, 153, 129, 0.45)" : "rgba(242, 54, 69, 0.45)" });
          refs.priceLine?.applyOptions({ price: newLast.close });
        } catch {}
        if (hpEl) { hpEl.textContent = fmtInr(newLast.close); hpEl.dataset.px = newLast.close; }
        if (state.redrawOverlay) state.redrawOverlay();
      }
    });
    // Hero change % bhi jagah par, bina layout hilaye.
    const chEl = document.getElementById("heroChange");
    const q = state.liveQuote;
    if (chEl && Number.isFinite(q?.changePct)) {
      chEl.textContent = `${q.changePct >= 0 ? "+" : ""}${q.changePct.toFixed(2)}%`;
      chEl.className = "price-change " + (q.changePct >= 0 ? "up" : "down");
    }
    return true;
  }

  // Cards/analysis taaza, par chart dobara nahi banta — scroll aur
  // viewport bilkul wahi rehta hai jahan user dekh raha tha.
  function refreshLiveCardsInPlace() {
    const now = Date.now();
    if (now - state.lastLiveCardRefresh < 30000) return;
    state.lastLiveCardRefresh = now;
    const scrollY = window.scrollY;
    const userScrolledAt = state.lastUserScrollAt;
    const run = () => {
      try {
        const sliced = state.fullDailyBars;
        state.dailyBars = sliced;
        state.studyIndex = sliced.length - 1;
        const cutoff = sliced[sliced.length - 1]?.time || "";
        const niftyAll = state.nifty10yBars || state.niftyDailyBars;
        const slicedNifty = niftyAll ? niftyAll.filter((b) => b.time <= cutoff) : null;
        state.analysis = window.MinerviniEngine.analyzeMinervini(sliced, slicedNifty, state.stockMeta);
        const a = state.analysis;
        state.studyBox = window.MinerviniEngine.detectCleanStudyBox(state.dailyBars, a);
        state.patterns = window.MinerviniEngine.detectChartPatterns(state.dailyBars, state.studyBox);
        renderHero(a); renderCleanBreakdown(a, state.studyBox, state.patterns);
        renderMetrics(a); renderVcpTable(a); renderBuySell(a); renderMentor(a);
        renderTradePlan(a); renderTrendTemplate(a); syncBullopediaIntelligence();
        const refs = state.chartLiveRefs;
        if (refs && refs.symbol === state.symbol) {
          try {
            if (a.vcp?.pivotPrice) refs.entryLine?.applyOptions({ price: a.vcp.pivotPrice });
            if (a.buySell?.sell?.hardStop) refs.slLine?.applyOptions({ price: a.buySell.sell.hardStop });
            for (const m of refs.maUpdaters || []) { const pt = m.compute(refs.displayBars); if (pt) m.series.update(pt); }
            const bench = getBenchmarkForStock(state.stockMeta);
            const capRs = computeBenchmarkRsSeries(state.dailyBars, bench.bars, a.rs);
            const lastRs = capRs.rsLine?.[capRs.rsLine.length - 1];
            if (refs.rsSeries && lastRs) refs.rsSeries.update(lastRs);
          } catch {}
        }
      } catch {}
      // User khud scroll nahi kar raha tha toh jagah wapas wahi —
      // auto refresh se page upar-neeche nahi hoga.
      if (state.lastUserScrollAt === userScrolledAt && Math.abs(window.scrollY - scrollY) > 2) {
        window.scrollTo({ top: scrollY, behavior: "instant" });
      }
    };
    if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 1500 });
    else requestAnimationFrame(run);
  }

  function applyNearLiveQuote(quote) {
    if (!quote || quote.symbol !== state.symbol || !state.fullDailyBars.length) return;
    const wasAtLatest = state.studyIndex >= state.fullDailyBars.length - 1;
    const previousLast = state.fullDailyBars[state.fullDailyBars.length - 1];
    state.fullDailyBars = mergeLiveBars(state.fullDailyBars, quote.bars);
    if (quote.benchmarkBar) {
      if (state.nifty10yBars?.length) {
        state.nifty10yBars = mergeLiveBars(state.nifty10yBars, [quote.benchmarkBar]);
        state.niftyDailyBars = state.nifty10yBars.slice(-520);
      } else if (state.niftyDailyBars?.length) {
        state.niftyDailyBars = mergeLiveBars(state.niftyDailyBars, [quote.benchmarkBar]);
      }
    }
    if (wasAtLatest) state.studyIndex = state.fullDailyBars.length - 1;
    state.liveQuote = quote;
    state.liveError = "";
    state.lastDataRefresh = quote.fetchedAt;
    state.dataSource = quote.source;

    const newLast = state.fullDailyBars[state.fullDailyBars.length - 1];
    const barChanged = !previousLast
      || previousLast.time !== newLast.time
      || previousLast.close !== newLast.close
      || previousLast.high !== newLast.high
      || previousLast.low !== newLast.low
      || previousLast.volume !== newLast.volume;
    const drawing = state.drawMode !== "none" || Boolean(state.draftTrendStart);
    if (wasAtLatest && barChanged && !drawing) {
      const sameSession = previousLast && previousLast.time === newLast.time;
      if (sameSession && updateChartLiveInPlace(previousLast, newLast)) {
        refreshLiveCardsInPlace();
      } else {
        runStudySlice();
      }
    } else {
      updateStudyControls();
    }
    renderFeedDiagnostics();
  }

  // The near-live quote only carries the latest session. If the daily
  // snapshot is older than that by more than one session, fill the missing
  // candles from Yahoo intraday history in the background so the chart has
  // no hole in it. Failure here is harmless: the live price already shows.
  async function fillLiveGap(symbol, quote) {
    const bars = state.fullDailyBars;
    if (!bars.length || symbol !== state.symbol) return;
    const previousBar = bars[bars.length - 2];
    if (!previousBar || previousBar.time >= quote.sessionDate) return;
    let missingWeekdays = 0;
    for (
      let day = new Date(`${previousBar.time}T00:00:00Z`).getTime() + 86400000;
      day < new Date(`${quote.sessionDate}T00:00:00Z`).getTime();
      day += 86400000
    ) {
      const weekday = new Date(day).getUTCDay();
      if (weekday !== 0 && weekday !== 6) missingWeekdays++;
    }
    if (!missingWeekdays) return;
    const key = `${symbol}|${quote.sessionDate}`;
    if (state.liveGapFillKey === key) return;
    state.liveGapFillKey = key;
    try {
      const yahooQuote = await fetchYahooNearLiveQuote(symbol, { fillGaps: true });
      if (symbol !== state.symbol) return;
      const wasAtLatest = state.studyIndex >= state.fullDailyBars.length - 1;
      state.fullDailyBars = mergeLiveBars(state.fullDailyBars, yahooQuote.bars);
      // Re-apply the live session bar so its price wins over Yahoo's.
      state.fullDailyBars = mergeLiveBars(state.fullDailyBars, quote.bars);
      if (wasAtLatest) {
        state.studyIndex = state.fullDailyBars.length - 1;
        if (state.drawMode === "none" && !state.draftTrendStart) runStudySlice();
      }
      renderFeedDiagnostics();
    } catch {}
  }

  async function refreshNearLive(symbol = state.symbol) {
    if (state.livePollInFlight || !symbol || document.hidden) return;
    state.livePollInFlight = true;
    try {
      const quote = await fetchNearLiveQuote(symbol);
      if (symbol === state.symbol) {
        applyNearLiveQuote(quote);
        fillLiveGap(symbol, quote);
      }
    } catch (err) {
      if (symbol === state.symbol) {
        state.liveError = err.message || "near-live feed unavailable";
        renderFeedDiagnostics();
      }
    } finally {
      state.livePollInFlight = false;
    }
  }

  function scheduleNearLivePolling() {
    if (state.livePollTimer) clearTimeout(state.livePollTimer);
    const delay = state.liveError ? NEAR_LIVE_ERROR_RETRY_MS : NEAR_LIVE_POLL_INTERVAL_MS;
    state.livePollTimer = setTimeout(async () => {
      // Poll only during NSE hours; the one fetch on stock load already
      // covers the last close when the market is shut. The timer keeps
      // running so polling starts by itself at the 09:15 open.
      if (getIstClock().regularHours && state.analysis && !state.refreshing) {
        await refreshNearLive(state.symbol);
      } else {
        renderFeedDiagnostics();
      }
      scheduleNearLivePolling();
    }, delay);
  }

  async function ensureNiftyBars(range = "2y", { refresh = false } = {}) {
    if (range === "10y") {
      if (!refresh && state.nifty10yBars && state.nifty10yBars.length > 500) return state.nifty10yBars;
      try {
        const parsed = await fetchChartBars("^NSEI", "10y", { refresh });
        state.nifty10yBars = parsed.bars;
        state.niftyDailyBars = parsed.bars.slice(-520);
        return parsed.bars;
      } catch (err) {
        if (state.nifty10yBars?.length >= 2) return state.nifty10yBars;
        if (state.niftyDailyBars?.length >= 2) return state.niftyDailyBars;
        if (refresh) throw err;
        return state.niftyDailyBars;
      }
    }
    if (!refresh && state.niftyDailyBars && state.niftyDailyBars.length > 100) return state.niftyDailyBars;
    try {
      const parsed = await fetchChartBars("^NSEI", "2y", { refresh });
      state.niftyDailyBars = parsed.bars;
      return parsed.bars;
    } catch (err) {
      if (refresh) throw err;
      return null;
    }
  }

  async function ensureCapBenchmarkBars() {
    const smallSyms = ["^CNXSC", "^CNXSMCP", "NIFTYSMALLCAP100.NS", "NIFTY_SMALLCAP_100.NS"];
    const midSyms = ["^CRSMID", "^NSEMDCP100", "NIFTYMIDCAP100.NS", "NIFTY_MIDCAP_100.NS"];

    if (!state.smallcapBars) {
      for (const sym of smallSyms) {
        try {
          const p = await fetchChartBars(sym, "1y");
          if (p?.bars?.length >= 15) {
            state.smallcapBars = p.bars;
            break;
          }
        } catch {}
      }
    }
    if (!state.midcapBars) {
      for (const sym of midSyms) {
        try {
          const p = await fetchChartBars(sym, "1y");
          if (p?.bars?.length >= 15) {
            state.midcapBars = p.bars;
            break;
          }
        } catch {}
      }
    }
  }

  function updateStudyControls() {
    const total = state.fullDailyBars.length;
    if (!total || !studySlider || !studyDateInput || !studyModeBadge || !studyOutcomeStrip) return;
    const minIdx = Math.min(total - 1, 25);
    studySlider.min = String(minIdx);
    studySlider.max = String(total - 1);
    studySlider.value = String(state.studyIndex);

    const curBar = state.fullDailyBars[state.studyIndex];
    studyDateInput.min = state.fullDailyBars[minIdx].time;
    studyDateInput.max = state.fullDailyBars[total - 1].time;
    studyDateInput.value = curBar.time;

    const isLive = state.studyIndex >= total - 1;
    studyModeBadge.textContent = isLive ? "LIVE" : "STUDY REPLAY";
    studyModeBadge.className = isLive ? "study-badge" : "study-badge replay";

    if (isLive) {
      studyOutcomeStrip.classList.add("hidden");
      studyOutcomeStrip.innerHTML = "";
    } else {
      const out = window.MinerviniEngine.computeStudyOutcome(state.fullDailyBars, state.studyIndex);
      if (out) {
        const fmtRet = (v) =>
          v == null
            ? `<span class="outcome-pill">--</span>`
            : `<span class="outcome-pill ${v >= 0 ? "outcome-up" : "outcome-down"}">${v >= 0 ? "+" : ""}${v.toFixed(1)}%</span>`;
        studyOutcomeStrip.innerHTML = `
          <span><strong>Study Date:</strong> ${escapeHtml(out.studyDate)} (${fmtInr(out.studyClose)}) · <em>What happened after this setup?</em></span>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <span>+1M: ${fmtRet(out.ret1M)}</span>
            <span>+3M: ${fmtRet(out.ret3M)}</span>
            <span>+6M: ${fmtRet(out.ret6M)}</span>
            <span>+12M: ${fmtRet(out.ret12M)}</span>
            <span>Max 6M Gain: ${fmtRet(out.maxGain6M)}</span>
            <span>Max 6M DD: ${fmtRet(out.maxDd6M)}</span>
          </div>
        `;
        studyOutcomeStrip.classList.remove("hidden");
      }
    }
  }

  function runStudySlice() {
    if (!state.fullDailyBars.length) return;
    const clampedIdx = Math.max(Math.min(25, state.fullDailyBars.length - 1), Math.min(state.fullDailyBars.length - 1, state.studyIndex));
    state.studyIndex = clampedIdx;
    const slicedBars = state.fullDailyBars.slice(0, clampedIdx + 1);
    state.dailyBars = slicedBars;

    const cutoffDate = slicedBars[slicedBars.length - 1].time;
    const niftyAll = state.nifty10yBars || state.niftyDailyBars;
    const slicedNifty = niftyAll ? niftyAll.filter((b) => b.time <= cutoffDate) : null;

    state.analysis = window.MinerviniEngine.analyzeMinervini(slicedBars, slicedNifty, state.stockMeta);

    const regimeEl = document.getElementById("marketRegimePill");
    if (regimeEl && window.MinerviniEngine.computeNiftyRegime) {
      const reg = window.MinerviniEngine.computeNiftyRegime(slicedNifty);
      regimeEl.textContent = reg.status;
      regimeEl.title = reg.detail || "Minervini Rule #1: General Market Trend";
      regimeEl.className = `regime-pill regime-${reg.tone}`;
    }

    updateStudyControls();
    renderAll();
    syncBullopediaIntelligence();
  }

  async function loadAndAnalyze(symbol, { refresh = false, silent = false } = {}) {
    showAlert("");
    // Saved chart pehle se dikh raha ho toh loader se block mat karo.
    if (!silent) setLoading(true);
    if (state.liveQuote?.symbol !== symbol) {
      state.liveQuote = null;
      state.liveError = "";
    }
    const preservedStudyDate = refresh && state.symbol === symbol
      ? state.dailyBars[state.dailyBars.length - 1]?.time
      : null;
    state.lastRefreshAttempt = Date.now();
    if (refresh) {
      state.refreshing = true;
      state.lastRefreshError = "";
      renderFeedDiagnostics();
    }

    try {
      if (window.location.protocol === "file:") {
        throw new Error("Please open this scanner via start.bat (http://localhost:8765) so live NSE data can load without browser CORS blocks.");
      }

      const [stockResult, niftyResult] = await Promise.allSettled([
        fetchChartBars(symbol, "10y", { refresh }),
        ensureNiftyBars("10y", { refresh })
      ]);
      if (stockResult.status === "rejected") throw stockResult.reason;
      if (niftyResult.status === "rejected" && !(state.nifty10yBars?.length >= 2 || state.niftyDailyBars?.length >= 2)) {
        state.lastRefreshError = `Nifty 50 update failed: ${niftyResult.reason?.message || "data source unavailable"}`;
      } else {
        state.lastRefreshError = "";
      }

      const stockRes = stockResult.value;
      state.dataSource = stockRes.dataSource || state.dataSource;
      ensureCapBenchmarkBars().then(() => {
        if (state.analysis) renderCharts(state.analysis);
        syncBullopediaIntelligence();
      });

      state.fullDailyBars = stockRes.bars;
      state.studyIndex = stockRes.bars.length - 1;

      const localMatch = (window.NSE_STOCKS || []).find((s) => s.symbol === symbol);
      /* v204: purane stock ka naam/sector naye symbol par kabhi na lage
         (AGL.NS par Trent Ltd dikha tha). Sirf wahi meta use ho jiska
         symbol match kare; warna saaf symbol hi naam rahe. */
      const prevMeta = state.stockMeta?.symbol === symbol ? state.stockMeta : null;
      const metaSymOk = !stockRes.meta.symbol || stockRes.meta.symbol === symbol;
      const mergedMeta = {
        symbol,
        shortName: symbol,
        longName: localMatch?.name || (metaSymOk ? (stockRes.meta.longName || stockRes.meta.shortName) : null) || prevMeta?.longName || prevMeta?.name || symbol.replace(/\.NS$/, ""),
        sector: localMatch?.sector || prevMeta?.sector || "NSE Equity",
        capSegment: localMatch?.capSegment || prevMeta?.capSegment || ""
      };
      state.stockMeta = mergedMeta;

      state.lastDataRefresh = new Date();
      serverStatus?.classList.remove("offline");
      if (preservedStudyDate) {
        const preservedIndex = stockRes.bars.findIndex((bar) => bar.time >= preservedStudyDate);
        state.studyIndex = preservedIndex === -1 ? stockRes.bars.length - 1 : preservedIndex;
      }
      runStudySlice();
      saveLastChart();
      // Overlay the near-live session candle on the daily history, then
      // keep polling every 15 seconds while the market is open.
      scheduleNearLivePolling();
      refreshNearLive(symbol);
    } catch (err) {
      state.lastRefreshError = err.message || "Data source unavailable";
      serverStatus?.classList.add("offline");
      // v169: saved chart/data pehle se dikh raha hai toh laal alert nahi,
      // shaant "Saved data dikh raha hai" line hi kaafi hai.
      if (!(state.analysis && state.fullDailyBars.length >= 2)) {
        showAlert(`Could not load "${symbol}": ${err.message}`);
      }
    } finally {
      state.refreshing = false;
      renderFeedDiagnostics();
      if (!silent) setLoading(false);
    }
  }

  function renderAll() {
    const a = state.analysis;
    if (!a) return;
    heroStrip?.classList.remove("hidden");

    const studyBox = window.MinerviniEngine.detectCleanStudyBox(state.dailyBars, a);
    const patterns = window.MinerviniEngine.detectChartPatterns(state.dailyBars, studyBox);
    state.studyBox = studyBox;
    state.patterns = patterns;

    renderHero(a);
    renderCharts(a, studyBox, patterns);
    renderCleanBreakdown(a, studyBox, patterns);
    renderMetrics(a);
    renderVcpTable(a);
    renderBuySell(a);
    renderMentor(a);
    renderTradePlan(a);
    renderTrendTemplate(a);
  }



  // SEPA "E" — Earnings: TradingView fundamentals (verified columns), cached 1 din.
  async function renderEarnings(symbol) {
    const el = document.getElementById("verdictEarnings");
    if (!el) return;
    const clean = String(symbol || "").replace(".NS", "");
    const cacheKey = "bullopediaEarnings_" + clean;
    let d = null;
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (cached && Date.now() - cached.at < 24 * 60 * 60 * 1000) d = cached.data;
    } catch {}
    if (!d) {
      try {
        const ticker = tradingViewTicker(symbol);
        const res = await fetch("https://scanner.tradingview.com/india/scan", {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=UTF-8" },
          body: JSON.stringify({
            symbols: { tickers: [ticker], query: { types: [] } },
            columns: ["total_revenue_yoy_growth_ttm", "net_income_yoy_growth_ttm", "earnings_per_share_diluted_ttm", "return_on_equity", "price_earnings_ttm"]
          })
        });
        const json = await res.json();
        const row = json?.data?.[0]?.d;
        if (row) {
          d = { sales: row[0], profit: row[1], eps: row[2], roe: row[3], pe: row[4] };
          try { localStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), data: d })); } catch {}
        }
      } catch {}
    }
    if (state.symbol !== symbol) return;
    if (!d || (d.sales == null && d.profit == null)) {
      el.innerHTML = `<span class="muted-note">📈 Earnings (SEPA E): data nahi mila</span>`;
      return;
    }
    const fmt = (v) => v == null ? "--" : `${v >= 0 ? "+" : ""}${Number(v).toFixed(1)}%`;
    const strong = (d.sales ?? -99) >= 20 && (d.profit ?? -99) >= 20;
    const ok = (d.sales ?? -99) >= 10 && (d.profit ?? -99) >= 10;
    const chip = (d.sales == null || d.profit == null) ? "🟠 Earnings data adhoora" : strong ? "🟢 Earnings Strong" : ok ? "🟠 Earnings Theek" : "🔴 Earnings Kamzor";
    const gEarn = document.getElementById("minerviniGyaanEarnings");
    if (gEarn) gEarn.innerHTML = strong
      ? "📈 <strong>Earnings bhi saath hai</strong> — SEPA ka E mazboot hai. Guru taakat wale stock mein hi zor lagate hain, par entry pivot par hi."
      : ok ? "📈 <strong>Earnings theek hai</strong> — E chal raha hai, par sirf earnings dekh kar mat kudo; chart aur pivot pehle."
      : "📉 <strong>Earnings kamzor hai</strong> — SEPA ka E saath nahi de raha. Chart kitna bhi achha lage, size aur stop mein sakhti rakho.";
    el.innerHTML = `<strong>${chip}</strong> · Sales growth ${fmt(d.sales)} · Profit growth ${fmt(d.profit)}${d.eps != null ? ` · EPS ₹${Number(d.eps).toFixed(1)}` : ""}${d.roe != null ? ` · ROE ${Number(d.roe).toFixed(1)}%` : ""} <span class="muted-note">(saal-dar-saal, TTM)</span>`;
  }

  // 🙏 Minervini Gyaan — is stock ke chart/technical dekh kar guru ke rule.
  // Buy signal nahi: data se honest line, faisla pivot/stop/Gate ka.
  function renderMinerviniGyaan(a, rsRank) {
    const list = document.getElementById("minerviniGyaanList");
    if (!list || !a) return;
    const earnEl = document.getElementById("minerviniGyaanEarnings");
    if (earnEl) earnEl.innerHTML = "";
    const cur = a.indicators?.current || {};
    const close = a.lastBar?.close;
    const lines = [];
    const add = (icon, text) => { if (lines.length < 5) lines.push({ icon, text }); };

    // 1) Stage + Trend Template + 50 DMA
    const below50 = cur.sma50 != null && close != null && close < cur.sma50;
    if (below50) {
      add("🔴", `Price 50 DMA ke neeche hai (${a.stage?.name || "Stage 2 nahi"}) — guru Stage 2 ke bahar khareedte nahi. Cash bhi ek position hai, pehle trend wapas bane.`);
    } else if ((a.stage?.code === 2 || /stage 2/i.test(a.stage?.name || "")) && a.passedCount >= 7) {
      add("🟢", `${a.stage.name}, Trend Template ${a.passedCount}/8 — structure leader wala hai. Guru aise hi stock mein setup dhundhte hain.`);
    } else {
      add("🟠", `${a.stage?.name || "Stage saaf nahi"}, Trend Template ${a.passedCount ?? "--"}/8 — structure adhoora hai. Selective raho, pilot size se zyada zor mat lagao.`);
    }

    // 2) RS Rank — leader ya laggard
    if (rsRank != null && rsRank >= 90 && below50) add("👑", `RS Rank ${rsRank}/99 — taakat purani hai, par price 50 DMA ke neeche hai. Leader bhi tabhi, jab trend wapas Stage 2 bane; abhi cash/selective.`); 
    else if (rsRank != null && rsRank >= 90) add("👑", `RS Rank ${rsRank}/99 — ye leader hai. Guru bolte hain leader hi khareedo, sasta laggard nahi.`);
    else if (rsRank != null && rsRank >= 80) add("💪", `RS Rank ${rsRank}/99 — Nifty se tez chal raha hai, taakat dikh rahi hai. Character achha hai: uthne mein aage.`);
    else if (rsRank != null && rsRank < 60) add("⚠️", `RS Rank sirf ${rsRank}/99 — ye laggard hai. Gira/sasta lagna taakat nahi hai; guru leader ke peeche jaate hain.`);
    else if (rsRank != null) add("➖", `RS Rank ${rsRank}/99 — beech wala haal hai. Leader wali taakat abhi saaf nahi, setup aur tight ho tabhi dhyaan do.`);

    // 3) Base / VCP / pivot distance
    const tight = computeTightnessAndEntry(state.dailyBars, a);
    const dist = a.distFromPivotPct;
    const baseNo = a.baseCount?.number;
    if (dist != null && dist > 5) {
      add("🚫", `Pivot se ${dist.toFixed(1)}% upar nikal gaya hai — extended hai. Guru chase nahi karte; pullback ya naya tight base bane tab dekho.`);
    } else if ((tight?.tightnessScore ?? 0) >= 70 && dist != null && dist >= -6 && dist <= 2) {
      add("🎯", `Base tight hai (tightness ${tight.tightnessScore}/100) aur pivot paas hai (${dist >= 0 ? "+" : ""}${dist.toFixed(1)}%) — tight base, tight stop. Yahi VCP wala kamaal hai, risk pehle tay rakho.`);
    } else if (baseNo != null && baseNo >= 4) {
      add("⏳", `Ye Base #${baseNo} hai — late base mein bheed hoti hai. Guru pehla-dusra breakout sabse saaf maante hain, size chhota rakho.`);
    } else if (dist != null && dist < -6) {
      add("🧭", `Pivot abhi ${Math.abs(dist).toFixed(1)}% door hai — taiyaari ka time hai, kudne ka nahi. Watchlist mein rakho, base tight hone do.`);
    } else if (a.vcp?.detected) {
      add("🎯", `VCP structure dikh raha hai — volatility sikud rahi hai. Pivot ke upar volume ke saath nikle tabhi baat banti hai, pehle nahi.`);
    }

    // 4) Volume sach bolta hai
    const vol = cur.volRatio;
    if (vol != null && vol >= 1.5 && a.changePct > 0) add("🔊", `Volume aam din se ${vol.toFixed(1)} guna hai aur price upar — bade khiladi ki hawa lagti hai. Volume sach bolta hai.`);
    else if (vol != null && vol >= 1.5 && a.changePct < 0) add("🔻", `Girne par volume ${vol.toFixed(1)} guna hai — bechne wale zor par hain. Khabar jo bhi ho, chart pehle bolta hai.`);
    else if (a.footprints?.vdu) add("🤫", `Base mein volume dry-up hai — bechne wale kam ho gaye hain. Healthy sequence yahi hai: dry-up, tightness, phir volume breakout.`);

    // 5) Sector + Market Gate + Breadth (Gate logic unchanged, breadth sirf display)
    const sectorName = extractSectorName({ symbol: a.symbol, metaExtra: { sector: state.stockMeta.sector } });
    const sectorScore = state.sectorScoreMap?.get(sectorName);
    let gateTone = null;
    try {
      const bars = state.niftyDailyBars || state.nifty10yBars;
      if (bars?.length >= 220 && window.MinerviniEngine?.computeNiftyRegime) gateTone = window.MinerviniEngine.computeNiftyRegime(bars).tone;
    } catch {}
    const ad = parseFloat(document.getElementById("breadthAD")?.textContent || "");
    const caution = gateTone === "warning" ? " Par Market Gate half hai — sirf A+ setup, pilot size." : (!Number.isNaN(ad) && ad < 0.8 ? ` Par breadth kamzor hai (A/D ${ad.toFixed(2)}) — selective raho, baithne ki taakat bhi superpower hai.` : "");
    if (gateTone === "danger") add("🚦", `Market Gate band hai — guru ka pehla rule: pehle market, phir sector, phir stock. Cash king hai, watchlist banao.`);
    else if (sectorScore != null && sectorScore >= 60) add("🔥", `Sector strong hai (score ${Math.round(sectorScore)}) — hawa peeche se dhakel rahi hai. Strong sector + leader stock, yahi guru ka khel hai.${caution}`);
    else if (sectorScore != null && sectorScore < 40) add("🧊", `Sector kamzor hai (score ${Math.round(sectorScore)}) — akela stock sector ke khilaf mushkil jeet-ta hai. Selective raho.${caution}`);
    else if (gateTone === "warning") add("🚦", `Market Gate half hai — sirf A+ setup, pilot size. Stock ko pehle kama kar dikhana hoga, tab size badhega.`);
    else if (!Number.isNaN(ad) && ad < 0.8) add("📊", `Breadth kamzor hai (A/D ${ad.toFixed(2)}) — Gate jo bhi bole, aaj hawa kam hai. Baithne ki taakat bhi superpower hai.`);

    // Bharna ho toh risk/discipline wali line
    const risk = a.mentor?.tradePlan?.riskPct;
    if (lines.length < 3 && risk != null) add("🛑", `Stop tak risk ${risk.toFixed(1)}% hai — risk pehle, munafa baad mein. Stop hit ho toh bina soche niklo, stop loss izzat hai.`);
    if (lines.length < 3) add("🙏", `Discipline hi guru hai — rule mood se mat badlo. Setup saaf na ho toh cash bhi ek position hai.`);

    list.innerHTML = lines.slice(0, 5).map((l) => `<li><span aria-hidden="true">${l.icon}</span> ${escapeHtml(l.text)}</li>`).join("");
  }




  // Mother Tight (Haresh ka naam, PRISMOYO example): pehle badi mother
  // candle, phir uske andar 3+ chhoti tight candles (volume sookhta hua).
  // Minervini entry = mother candle ka high (pivot) ke upar breakout;
  // stop = tight range ka low, par Minervini cap: entry se 8% se zyada
  // neeche kabhi nahi (site ke hard-stop rule jaisa hi).
  // Band-market/holiday snapshot kabhi pichhle session ki candle nayi
  // date se dobara bhej deta hai (25 Dec wala case). Wahan open/high/
  // low/volume bilkul same hote hain, sirf close LTP se thoda alag —
  // isliye close match zaroori nahi: OHLV same = wahi candle, dobara
  // mat jodo. Asli naye session me volume tak exact same hona namumkin.
  function sameCandle(a, b) {
    return Boolean(a && b && (a.volume || 0) > 0
      && a.open === b.open && a.high === b.high && a.low === b.low
      && (a.volume || 0) === (b.volume || 0));
  }
  function detectMotherTight(rawBars, timeframe) {
    const isW = timeframe === "W";
    if (!Array.isArray(rawBars) || rawBars.length < 4) return null;
    // Duplicate session candle hatao, par chart index asli rakho.
    const bars = [];
    const origIndex = [];
    rawBars.forEach((b, idx) => {
      if (bars.length && sameCandle(bars[bars.length - 1], b)) return;
      bars.push(b); origIndex.push(idx);
    });
    if (bars.length < 4) return null;
    const n = bars.length;
    let best = null;
    for (let i = Math.max(0, n - (isW ? 18 : 28)); i <= n - (isW ? 3 : 4); i++) {
      const m = bars[i];
      const mRange = m.high - m.low;
      if (!(mRange > 0) || !(m.close > 0) || m.close <= m.open) continue;
      const motherRangePct = (mRange / m.close) * 100;
      if (motherRangePct < (isW ? 5 : 4)) continue;
      // Tight segment: mother ke andar, har candle mother se aadhi chhoti.
      let end = i;
      let hi = -Infinity, lo = Infinity, volSum = 0;
      for (let j = i + 1; j < n && j <= i + (isW ? 6 : 10); j++) {
        const x = bars[j];
        if (x.high > m.high * 1.005 || x.low < m.low * 0.995) break;
        if ((x.high - x.low) > mRange * (isW ? 0.65 : 0.55)) break;
        end = j;
        hi = Math.max(hi, x.high); lo = Math.min(lo, x.low);
        volSum += x.volume || 0;
      }
      const tightCount = end - i;
      if (tightCount < (isW ? 2 : 3)) continue;
      const tightRangePct = hi > 0 ? ((hi - lo) / hi) * 100 : 99;
      if (tightRangePct > (isW ? 15 : 12) || (hi - lo) > mRange * (isW ? 0.8 : 0.7)) continue;
      const avgTightVol = volSum / tightCount;
      // v174: volume dry-up zaroori hai, sirf score nahi. Mother
      // candle ka volume hi na ho toh dry-up pakka nahi maan sakte.
      const volDry = m.volume > 0 && avgTightVol <= m.volume * 0.85;
      // v174 trend gate: price 50 DMA (weekly par 10-week SMA) ke
      // upar ho tabhi fresh setup — Stage 4/50 DMA neeche wala nahi.
      const smaPeriod = isW ? 10 : 50;
      const smaWindow = bars.slice(Math.max(0, n - smaPeriod), n);
      const sma50 = smaWindow.length >= smaPeriod
        ? smaWindow.reduce((sum, x) => sum + x.close, 0) / smaPeriod : null;
      const trendOk = sma50 != null && bars[n - 1].close > sma50;
      const entry = m.high;
      const technicalStop = lo;
      const stop = Math.max(technicalStop, entry * 0.92);
      const riskPct = entry > 0 ? ((entry - stop) / entry) * 100 : 99;
      const riskOk = riskPct <= 8;
      const next = bars[end + 1] || null;
      const last = bars[n - 1];
      const breakout = Boolean(next && next.close > entry && next.close > next.open);
      const stillTight = end === n - 1;
      if (!breakout && !stillTight) continue; // purana setup, ab kaam ka nahi
      if (!breakout && last.close < lo) continue;
      const distToTriggerPct = entry > 0 ? ((last.close - entry) / entry) * 100 : 0;
      // Fresh rule: breakout ke baad koi close mother-high entry ke
      // neeche = setup fail/khatm. Breakout 5 session se purana ya
      // Minervini buy zone (+5%) se zyada extended = purana.
      const breakoutIndex = breakout ? end + 1 : null;
      const breakoutAge = breakout ? (n - 1 - breakoutIndex) : null;
      const invalidated = breakout
        && bars.slice(breakoutIndex + 1).some((x) => x.close < entry);
      const extended = breakout && distToTriggerPct > 5;
      const fresh = riskOk && trendOk && volDry && (!breakout || (!invalidated && !extended && breakoutAge <= (isW ? 2 : 4)));
      const status = invalidated ? "Fail"
        : !trendOk ? "50 DMA Neeche"
        : !volDry ? "Volume Dry Nahi"
        : !riskOk ? "Risk Bada"
        : breakout && !fresh ? "Purana Breakout"
        : breakout ? "Breakout"
        : (distToTriggerPct >= -5 ? "Ready" : "Ban raha hai");
      const score = Math.round(Math.max(0, Math.min(100,
        45 + tightCount * 5 + (volDry ? 12 : 0) + (breakout && fresh ? 15 : 0)
        - tightRangePct * 1.6 - Math.max(0, riskPct - 4) * 2 + Math.min(12, motherRangePct)
        - (breakoutAge ? breakoutAge * 3 : 0))));
      const cand = { mother: m, motherIndex: origIndex[i],
        tightStart: origIndex[i + 1], tightEnd: origIndex[end],
        tightCount, tightHigh: hi, tightLow: lo, tightRangePct,
        motherRangePct, volDry, breakout, breakoutAge, invalidated,
        extended, fresh, status, score, trendOk, sma50, timeframe: isW ? "W" : "D", entry, motherHigh: m.high,
        trigger: entry, stop, technicalStop, riskPct, riskOk, distToTriggerPct };
      // Fresh setup hamesha purane/fail se upar; phir naya tight-end,
      // phir score — purana high-score fresh ko daba nahi sakta.
      const better = !best
        || (cand.fresh && !best.fresh)
        || (cand.fresh === best.fresh && cand.tightEnd > best.tightEnd)
        || (cand.fresh === best.fresh && cand.tightEnd === best.tightEnd && cand.score > best.score);
      if (better) best = cand;
    }
    return best;
  }

  // Fresh Mother Tight ho toh poora plan Minervini wala: entry mother
  // high, stop tight low, buy zone entry se +5%, target R ke hisaab se.
  function motherTightTradePlan(p, mt) {
    if (!mt?.fresh || !(mt.entry > mt.stop)) return p;
    const risk = mt.entry - mt.stop;
    return { ...p, pivot: mt.entry, buyZoneMax: mt.entry * 1.05,
      stop: mt.stop, riskPct: mt.riskPct,
      target2R: mt.entry + risk * 2, target3R: mt.entry + risk * 3,
      motherTight: true };
  }

  // v160: Mother Tight toggle dabate hi haal dikhe — fresh setup na ho
  // toh bhi note bolega, warna toggle "nahi chal raha" lagta tha.
  function syncMotherTightNote() {
    const note = document.getElementById("motherTightNote");
    const tog = document.getElementById("togMotherTight");
    if (!note || !tog) return;
    let text = "";
    if (!tog.checked) text = "";
    else if (document.body.classList.contains("clean-tv")) text = "Mother Tight Clean TV mein chhupa hai";
    else if (state.timeframe && !["D", "W"].includes(state.timeframe)) text = "Mother Tight Daily/Weekly chart par dikhega";
    else {
      const isW = state.timeframe === "W";
      const bars = isW && window.MinerviniEngine?.toWeeklyBars
        ? window.MinerviniEngine.toWeeklyBars(state.dailyBars || []) : (state.dailyBars || []);
      const mt = detectMotherTight(bars, state.timeframe);
      const tag = isW ? "Weekly Mother Tight" : "Mother Tight";
      if (!mt) text = `${tag} nahi dikha is stock par`;
      else if (!mt.fresh) text = `${tag} ${mt.status} — fresh setup nahi`;
      else text = `${tag} ${mt.status} · Entry ₹${mt.entry.toFixed(1)} · Risk ${mt.riskPct.toFixed(1)}%`;
    }
    if (note.textContent !== text) note.textContent = text;
    note.classList.toggle("hidden", !text);
  }

  // Mother Candle: badi candle (close upar) + uske andar tight candles.
  // Chart tool aur Learning Card ek hi pehchan use karein.
  function detectMotherCandle(bars) {
    if (!Array.isArray(bars) || bars.length < 25) return null;
    const n = bars.length;
    let best = null;
    for (let i = Math.max(5, n - 35); i <= n - 3; i++) {
      const b = bars[i];
      const range = b.high - b.low;
      if (!(range > 0) || !(b.close > 0) || b.close <= b.open) continue;
      const rangePct = (range / b.close) * 100;
      if (rangePct < 3 || b.close < b.low + range * 0.65) continue;
      const context = bars.slice(Math.max(0, i - 20), i).concat(bars.slice(i + 1, Math.min(n, i + 11)));
      if (context.length < 10) continue;
      const avgRange = context.reduce((sum, x) => sum + Math.max(0, x.high - x.low), 0) / context.length;
      const rangeRatio = avgRange > 0 ? range / avgRange : 0;
      if (rangeRatio < 1.7) continue;
      let insideCount = 0;
      while (i + 1 + insideCount < n && insideCount < 12) {
        const x = bars[i + 1 + insideCount];
        if (x.high <= b.high * 1.001 && x.low >= b.low * 0.999) insideCount++;
        else break;
      }
      if (insideCount < 2) continue;
      const insideEnd = i + insideCount;
      const next = bars[insideEnd + 1];
      const brokeOut = Boolean(next && next.close > b.high);
      // Purani mother candle jiske baad price neeche gir gaya, woh ab kaam ki nahi.
      if (bars[n - 1].close < b.low && !brokeOut) continue;
      if (insideEnd < n - 6 && !brokeOut) continue;
      const score = insideCount * 2 + rangeRatio * 2 + rangePct * 0.25 - (n - 1 - insideEnd) * 0.35;
      if (!best || score > best.score) {
        best = { bar: b, index: i, insideCount, insideEnd, rangePct, rangeRatio, brokeOut, score };
      }
    }
    return best;
  }

  // Stage Strip: har din ka stage rang — chart ke neeche patli patti.
  // Hara Stage 2, halka hara early 2A (pehle 20 din), peela sideways
  // Stage 1/3, halka laal improving, laal Stage 4, grey data kam.
  function computeStageStripStates(bars) {
    if (!Array.isArray(bars) || !bars.length) return [];
    const closes = bars.map((b) => b.close);
    const smaAt = (period, i) => {
      if (i < period - 1) return null;
      let sum = 0;
      for (let k = i - period + 1; k <= i; k++) sum += closes[k];
      return sum / period;
    };
    const out = [];
    let stage2Run = 0;
    for (let i = 0; i < bars.length; i++) {
      const s50 = smaAt(50, i), s150 = smaAt(150, i), s200 = smaAt(200, i);
      let state = "grey";
      if (s50 != null && s150 != null && s200 != null && i >= 221) {
        const c = bars[i].close;
        const s200Prev = smaAt(200, i - 21);
        const s50Prev = smaAt(50, i - 10);
        const s150Prev = smaAt(150, i - 21);
        const stage2 = c > s50 && s50 > s150 && s150 > s200 && s200 > s200Prev;
        if (stage2) {
          stage2Run++;
          state = stage2Run <= 20 ? "2A" : "2";
        } else {
          stage2Run = 0;
          if (c < s200 && s200 < s200Prev && s50 < s150) state = "4";
          else if (c > s50 && s50 > s50Prev && (c > s150 || s150 >= s150Prev * 0.999)) state = "imp";
          else state = "side";
        }
      } else {
        stage2Run = 0;
      }
      const rangePct = bars[i].close > 0 ? ((bars[i].high - bars[i].low) / bars[i].close) * 100 : 99;
      out.push({ state, tight: (state === "2" || state === "2A") && rangePct <= 2.5 });
    }
    // 1-2 din ke flicker saaf karo — patti shaant dikhe.
    let changed = true;
    while (changed) {
      changed = false;
      let i = 0;
      while (i < out.length) {
        let j = i;
        while (j < out.length && out[j].state === out[i].state) j++;
        if (j - i < 3 && i > 0 && j < out.length) {
          for (let k = i; k < j; k++) out[k] = { ...out[k], state: out[i - 1].state };
          changed = true;
        }
        i = j;
      }
    }
    out.forEach((x, i) => {
      const rangePct = bars[i].close > 0 ? ((bars[i].high - bars[i].low) / bars[i].close) * 100 : 99;
      x.tight = (x.state === "2" || x.state === "2A") && rangePct <= 2.5;
    });
    return out;
  }

  // EP (Episodic Pivot): pichhle 60 din mein sabse recent gap-up candle
  // heavy volume ke saath. Chart marker aur Learning Card ek hi pehchan.
  // RPEL jaisa chhota gap + bada din + phata volume bhi EP hai.
  function detectEpisodicPivot(bars) {
    if (!Array.isArray(bars) || bars.length < 25) return null;
    for (let i = bars.length - 1; i >= Math.max(1, bars.length - 60); i--) {
      const prev = bars[i - 1];
      const bar = bars[i];
      if (!(prev.close > 0) || !(bar.close > bar.open)) continue;
      const gap = ((bar.open - prev.close) / prev.close) * 100;
      const dayGain = ((bar.close - prev.close) / prev.close) * 100;
      const prior = bars.slice(Math.max(0, i - 20), i);
      const avgVol = prior.length ? prior.reduce((sum, b) => sum + (b.volume || 0), 0) / prior.length : 0;
      const volRatio = avgVol > 0 ? (bar.volume || 0) / avgVol : 0;
      if (volRatio < 1.5) continue;
      if (gap >= 4 || (gap >= 2.5 && dayGain >= 8 && volRatio >= 2)) {
        return { bar, index: i, gap, dayGain, volRatio };
      }
    }
    return null;
  }

  // ---- Back-history technical (v175) ----
  // Haresh ka order: "Back history me technical nahi chal raha chalna
  // chaiya saab" + BAJAJHCARE weekly base screenshot. Pehle base sirf
  // aakhri 12 hafte/30 din ka banta tha, Consolidation/EP/VCP/Stage
  // marker Weekly par band the. Ab bade base, consolidation, EP,
  // Mother Tight, Mother Candle poori history me scan hote hain —
  // chart par sirf dikh rahi range wale bante hain, taaki saaf rahe.
  function pctOf(sorted, p) {
    return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  }
  // Lamba base: hafto/mahino ek range me ghuma price, fir breakout.
  // Box ki seema percentile se (ek spike poora box nahi phailata).
  function detectHistoricalBases(bars, timeframe, opts = {}) {
    const isW = timeframe === "W";
    if (!Array.isArray(bars) || bars.length < (isW ? 12 : 45)) return [];
    const n = bars.length;
    const minLen = isW ? 10 : 40, maxLen = isW ? 52 : 200;
    const lenStep = opts.latestOnly ? 2 : isW ? 1 : 10;
    const maxRange = isW ? 42 : 38;
    const endFrom = opts.latestOnly ? Math.max(minLen - 1, n - 9) : minLen - 1;
    const scanFrom = opts.latestOnly ? 0 : Math.max(0, n - (isW ? 520 : 700));
    const cands = [];
    for (let len = minLen; len <= maxLen; len += lenStep) {
      for (let e = Math.max(endFrom, scanFrom + len - 1); e < n; e++) {
        const s = e - len + 1;
        if (s < scanFrom) continue;
        const win = bars.slice(s, e + 1);
        let hiMax = -Infinity, loMin = Infinity;
        for (const b of win) { if (b.high > hiMax) hiMax = b.high; if (b.low < loMin) loMin = b.low; }
        if (!(loMin > 0) || ((hiMax - loMin) / ((hiMax + loMin) / 2)) * 100 > maxRange + 18) continue;
        const hi = pctOf(win.map((b) => b.high).sort((x, y) => x - y), 0.9);
        const lo = pctOf(win.map((b) => b.low).sort((x, y) => x - y), 0.1);
        if (!(hi > lo) || !(lo > 0)) continue;
        const rangePct = ((hi - lo) / ((hi + lo) / 2)) * 100;
        if (rangePct > maxRange || rangePct < 6) continue;
        const drift = Math.abs(win[len - 1].close - win[0].close) / win[0].close * 100;
        if (drift > 18) continue;
        if (win[len - 1].close > hi * 1.04) continue; // breakout pehle hi ho gaya
        if (!(win[0].close >= lo * 0.95 && win[0].close <= hi * 0.98)) continue;
        let inside = 0, candleSum = 0;
        for (const b of win) {
          if (b.close >= lo * 0.96 && b.close <= hi * 1.04) inside++;
          candleSum += b.close > 0 ? ((b.high - b.low) / b.close) * 100 : 0;
        }
        const insideFrac = inside / len;
        if (insideFrac < 0.85) continue;
        const avgCandle = candleSum / len;
        if (avgCandle > (isW ? 9.5 : 4.5)) continue;
        let breakoutIndex = null;
        for (let j = e + 1; j < Math.min(n, e + 4); j++) {
          if (bars[j].close > hi * 1.03 && bars[j].close > bars[j].open) { breakoutIndex = j; break; }
        }
        const forming = e >= n - 3 && bars[n - 1].close >= hi * 0.92;
        if (breakoutIndex == null && !forming) continue;
        const score = len * 2 - rangePct + (breakoutIndex != null ? 30 : 0) + insideFrac * 10 - avgCandle;
        cands.push({ start: s, end: e, len, hi, lo, rangePct, breakoutIndex, forming, score });
      }
    }
    cands.sort((a, b) => b.score - a.score);
    const picked = [];
    for (const c of cands) {
      if (picked.some((p) => !(c.end < p.start || c.start > p.end))) continue;
      picked.push(c);
      if (picked.length >= 5) break;
    }
    return picked.sort((a, b) => a.start - b.start);
  }
  // Weekly Base scanner: sabse taza weekly base jo breakout ke paas hai.
  function detectLatestWeeklyBase(weeklyBars) {
    const bases = detectHistoricalBases(weeklyBars, "W", { latestOnly: true });
    if (!bases.length) return null;
    const n = weeklyBars.length;
    const lastClose = weeklyBars[n - 1].close;
    const base = bases[bases.length - 1];
    const distPct = ((lastClose - base.hi) / base.hi) * 100;
    const breakoutAge = base.breakoutIndex != null ? (n - 1 - base.breakoutIndex) : null;
    if (base.len < 20 || base.rangePct > 32) return null; // scanner me lamba (20+ hafte) tight base hi
    if (breakoutAge != null && breakoutAge > 4) return null; // purana breakout
    if (breakoutAge == null && distPct < -20) return null;
    const status = breakoutAge != null ? "Breakout" : distPct >= -8 ? "Ready" : "Ban raha hai";
    return { ...base, distPct, breakoutAge, status, weeks: base.len };
  }
  // History ke tight consolidation box (Daily + Weekly).
  function detectHistoricalConsolidations(bars, timeframe) {
    const isW = timeframe === "W";
    if (!Array.isArray(bars) || bars.length < (isW ? 12 : 30)) return [];
    const n = bars.length;
    const lens = isW ? [3, 4, 5, 6, 7, 8] : [5, 7, 9, 11, 14, 17, 20];
    const cands = [];
    for (const len of lens) {
      for (let e = len - 1; e < n; e++) {
        const s = e - len + 1;
        const win = bars.slice(s, e + 1);
        const hi = Math.max(...win.map((b) => b.high));
        const lo = Math.min(...win.map((b) => b.low));
        const mid = (hi + lo) / 2;
        const rangePct = mid > 0 ? ((hi - lo) / mid) * 100 : 99;
        if (rangePct > (isW ? 18 : 14)) continue;
        const avgCandle = win.reduce((sum, b) => sum + ((b.high - b.low) / b.close) * 100, 0) / len;
        if (avgCandle > (isW ? 7 : 4.2)) continue;
        const drift = Math.abs(win[len - 1].close - win[0].close) / win[0].close * 100;
        if (drift > (isW ? 12 : 9)) continue;
        const next = bars[e + 1];
        const breakout = Boolean(next && next.close > hi * 1.003 && next.close > next.open);
        if (!breakout && e < n - 2) continue; // purana box tabhi jab breakout hua ho
        cands.push({ start: s, end: e, hi, lo, rangePct, breakout, score: len * 1.2 - rangePct + (breakout ? 3 : 0) });
      }
    }
    cands.sort((a, b) => b.score - a.score);
    const picked = [];
    for (const c of cands) {
      if (picked.some((p) => !(c.end < p.start || c.start > p.end))) continue;
      picked.push(c);
      if (picked.length >= 14) break;
    }
    return picked.sort((a, b) => a.start - b.start);
  }
  // History ke saare EP (Daily gap-up / Weekly bada hafta, volume ke saath).
  function detectHistoricalEps(bars, timeframe) {
    const isW = timeframe === "W";
    if (!Array.isArray(bars) || bars.length < 25) return [];
    const out = [];
    for (let i = 1; i < bars.length; i++) {
      const prev = bars[i - 1], bar = bars[i];
      if (!(prev.close > 0) || !(bar.close > bar.open)) continue;
      const prior = bars.slice(Math.max(0, i - (isW ? 10 : 20)), i);
      const avgVol = prior.length ? prior.reduce((sum, b) => sum + (b.volume || 0), 0) / prior.length : 0;
      const volRatio = avgVol > 0 ? (bar.volume || 0) / avgVol : 0;
      const gap = ((bar.open - prev.close) / prev.close) * 100;
      const gain = ((bar.close - prev.close) / prev.close) * 100;
      const isEp = isW
        ? gain >= 8 && volRatio >= 1.8 && bar.close >= bar.low + (bar.high - bar.low) * 0.7
        : volRatio >= 1.5 && (gap >= 4 || (gap >= 2.5 && gain >= 8 && volRatio >= 2));
      if (isEp) out.push({ bar, index: i, gap, gain, volRatio });
    }
    return out;
  }
  // History ke Mother Tight setup (fresh wala alag se bada dikhta hai).
  function detectHistoricalMotherTights(bars, timeframe) {
    const isW = timeframe === "W";
    if (!Array.isArray(bars) || bars.length < 8) return [];
    const n = bars.length;
    const out = [];
    for (let i = 0; i <= n - (isW ? 3 : 4); i++) {
      const m = bars[i];
      const mRange = m.high - m.low;
      if (!(mRange > 0) || !(m.close > m.open)) continue;
      if ((mRange / m.close) * 100 < (isW ? 5 : 4)) continue;
      let end = i, hi = -Infinity, lo = Infinity, volSum = 0;
      for (let j = i + 1; j < n && j <= i + (isW ? 6 : 10); j++) {
        const x = bars[j];
        if (x.high > m.high * 1.005 || x.low < m.low * 0.995) break;
        if ((x.high - x.low) > mRange * (isW ? 0.65 : 0.55)) break;
        end = j; hi = Math.max(hi, x.high); lo = Math.min(lo, x.low); volSum += x.volume || 0;
      }
      const tightCount = end - i;
      if (tightCount < (isW ? 2 : 3)) continue;
      if (((hi - lo) / hi) * 100 > (isW ? 15 : 12)) continue;
      if (!(m.volume > 0 && volSum / tightCount <= m.volume * 0.85)) continue;
      const next = bars[end + 1];
      const breakout = Boolean(next && next.close > m.high && next.close > next.open);
      if (!breakout && end < n - 1) continue;
      if (out.some((p) => i <= p.tightEnd)) continue; // overlap nahi
      out.push({ motherIndex: i, tightStart: i + 1, tightEnd: end, tightHigh: hi, tightLow: lo, mother: m, breakout });
    }
    return out;
  }
  // History ki Mother Candle (sirf rang highlight, chart par text nahi).
  function detectHistoricalMotherCandles(bars, timeframe) {
    const isW = timeframe === "W";
    if (!Array.isArray(bars) || bars.length < 15) return [];
    const n = bars.length;
    const out = [];
    for (let i = 5; i <= n - 3; i++) {
      const b = bars[i];
      const range = b.high - b.low;
      if (!(range > 0) || !(b.close > b.open)) continue;
      if ((range / b.close) * 100 < (isW ? 5 : 3)) continue;
      if (b.close < b.low + range * 0.65) continue;
      const ctx = bars.slice(Math.max(0, i - (isW ? 8 : 20)), i);
      if (ctx.length < 5) continue;
      const avgRange = ctx.reduce((sum, x) => sum + Math.max(0, x.high - x.low), 0) / ctx.length;
      if (!(avgRange > 0) || range / avgRange < (isW ? 1.5 : 1.7)) continue;
      let insideCount = 0;
      while (i + 1 + insideCount < n && insideCount < 12) {
        const x = bars[i + 1 + insideCount];
        if (x.high <= b.high * 1.001 && x.low >= b.low * 0.999) insideCount++;
        else break;
      }
      if (insideCount < 2) continue;
      if (out.some((p) => i <= p.insideEnd)) continue;
      out.push({ bar: b, index: i, insideCount, insideEnd: i + insideCount });
    }
    return out;
  }

  // Learning Card — stock ke neeche, is chart se jude concepts + lesson.
  function renderStudyCard(a, rsRank) {
    const titleEl = document.getElementById("studyCardTitle");
    const textEl = document.getElementById("studyCardText");
    const linkEl = document.getElementById("studyCardLink");
    if (!titleEl || !textEl || !linkEl || !a) return;
    const bars = state.dailyBars || [];
    const close = a.lastBar?.close;
    const cur = a.indicators?.current || {};
    const below50 = cur.sma50 != null && close != null && close < cur.sma50;
    const tight = computeTightnessAndEntry(bars, a);
    const dist = a.distFromPivotPct;
    const ep = detectEpisodicPivot(bars);
    let supplyDist = null, supplyTop = null;
    const supplyLook = bars.slice(-252, -5);
    if (supplyLook.length && close != null) {
      supplyTop = Math.max(...supplyLook.map((b) => b.high));
      if (supplyTop > 0) supplyDist = ((supplyTop - close) / supplyTop) * 100;
    }
    const motherTight = detectMotherTight(bars);
    const motherFound = detectMotherCandle(bars);
    const mother = motherFound?.bar || null;
    const motherInside = motherFound?.insideCount || 0;
    let pick;
    if (ep && !below50) pick = { title: "EP — Episodic Pivot", href: "learn.html?v=140#ch-ep",
      text: `${a.symbol} mein ${ep.bar.time} ko ${ep.gap.toFixed(1)}% gap-up lagta hai. EP ke baad pullback ya flag ka intezaar karo, extended candle chase mat karo.` };
    else if (motherTight?.fresh && !below50) pick = { title: "Mother Tight", href: "learn.html?v=162#ch-mother-tight",
      text: `${a.symbol} mein Mother Tight lagta hai — badi candle ke baad ${motherTight.tightCount} candle tight range (${motherTight.tightRangePct.toFixed(1)}%) mein rahi. Minervini entry mother candle high ₹${motherTight.entry.toFixed(1)} ke upar volume ke saath, stop ₹${motherTight.stop.toFixed(1)} (tight low, Minervini 8% cap), risk ${motherTight.riskPct.toFixed(1)}%. Status: ${motherTight.status}. Ye seekhne ka example hai, buy signal nahi.` };
    else if ((tight?.tightnessScore ?? 0) >= 70 && dist != null && dist >= -6 && dist <= 2) pick = { title: "7 Setups — VCP / Tight Base", href: "learn.html?v=140#ch-setups",
      text: `${a.symbol} ka base tight lagta hai (tightness ${tight.tightnessScore}/100) aur pivot paas hai. Tight base matlab tight stop — pivot cross volume ke saath dekho.` };
    else if (mother && motherInside >= 3 && !below50) pick = { title: "Mother Candle", href: "learn.html?v=140#ch-mother-candle",
      text: `${a.symbol} mein badi candle ke andar ${motherInside} candle tight rahi lagti hain. Mother candle ke high ₹${mother.high.toFixed(1)} ke upar taakat confirm hogi.` };
    else if (a.footprints?.vdu && !below50) pick = { title: "Volume Sequence", href: "learn.html?v=140#ch-volume-sequence",
      text: `${a.symbol} ke base mein volume dry-up lagta hai — bechne wale kam hue hain. Ab breakout par volume phatna chahiye, wahi sequence seekho.` };
    else if (supplyDist != null && supplyDist >= 0 && supplyDist <= 3 && !below50) pick = { title: "Supply Zone", href: "learn.html?v=140#ch-supply-zone",
      text: `${a.symbol} purane high ₹${supplyTop.toFixed(1)} se sirf ${supplyDist.toFixed(1)}% neeche hai. Yahan bechne wale baithe ho sakte hain — zone ke upar band hona dekho.` };
    else if (below50 || (rsRank != null && rsRank < 60) || (a.stage?.code && a.stage.code !== 2)) pick = { title: "Knowledge of Minervini — Leader aur Cash", href: "learn.html?v=140#knowledgeOfMinervini",
      text: `${a.symbol} abhi leader wala structure nahi dikha raha${rsRank != null ? ` (RS Rank ${rsRank}/99)` : ""}. Guru rule yaad karo: leader hi khareedo, setup na ho toh cash bhi ek position hai.` };
    else if (dist != null && dist >= -6 && dist <= 2) pick = { title: "Clean & Linear Base", href: "learn.html?v=140#ch-linear-base",
      text: `${a.symbol} pivot ke paas hai (${dist >= 0 ? "+" : ""}${dist.toFixed(1)}%). Base saaf aur linear hai ya choppy, ye pehchanna hi entry se pehle ka kaam hai.` };
    else pick = { title: "How to Pick Stocks — Minervini Tutorial", href: "learn.html?v=140#ch-how-to-pick",
      text: `${a.symbol} ko poori checklist se dekho: pehle Market Gate, phir strong sector, phir RS aur base. Ek step bhi adhoora ho toh jaldi mat karo.` };
    // Learning Card: Seekhne wale concept ab chart par nahi, yahan
    // stock ke hisaab se 2-3 short line mein aayenge.
    const concepts = [];
    const addConcept = (name, text, href) => {
      if (!concepts.some((c) => c.name === name)) concepts.push({ name, text, href });
    };
    const stageCode = Number(a.stage?.code || 0);
    const stageText = { 1: "Stage 1 lagta hai — dead phase, Stage 2 banne ka intezaar karo.", 2: "Stage 2 lagta hai — uptrend zinda hai, leader aur tight base dhundho.", 3: "Stage 3 lagta hai — trend thak raha hai, naye buy mein savdhaani rakho.", 4: "Stage 4 lagta hai — decline hai, isse door rehna hi guru rule hai." }[stageCode];
    if (ep && !below50) addConcept("EP", `${ep.bar.time} ko ${ep.gap.toFixed(1)}% gap-up lagta hai — pullback/flag dekho, chase mat karo.`, "learn.html?v=140#ch-ep");
    if (motherTight?.fresh && !below50) addConcept("Mother Tight", `Badi candle ke baad ${motherTight.tightCount} tight candle — entry mother high ₹${motherTight.entry.toFixed(1)}, stop ₹${motherTight.stop.toFixed(1)}, risk ${motherTight.riskPct.toFixed(1)}%, status ${motherTight.status}.`, "learn.html?v=162#ch-mother-tight");
    if ((tight?.tightnessScore ?? 0) >= 60 && !below50) addConcept("Base / VCP", `Base tight lagta hai (tightness ${tight.tightnessScore}/100) — pivot cross volume ke saath dekho.`, "learn.html?v=140#ch-setups");
    if (!motherTight && mother && motherInside >= 3 && !below50) addConcept("Mother Candle", `Badi candle ke andar ${motherInside} candle tight rahi — high ₹${mother.high.toFixed(1)} ke upar taakat confirm hogi.`, "learn.html?v=140#ch-mother-candle");
    const avgVol = (arr) => arr.reduce((sum, b) => sum + (b.volume || 0), 0) / Math.max(1, arr.length);
    const volRatio = avgVol(bars.slice(-20)) > 0 ? avgVol(bars.slice(-5)) / avgVol(bars.slice(-20)) : 0;
    if (volRatio > 0 && volRatio <= 0.8 && !below50) addConcept("Volume Sequence", `Volume dry-up lagta hai (average ka ${Math.round(volRatio * 100)}%) — breakout par expansion chahiye.`, "learn.html?v=140#ch-volume-sequence");
    else if (volRatio >= 1.25 && !below50) addConcept("Volume Sequence", `Volume expansion lagta hai (average ka ${Math.round(volRatio * 100)}%) — price ke saath taakat confirm karo.`, "learn.html?v=140#ch-volume-sequence");
    if (supplyDist != null && supplyDist >= 0 && supplyDist <= 5 && !below50) addConcept("Supply Zone", `Purana high ₹${supplyTop.toFixed(1)} sirf ${supplyDist.toFixed(1)}% upar hai — zone ke upar band hona dekho.`, "learn.html?v=140#ch-supply-zone");
    const pivot = Number(a.vcp?.pivotPrice || 0);
    if (pivot > 0 && dist != null && dist >= -8 && dist <= 3 && !below50) addConcept("Pivot", `Pivot ₹${pivot.toFixed(1)} ke paas hai (${dist >= 0 ? "+" : ""}${dist.toFixed(1)}%) — volume ke saath cross hi entry ka signal hoga.`, "learn.html?v=140#ch-how-to-pick");
    if (stageText) addConcept("Stage", stageText, "learn.html?v=140#ch-stages");
    if (concepts.length < 2) addConcept("How to Pick Stocks", "Gate → Sector → RS → Base → Pivot, poori checklist se dekho.", "learn.html?v=140#ch-how-to-pick");
    const conceptsEl = document.getElementById("studyCardConcepts");
    if (conceptsEl) conceptsEl.innerHTML = concepts.slice(0, 3).map((c) =>
      `<li><strong>${escapeHtml(c.name)}:</strong> ${escapeHtml(c.text)} <a href="${c.href}">Seekho →</a></li>`).join("");
    titleEl.textContent = pick.title;
    textEl.textContent = pick.text;
    linkEl.href = pick.href;
    linkEl.textContent = "Study mein padho →";
  }

  function renderVerdictCard(a, rsRank) {
    const mtVerdict = detectMotherTight(state.dailyBars || []);
    const grid = document.getElementById("verdictGrid");
    if (!grid) return;
    const p = motherTightTradePlan(a.mentor?.tradePlan || {}, mtVerdict);
    const sig = document.getElementById("verdictSignal");
    if (sig) sig.textContent = a.buySell?.actionSignal || a.mentor?.verdict || "--";
    const cells = [
      { k: "Price", v: fmtInr(a.lastBar.close), c: "var(--accent)" },
      { k: p.motherTight ? "Entry (Mother High)" : "Entry (Pivot)", v: p.pivot ? fmtInr(p.pivot) : "--", c: "var(--green)" },
      { k: "Stop Loss", v: p.stop ? fmtInr(p.stop) : "--", c: "var(--red)" },
      { k: "Risk", v: p.riskPct != null ? p.riskPct.toFixed(1) + "%" : "--", c: (p.riskPct ?? 99) <= 8 ? "var(--green)" : "var(--amber)" },
      { k: "RS Rank (vs Nifty)", v: rsRank != null ? rsRank + " / 99" : "--", c: rsRank >= 80 ? "var(--green)" : "var(--text)" },
      { k: "Trend Template", v: a.passedCount + " / 8", c: a.allTrendPass ? "var(--green)" : "var(--amber)" },
      { k: "Stage", v: a.stage?.name || "--", c: "var(--text)" },
      { k: "Verdict", v: a.mentor?.verdict || "--", c: "var(--accent)" },
      { k: "Mother Tight", v: mtVerdict ? `${mtVerdict.status} · Risk ${mtVerdict.riskPct.toFixed(1)}%` : "Nahi dikha", c: mtVerdict?.fresh ? "var(--green)" : "var(--text)" }
    ];
    grid.innerHTML = cells.map((c) => `<div class="level-cell"><span>${escapeHtml(c.k)}</span><strong style="color:${c.c}">${escapeHtml(String(c.v))}</strong></div>`).join("");
    if (window.BullopediaAddInfo) window.BullopediaAddInfo.setDetailSymbol(a.symbol);
    renderEarnings(a.symbol);
    renderMinerviniGyaan(a, rsRank);
    renderStudyCard(a, rsRank);
  }
  function renderHero(a) {
    document.getElementById("heroSymbol").textContent = a.symbol;
    document.getElementById("heroName").textContent = a.name;
    document.getElementById("heroSector").textContent = state.stockMeta.sector || "NSE Equity";

    const stageEl = document.getElementById("heroStageBadge");
    stageEl.textContent = a.stage.name;
    stageEl.className = "stage-badge stage-" + (a.stage.code || 1);

    const baseBadge = document.getElementById("heroBaseBadge");
    if (baseBadge && a.baseCount) {
      baseBadge.textContent = a.baseCount.label;
      baseBadge.style.color = a.baseCount.number <= 2 ? "var(--green)" : a.baseCount.number === 3 ? "var(--amber)" : "var(--red)";
    }

    const hpEl = document.getElementById("heroPrice");
    const prevPx = Number(hpEl.dataset.px || 0), newPx = Number(a.lastBar.close);
    if (prevPx && newPx !== prevPx && hpEl.dataset.sym === a.symbol && Math.abs(newPx / prevPx - 1) < 0.05) {
      animateLivePrice(prevPx, newPx, (px, done) => { hpEl.textContent = fmtInr(done ? newPx : px); }, "heroAnimRaf");
    } else {
      hpEl.textContent = fmtInr(newPx);
    }
    if (prevPx && newPx !== prevPx && hpEl.dataset.sym === a.symbol) {
      hpEl.classList.remove("bp-flash-up", "bp-flash-down");
      void hpEl.offsetWidth;
      hpEl.classList.add(newPx > prevPx ? "bp-flash-up" : "bp-flash-down");
    }
    hpEl.dataset.px = newPx; hpEl.dataset.sym = a.symbol;
    const chEl = document.getElementById("heroChange");
    chEl.textContent = `${a.changePct >= 0 ? "+" : ""}${a.changePct.toFixed(2)}%`;
    chEl.className = "price-change " + (a.changePct >= 0 ? "up" : "down");

    const live = state.liveQuote?.symbol === state.symbol ? state.liveQuote : null;
    document.getElementById("heroDate").textContent = live && live.sessionDate === a.lastBar.time
      ? `${getIstClock().regularHours ? "Near-live" : "Last session"} · ${a.lastBar.time} · ${formatIstClockTime(live.marketTime)}`
      : `NSE Close · ${a.lastBar.time}`;

    const trendEl = document.getElementById("heroTrendScore");
    trendEl.textContent = `${a.passedCount} / 8`;
    trendEl.style.color = a.allTrendPass ? "var(--green)" : a.passedCount >= 6 ? "var(--amber)" : "var(--red)";

    const rsRank = rsRankFor(a.symbol, a.rs?.rsScore ?? null);
    const rsEl = document.getElementById("heroRsScore");
    rsEl.textContent = rsRank != null ? `${rsRank} / 99` : "N/A";
    rsEl.style.color = rsRank >= 80 ? "var(--green)" : rsRank >= 70 ? "var(--accent)" : "var(--amber)";
    renderVerdictCard(a, rsRank);

    const tight = computeTightnessAndEntry(state.dailyBars, a);
    const vcpEl = document.getElementById("heroVcpScore");
    vcpEl.textContent = tight.tightnessScore != null ? `${tight.tightnessScore}/100` : a.vcp.quality;
    vcpEl.style.color = (tight.tightnessScore ?? 0) >= 70 ? "var(--green)" : "var(--text-muted)";

    const vBox = document.getElementById("heroVerdictBox");
    vBox.className = `verdict-box tone-${a.mentor.verdictTone}`;
    document.getElementById("heroVerdict").textContent = a.mentor.verdict;
    renderFivePillars(a);
    renderBullopediaAnalysis(a);
    updateWatchlistAddButton();
  }

  function getActiveWatchlist() {
    return state.watchlists.find((list) => list.id === state.activeWatchlistId) || state.watchlists[0];
  }

  function saveWatchlists() {
    try {
      localStorage.setItem(STORAGE_WATCHLISTS_KEY, JSON.stringify({
        version: 1,
        activeWatchlistId: state.activeWatchlistId,
        lists: state.watchlists.map(({ id, name, symbols, notes }) => ({ id, name, symbols, notes: notes || {} }))
      }));
      state.watchlistStorageError = "";
      return true;
    } catch (error) {
      state.watchlistStorageError = `Could not save watchlists on this device: ${error.message || "browser storage is unavailable"}`;
      return false;
    }
  }

  function loadWatchlists() {
    try {
      const saved = localStorage.getItem(STORAGE_WATCHLISTS_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed?.lists)) throw new Error("Saved watchlist data has an invalid format.");
      const lists = parsed.lists
        .filter((list) => typeof list?.id === "string" && typeof list?.name === "string" && Array.isArray(list.symbols))
        .map((list) => ({
          id: list.id,
          name: list.name.trim().slice(0, 32) || "Watchlist",
          symbols: [...new Set(list.symbols
            .filter((symbol) => typeof symbol === "string" && symbol.trim())
            .map((symbol) => symbol.trim().toUpperCase()))],
          notes: (list.notes && typeof list.notes === "object" && !Array.isArray(list.notes))
            ? Object.fromEntries(Object.entries(list.notes)
                .filter(([k, v]) => typeof k === "string" && typeof v === "string" && v.trim())
                .map(([k, v]) => [k.trim().toUpperCase(), v.trim().slice(0, 140)]))
            : {}
        }));
      state.watchlists = lists.length ? lists : [{ id: "main", name: "Main Watchlist", symbols: [] }];
      state.activeWatchlistId = state.watchlists.some((list) => list.id === parsed.activeWatchlistId)
        ? parsed.activeWatchlistId
        : state.watchlists[0].id;
    } catch (error) {
      state.watchlistStorageError = `Saved watchlists could not be read: ${error.message || "invalid browser data"}`;
    }
  }

  function renderWatchlistControls() {
    if (!watchlistSelect) return;
    watchlistSelect.innerHTML = state.watchlists.map((list) =>
      `<option value="${escapeHtml(list.id)}"${list.id === state.activeWatchlistId ? " selected" : ""}>${escapeHtml(list.name)}</option>`
    ).join("");
    const deleteBtn = document.getElementById("deleteWatchlistBtn");
    if (deleteBtn) deleteBtn.disabled = state.watchlists.length <= 1;
    if (watchlistSort) watchlistSort.value = state.watchlistSort;
    document.querySelectorAll("[data-watch-filter]").forEach((button) => {
      const active = button.dataset.watchFilter === state.watchlistFilter;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
  }

  function formatWatchlistVolume(value) {
    if (value == null || !Number.isFinite(Number(value))) return "--";
    return Number(value).toLocaleString("en-IN", { notation: "compact", maximumFractionDigits: 1 });
  }

  function getWatchlistMeta(symbol) {
    const stocks = state.nseUniverse || window.NSE_STOCKS || [];
    return stocks.find((stock) => stock.symbol === symbol) ||
      (state.stockMeta?.symbol === symbol ? state.stockMeta : { symbol, name: symbol.replace(/\.NS$/, ""), sector: "NSE Equity" });
  }

  function getVisibleWatchlistRows() {
    const list = getActiveWatchlist();
    if (!list) return [];
    const search = state.watchlistSearch.trim().toLowerCase();
    let rows = list.symbols.map((symbol) => ({
      symbol,
      quote: state.watchlistQuotes.get(symbol),
      error: state.watchlistQuoteErrors.get(symbol),
      meta: getWatchlistMeta(symbol)
    }));

    if (search) {
      rows = rows.filter(({ symbol, meta }) =>
        symbol.toLowerCase().includes(search) || String(meta.name || meta.longName || "").toLowerCase().includes(search)
      );
    }
    if (/^[1-4]$/.test(state.watchlistFilter)) {
      rows = rows.filter(({ quote }) => String(quote?.stageCode) === state.watchlistFilter);
    } else if (state.watchlistFilter === "VCP") {
      rows = rows.filter(({ quote }) => quote?.vcpDetected === true);
    } else if (state.watchlistFilter === "BREAKOUT") {
      rows = rows.filter(({ quote }) => quote?.breakoutReady === true);
    }

    const direction = state.watchlistSort === "order" || state.watchlistSort === "symbol" ? 1 : -1;
    const sortKeys = { price: "price", change: "changePct", rs: "rsRank", volume: "volume" };
    if (state.watchlistSort === "symbol") {
      rows.sort((a, b) => a.symbol.localeCompare(b.symbol));
    } else if (sortKeys[state.watchlistSort]) {
      const key = sortKeys[state.watchlistSort];
      rows.sort((a, b) => {
        const left = a.quote?.[key];
        const right = b.quote?.[key];
        if (left == null) return right == null ? 0 : 1;
        if (right == null) return -1;
        return (left - right) * direction;
      });
    }
    return rows;
  }

  function renderWatchlistRows() {
    if (!watchlistRows || !watchlistEmptyState) return;
    const list = getActiveWatchlist();
    if (!list) return;
    const visibleRows = getVisibleWatchlistRows();
    const busy = state.watchlistLoading;
    watchlistRows.innerHTML = visibleRows.map(({ symbol, quote, error, meta }) => {
      const orderIndex = list.symbols.indexOf(symbol);
      const change = quote?.changePct;
      const changeText = change == null ? "--" : `${change >= 0 ? "+" : ""}${change.toFixed(2)}%`;
      const setup = quote?.setup || (error ? "Unavailable" : busy ? "Loading…" : "--");
      const changeClass = change == null ? "watch-neutral" : change >= 0 ? "watch-up" : "watch-down";
      const setupClass = quote?.breakoutReady ? "watch-up" : /SELL|AVOID/i.test(setup) ? "watch-down" : "watch-neutral";
      const stageText = quote?.stageCode ? `Stage ${quote.stageCode}` : "--";
      const asOf = quote?.asOf ? ` · ${quote.asOf}` : "";
      const reorderDisabled = state.watchlistSort !== "order";
      return `<tr class="watchlist-click-row" data-open-symbol="${escapeHtml(symbol)}">
        <td data-label="Symbol"><button type="button" class="watchlist-symbol" data-open-symbol="${escapeHtml(symbol)}" title="Open ${escapeHtml(symbol)} in the analyzer">${escapeHtml(symbol.replace(/\.NS$/, ""))}</button><span class="watchlist-asof">${escapeHtml(asOf)}</span></td>
        <td data-label="Company Name">${escapeHtml(meta.name || meta.longName || symbol.replace(/\.NS$/, ""))}${list.notes?.[symbol] ? `<span class="watchlist-note">📝 ${escapeHtml(list.notes[symbol])}</span>` : ""}</td>
        <td data-label="LTP" class="watchlist-number">${quote?.price == null ? "--" : fmtInr(quote.price)}</td>
        <td data-label="Change %" class="${changeClass}">${changeText}</td>
        <td data-label="Volume" class="watchlist-number">${quote ? formatWatchlistVolume(quote.volume) : "--"}</td>
        <td data-label="RS Rank" class="watchlist-number">${quote?.rsRank == null ? "--" : `${quote.rsRank} / 99`}</td>
        <td data-label="Weinstein Stage"><span class="watchlist-stage stage-${quote?.stageCode || 0}">${stageText}</span></td>
        <td data-label="Setup Status"><span class="${setupClass}">${escapeHtml(setup)}</span></td>
        <td data-label="Order / Remove" class="watchlist-row-actions">
          <button type="button" class="watchlist-icon-btn" data-move-symbol="${escapeHtml(symbol)}" data-move-by="-1" aria-label="Move ${escapeHtml(symbol)} up" title="Move up" ${orderIndex <= 0 || reorderDisabled ? "disabled" : ""}>↑</button>
          <button type="button" class="watchlist-icon-btn" data-move-symbol="${escapeHtml(symbol)}" data-move-by="1" aria-label="Move ${escapeHtml(symbol)} down" title="Move down" ${orderIndex >= list.symbols.length - 1 || reorderDisabled ? "disabled" : ""}>↓</button>
          <button type="button" class="watchlist-remove-btn" data-note-symbol="${escapeHtml(symbol)}" aria-label="Apna note ${escapeHtml(symbol)}">✎ Note</button>
          <button type="button" class="watchlist-remove-btn" data-remove-symbol="${escapeHtml(symbol)}" aria-label="Remove ${escapeHtml(symbol)}">Remove</button>
        </td>
      </tr>`;
    }).join("");

    if (list.symbols.length === 0) {
      watchlistEmptyState.textContent = "This watchlist is empty. Search for a stock and use ⭐ Add to Watchlist in its analyzer.";
      watchlistEmptyState.classList.remove("hidden");
    } else if (visibleRows.length === 0) {
      watchlistEmptyState.textContent = busy ? "Loading market data…" : "No stocks match this search or filter.";
      watchlistEmptyState.classList.remove("hidden");
    } else {
      watchlistEmptyState.classList.add("hidden");
    }
    if (watchlistStatus) {
      if (state.watchlistStorageError) {
        watchlistStatus.textContent = state.watchlistStorageError;
        watchlistStatus.classList.add("watchlist-status-error");
      } else {
        watchlistStatus.classList.remove("watchlist-status-error");
        const count = list.symbols.length;
        const loaded = list.symbols.filter((symbol) => state.watchlistQuotes.has(symbol)).length;
        const failed = list.symbols.filter((symbol) => state.watchlistQuoteErrors.has(symbol)).length;
        const dates = list.symbols.map((symbol) => state.watchlistQuotes.get(symbol)?.asOf).filter(Boolean).sort();
        const dateText = dates.length ? ` · latest bar ${dates[dates.length - 1]}` : "";
        watchlistStatus.textContent = busy
          ? `Updating market data… ${loaded}/${count}`
          : failed
            ? `${loaded}/${count} quotes loaded · ${failed} unavailable${dateText}`
            : `${count} stock${count === 1 ? "" : "s"} · near-live prices${dateText}`;
      }
    }
  }

  function renderWatchlistPanel() {
    renderWatchlistControls();
    renderWatchlistRows();
    updateWatchlistAddButton();
  }

  async function loadWatchlistQuote(symbol, refresh = false, benchmarkBars = null) {
    const meta = getWatchlistMeta(symbol);
    const [parsed, niftyBars] = await Promise.all([
      fetchChartBars(symbol, "10y", { refresh }),
      benchmarkBars ? Promise.resolve(benchmarkBars) : ensureNiftyBars("10y", { refresh })
    ]);
    if (!Array.isArray(parsed?.bars) || parsed.bars.length < 2) throw new Error("Not enough daily price history is available.");
    const analysis = window.MinerviniEngine.analyzeMinervini(parsed.bars, niftyBars, {
      ...meta,
      symbol,
      name: meta.name || meta.longName || symbol.replace(/\.NS$/, "")
    });
    const bar = analysis.lastBar;
    if (!bar || bar.close == null || !Number.isFinite(Number(bar.close))) throw new Error("The latest daily price is unavailable.");
    const setup = analysis.buySell?.actionSignal || "--";
    return {
      price: Number(bar.close),
      changePct: analysis.changePct != null && Number.isFinite(Number(analysis.changePct)) ? Number(analysis.changePct) : null,
      volume: Number.isFinite(Number(bar.volume)) ? Number(bar.volume) : null,
      rsRank: analysis.rs?.rsScore != null && Number.isFinite(Number(analysis.rs.rsScore)) ? Number(analysis.rs.rsScore) : null,
      stageCode: Number(analysis.stage?.code) || null,
      setup,
      vcpDetected: analysis.vcp?.detected === true,
      breakoutReady: setup === "BUY NOW" || setup === "BUY ON VOLUME",
      asOf: bar.time || ""
    };
  }

  async function refreshWatchlistQuotes(force = false) {
    const requestId = ++state.watchlistLoadRequestId;
    const list = getActiveWatchlist();
    if (!list || !list.symbols.length) {
      state.watchlistLoading = false;
      renderWatchlistRows();
      return;
    }
    const symbols = list.symbols.filter((symbol) => force || !state.watchlistQuotes.has(symbol));
    if (!symbols.length) {
      state.watchlistLoading = false;
      renderWatchlistRows();
      return;
    }
    state.watchlistLoading = true;
    symbols.forEach((symbol) => state.watchlistQuoteErrors.delete(symbol));
    renderWatchlistRows();
    let benchmarkBars = null;
    try {
      benchmarkBars = await ensureNiftyBars("10y", { refresh: force });
    } catch (error) {
      console.warn("Could not load Nifty benchmark data for watchlist RS values:", error);
    }
    let cursor = 0;
    const workers = Array.from({ length: Math.min(4, symbols.length) }, async () => {
      while (cursor < symbols.length) {
        const symbol = symbols[cursor++];
        try {
          const quote = await loadWatchlistQuote(symbol, force, benchmarkBars);
          state.watchlistQuotes.set(symbol, quote);
          state.watchlistQuoteErrors.delete(symbol);
        } catch (error) {
          state.watchlistQuoteErrors.set(symbol, error.message || "Market data unavailable.");
          console.warn(`Could not load watchlist data for ${symbol}:`, error);
        }
        renderWatchlistRows();
      }
    });
    try {
      await Promise.all(workers);
      // Overlay near-live prices on the daily-history quotes in one batch
      // request, so watchlist prices are current even when the snapshot
      // behind the RS/setup fields is a day or two old.
      try {
        const liveQuotes = await fetchTradingViewQuotes(list.symbols);
        if (requestId === state.watchlistLoadRequestId) {
          for (const [symbol, live] of liveQuotes) {
            const existing = state.watchlistQuotes.get(symbol);
            if (!existing) continue;
            state.watchlistQuotes.set(symbol, {
              ...existing,
              price: live.price,
              changePct: live.changePct ?? existing.changePct,
              volume: live.bars[0]?.volume ?? existing.volume,
              asOf: live.sessionDate
            });
          }
        }
      } catch {}
    } finally {
      if (requestId === state.watchlistLoadRequestId) {
        state.watchlistLoading = false;
        renderWatchlistRows();
      }
    }
  }

  function updateWatchlistAddButton() {
    if (!addToWatchlistBtn) return;
    const list = getActiveWatchlist();
    const included = Boolean(state.analysis && list?.symbols.includes(state.analysis.symbol));
    addToWatchlistBtn.disabled = !state.analysis || included;
    addToWatchlistBtn.classList.toggle("is-added", included);
    addToWatchlistBtn.setAttribute("aria-pressed", String(included));
    addToWatchlistBtn.textContent = included ? `✓ In ${list.name}` : "⭐ Add to Watchlist";
    addToWatchlistBtn.title = included ? "This stock is already in the selected watchlist." : `Add ${state.symbol} to ${list?.name || "the selected watchlist"}`;
  }

  // v198 Apna note: stock kyun dala, chhota note watchlist ke saath
  // phone par save. Khali chhodo toh note delete, stock rehta hai.
  function editWatchlistNote(symbol) {
    const list = getActiveWatchlist();
    if (!list || !symbol) return;
    if (!list.notes) list.notes = {};
    const current = list.notes[symbol] || "";
    const entered = window.prompt(
      `${symbol.replace(/\.NS$/, "")} — Apna note (kyun dala?)\nKhali chhod ke OK = note delete`,
      current
    );
    if (entered == null) return;
    const clean = entered.trim().slice(0, 140);
    if (clean) list.notes[symbol] = clean;
    else delete list.notes[symbol];
    saveWatchlists();
    renderWatchlistPanel();
  }

  function addCurrentStockToWatchlist() {
    const list = getActiveWatchlist();
    if (!list || !state.analysis) return;
    if (!list.symbols.includes(state.analysis.symbol)) {
      list.symbols.push(state.analysis.symbol);
      saveWatchlists();
      renderWatchlistPanel();
      editWatchlistNote(state.analysis.symbol);
    }
    renderWatchlistPanel();
    if (!personalWatchlistPanel?.classList.contains("hidden")) refreshWatchlistQuotes();
  }

  function showWatchlistView() {
    if (!personalWatchlistPanel?.classList.contains("hidden")) return;
    const viewNodes = [
      document.getElementById("minerviniBuySection"),
      document.getElementById("bullopediaIntelligencePanel"),
      document.querySelector(".quick-bar"),
      document.getElementById("radarSection"),
      document.getElementById("alertBanner"),
      document.getElementById("heroStrip"),
      document.querySelector(".workspace")
    ].filter(Boolean);
    state.watchlistSavedVisibility = viewNodes.map((node) => [node, node.classList.contains("hidden")]);
    personalWatchlistTab?.setAttribute("aria-selected", "true");
    personalWatchlistTab?.classList.add("active");
    document.querySelectorAll(".bullopedia-tab-btn").forEach((button) => {
      if (button !== personalWatchlistTab) button.classList.remove("active");
    });
    viewNodes.forEach((node) => node.classList.add("hidden"));
    personalWatchlistPanel?.classList.remove("hidden");
    renderWatchlistPanel();
    refreshWatchlistQuotes();
  }

  function showAnalyzerView() {
    if (personalWatchlistPanel?.classList.contains("hidden")) return;
    personalWatchlistTab?.setAttribute("aria-selected", "false");
    personalWatchlistTab?.classList.remove("active");
    personalWatchlistPanel?.classList.add("hidden");
    state.watchlistSavedVisibility?.forEach(([node, wasHidden]) => node.classList.toggle("hidden", wasHidden));
    state.watchlistSavedVisibility = null;
  }

  function createWatchlist(name) {
    const cleanName = name.trim().slice(0, 32);
    if (!cleanName) return;
    if (state.watchlists.some((list) => list.name.toLowerCase() === cleanName.toLowerCase())) {
      if (watchlistStatus) {
        watchlistStatus.textContent = "A watchlist with that name already exists.";
        watchlistStatus.classList.add("watchlist-status-error");
      }
      return;
    }
    const id = window.crypto?.randomUUID?.() || `watchlist-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    state.watchlists.push({ id, name: cleanName, symbols: [] });
    state.activeWatchlistId = id;
    saveWatchlists();
    renderWatchlistPanel();
  }

  function handleWatchlistPanelClick(event) {
    const noteButton = event.target.closest("[data-note-symbol]");
    if (noteButton) {
      editWatchlistNote(noteButton.dataset.noteSymbol);
      return;
    }
    const removeButton = event.target.closest("[data-remove-symbol]");
    if (removeButton) {
      const list = getActiveWatchlist();
      list.symbols = list.symbols.filter((symbol) => symbol !== removeButton.dataset.removeSymbol);
      if (list.notes) delete list.notes[removeButton.dataset.removeSymbol];
      saveWatchlists();
      renderWatchlistPanel();
      return;
    }
    const moveButton = event.target.closest("[data-move-symbol]");
    if (!removeButton && !moveButton) {
      const openButton = event.target.closest("[data-open-symbol]");
      if (openButton) {
        selectStock(getWatchlistMeta(openButton.dataset.openSymbol));
        return;
      }
    }
    if (moveButton && state.watchlistSort === "order") {
      const list = getActiveWatchlist();
      const index = list.symbols.indexOf(moveButton.dataset.moveSymbol);
      const next = index + Number(moveButton.dataset.moveBy);
      if (index >= 0 && next >= 0 && next < list.symbols.length) {
        [list.symbols[index], list.symbols[next]] = [list.symbols[next], list.symbols[index]];
        saveWatchlists();
        renderWatchlistPanel();
      }
    }
  }

  function initializeWatchlistEvents() {
    loadWatchlists();
    renderWatchlistPanel();
    personalWatchlistTab?.addEventListener("click", showWatchlistView);
    document.getElementById("bullopediaTabs")?.addEventListener("click", (event) => {
      if (event.target.closest("[data-bp-tab]")) showAnalyzerView();
    });
    addToWatchlistBtn?.addEventListener("click", addCurrentStockToWatchlist);
    personalWatchlistPanel?.addEventListener("click", handleWatchlistPanelClick);
    watchlistSelect?.addEventListener("change", () => {
      state.activeWatchlistId = watchlistSelect.value;
      saveWatchlists();
      renderWatchlistPanel();
      refreshWatchlistQuotes();
    });
    document.getElementById("createWatchlistBtn")?.addEventListener("click", () => {
      const input = document.getElementById("newWatchlistName");
      createWatchlist(input?.value || "");
      if (input) input.value = "";
    });
    document.getElementById("newWatchlistName")?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        document.getElementById("createWatchlistBtn")?.click();
      }
    });
    document.getElementById("deleteWatchlistBtn")?.addEventListener("click", () => {
      if (state.watchlists.length <= 1) return;
      state.watchlists = state.watchlists.filter((list) => list.id !== state.activeWatchlistId);
      state.activeWatchlistId = state.watchlists[0].id;
      saveWatchlists();
      renderWatchlistPanel();
      refreshWatchlistQuotes();
    });
    document.getElementById("refreshWatchlistBtn")?.addEventListener("click", () => refreshWatchlistQuotes(true));
    watchlistSearchInput?.addEventListener("input", () => {
      state.watchlistSearch = watchlistSearchInput.value;
      renderWatchlistRows();
    });
    watchlistSort?.addEventListener("change", () => {
      state.watchlistSort = watchlistSort.value;
      renderWatchlistRows();
    });
    document.querySelectorAll("[data-watch-filter]").forEach((button) => {
      button.addEventListener("click", () => {
        state.watchlistFilter = button.dataset.watchFilter;
        renderWatchlistPanel();
      });
    });
  }

  function renderCleanBreakdown(a, studyBox, patterns = state.patterns) {
    if (!studyBox) return;
    const stepsEl = document.getElementById("studyStepsList");
    const knEl = document.getElementById("studyKeyNumbers");
    const lessonsEl = document.getElementById("studyLessonsList");
    const takeawayEl = document.getElementById("studyTakeawayText");
    if (!stepsEl || !knEl || !lessonsEl || !takeawayEl) return;

    const stepsToRender = [...studyBox.steps];
    if (patterns?.primaryType === "cup" && patterns?.cupHandle) {
      stepsToRender[1] = {
        title: "Cup & Handle Structure",
        text: `Rounded -${patterns.cupHandle.cupDepthPct.toFixed(1)}% cup recovering to ₹${patterns.cupHandle.rimPrice.toFixed(0)}, followed by a tight -${patterns.cupHandle.handleDepthPct.toFixed(1)}% upper-half handle.`
      };
    } else if (patterns?.primaryType === "flag" && patterns?.flagPattern) {
      stepsToRender[1] = {
        title: patterns.flagPattern.isHighTight ? "High Tight Flag (Power Play)" : "Bull Flag Consolidation",
        text: `+${patterns.flagPattern.poleGainPct.toFixed(0)}% flagpole surge in ${patterns.flagPattern.poleDays} days, now consolidating inside a tight -${patterns.flagPattern.flagDepthPct.toFixed(1)}% flag channel.`
      };
    } else if (patterns?.primaryPatternName) {
      stepsToRender[1] = {
        title: patterns.primaryPatternName.charAt(0) + patterns.primaryPatternName.slice(1).toLowerCase() + " Structure",
        text: `Ek best pattern: ${patterns.primaryPatternName} (score ${patterns.primaryScore}/100 ke aas-paas). Chart par Pattern (ek best) on karke drawing dekho.`
      };
    }

    stepsEl.innerHTML = stepsToRender
      .map(
        (s, idx) => `
      <div class="study-step-item">
        <div class="study-step-num">${idx + 1}</div>
        <div class="study-step-body">
          <strong>${escapeHtml(s.title)}</strong>
          <span>${escapeHtml(s.text)}</span>
        </div>
      </div>`
      )
      .join("");

    const kn = studyBox.keyNumbers;
    knEl.innerHTML = `
      <div class="kn-cell">
        <div class="kn-label">Base Range</div>
        <div class="kn-val">${escapeHtml(kn.baseRange)}</div>
      </div>
      <div class="kn-cell">
        <div class="kn-label">${escapeHtml(kn.midLabel)}</div>
        <div class="kn-val">${escapeHtml(kn.midValue)}</div>
      </div>
      <div class="kn-highlight">
        <div class="kn-label">${escapeHtml(kn.rightLabel)}</div>
        <div class="kn-val">${escapeHtml(kn.rightValue)}</div>
        <small>${escapeHtml(kn.rightSub)}</small>
      </div>
    `;

    lessonsEl.innerHTML = studyBox.lessons
      .map((l) => `<li><span>✅</span><span>${escapeHtml(l)}</span></li>`)
      .join("");

    takeawayEl.textContent = studyBox.takeaway;
  }

  function syncTimeframeButtons() {
    document.querySelectorAll(".tf-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tf === state.timeframe);
    });
  }

  function applyMinerviniTechnicalSetup(event) {
    state.minerviniTech = !state.minerviniTech;
    syncTechButtonStates();
    document.body.classList.toggle("minervini-tech-on", state.minerviniTech);
    const toggleIdsToEnable = [
      "togEma10",
      "togEma20",
      "togSma50",
      "togSma150",
      "togSma200",
      "togVolAvg",
      "togVcpLines"
    ];

    if (state.minerviniTech) {
      // ON: pehle wale toggle yaad rakho, phir guru setup lagao.
      state._preMinTechToggles = {};
      for (const id of toggleIdsToEnable) {
        const el = document.getElementById(id);
        if (el) {
          state._preMinTechToggles[id] = Boolean(el.checked);
          el.checked = true;
        }
      }
    } else if (state._preMinTechToggles) {
      // OFF: jo toggle pehle jaise the, wapas waisi hi — zabardasti ON nahi.
      for (const id of toggleIdsToEnable) {
        const el = document.getElementById(id);
        if (el && id in state._preMinTechToggles) el.checked = state._preMinTechToggles[id];
      }
      state._preMinTechToggles = null;
    }

    // Minervini Technical sirf drawing/toggles badalta hai, timeframe nahi.
    saveCurrentViewPrefs();
    syncTimeframeButtons();

    if (state.analysis) {
      renderCharts(state.analysis);
    }
  }

  document.getElementById("minerviniTechBtn")?.addEventListener("click", applyMinerviniTechnicalSetup);


  state.bullopediaTech = true;
  document.getElementById("bullopediaTechBtn")?.addEventListener("click", (event) => {
    state.bullopediaTech = !state.bullopediaTech;
    event.currentTarget.classList.toggle("bp-tech-on", state.bullopediaTech);
    event.currentTarget.setAttribute("aria-pressed", String(state.bullopediaTech));
    saveCurrentViewPrefs();
    if (state.analysis) renderCharts(state.analysis);
  });


  // v194 smooth opening: chart library (~bhari) opening ke raaste me nahi.
  // Pehle head se defer load hota tha aur splash/scan se bandwidth+CPU
  // ladta tha. Ab page khulne ke baad idle me, ya chart pehle chahiye
  // toh turant wahi load hoke chart ban jata hai.
  let _chartLibPromise = null;
  function ensureChartLib() {
    if (typeof LightweightCharts !== "undefined") return Promise.resolve();
    if (_chartLibPromise) return _chartLibPromise;
    _chartLibPromise = new Promise((resolve) => {
      const sc = document.createElement("script");
      sc.src = "https://unpkg.com/lightweight-charts@4.2.1/dist/lightweight-charts.standalone.production.js";
      sc.onload = () => resolve();
      sc.onerror = () => { _chartLibPromise = null; resolve(); };
      document.head.appendChild(sc);
    });
    return _chartLibPromise;
  }
  window.__bpEnsureChartLib = ensureChartLib;

  function renderCharts(a, studyBox = state.studyBox, patterns = state.patterns) {
    const mainContainer = document.getElementById("mainChart");
    const rsContainer = document.getElementById("rsChart");
    const overlaySvg = document.getElementById("chartOverlaySvg");
    const topTicker = document.getElementById("chartTopTicker");
    const studyBanner = document.getElementById("chartStudyBanner");
    if (!mainContainer || !rsContainer) return;
    if (typeof LightweightCharts === "undefined") { ensureChartLib().then(() => { if (state.analysis) renderCharts(state.analysis); }); return; }
    // v180 chart animation: sirf stock/timeframe badle tab smooth reveal,
    // live refresh par baar-baar nahi (chart atakna/jump nahi chaiya).
    const chartAnimKey = state.symbol + "|" + state.timeframe;
    if (state._chartAnimKey !== chartAnimKey && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      state._chartAnimKey = chartAnimKey;
      mainContainer.classList.remove("bp-chart-reveal");
      void mainContainer.offsetWidth;
      mainContainer.classList.add("bp-chart-reveal");
    }

    const isClean = !state.minerviniTech; // Minervini Technical shows full SEPA study drawing
    const cleanTvOn = document.body.classList.contains("clean-tv"); // Clean TV = sirf saaf chart, koi drawing nahi
    const showPatterns = !cleanTvOn && Boolean(document.getElementById("togPatterns")?.checked) && !isMonthlyTf() && !isYearlyTf();
    function isMonthlyTf(){return state.timeframe==="M";}
    function isYearlyTf(){return state.timeframe==="Y";}

    // Auto refresh/full render par bhi viewport wahi rahe — chart jump na kare.
    let savedVisibleRange = null;
    try { savedVisibleRange = state.mainChart?.timeScale().getVisibleLogicalRange() || null; } catch {}
    const savedRangeSymbol = state.chartLiveRefs?.symbol, savedRangeTf = state.chartLiveRefs?.timeframe;
    if (state.mainChart) {
      state.mainChart.remove();
      state.mainChart = null;
    }
    state.chartLiveRefs = null;
    if (state.rsChart) {
      state.rsChart.remove();
      state.rsChart = null;
    }
    if (overlaySvg) overlaySvg.innerHTML = "";

    const tf = state.timeframe;
    const isWeekly = tf === "W";
    const isMonthly = tf === "M";
    const isYearly = tf === "Y";
    const dailyBars = state.dailyBars;
    let yearlyLoading = false;
    let displayBars;
    if (isYearly) {
      const cleanSym = String(state.symbol || a.symbol || "").replace(/\.NS$/i, "");
      const cachedYearly = yearlyBarsCache.get(cleanSym);
      if (cachedYearly?.length) {
        // Study Replay: future yearly candle nahi dikhegi — study saal
        // se pehle ke saal cache se, study saal local sliced daily se.
        const cutoff = dailyBars[dailyBars.length - 1]?.time || "";
        const inStudy = state.fullDailyBars?.length && state.studyIndex < state.fullDailyBars.length - 1;
        const usable = inStudy ? cachedYearly.filter((b) => b.time < cutoff.slice(0, 4) + "-01-01") : cachedYearly;
        displayBars = mergeYearlyWithLocal(usable, dailyBars);
      } else {
        displayBars = toYearlyBars(dailyBars);
        yearlyLoading = !yearlyFetchFailed.has(cleanSym) && !yearlyFetchDone.has(cleanSym);
        if (yearlyLoading) fetchYearlyHistory(state.symbol || a.symbol);
      }
    } else {
      displayBars = isMonthly
        ? toMonthlyBars(dailyBars)
        : isWeekly
        ? window.MinerviniEngine.toWeeklyBars(dailyBars)
        : dailyBars;
    }
    if (!displayBars.length) return;

    const tightMetrics = computeTightnessAndEntry(dailyBars, a);
    // v183: Pattern (ek best) timeframe ke hisaab se — Weekly chart par
    // Weekly pattern, Daily par Daily. Pehle Weekly par Daily drawing banti thi.
    const tfPatterns = (!isMonthly && !isYearly)
      ? window.MinerviniEngine.detectChartPatterns(displayBars, null, { timeframe: isWeekly ? "W" : "D" })
      : patterns;
    const bpLogic = detectBullopediaSetupLogic(displayBars, a, tfPatterns);
    const patternNoteEl = document.getElementById("patternNote");
    if (patternNoteEl) {
      const patOn = Boolean(document.getElementById("togPatterns")?.checked);
      patternNoteEl.textContent = (isMonthly || isYearly)
        ? "Pattern Daily/Weekly par dikhega"
        : tfPatterns?.primaryPatternName
          ? `Ek best: ${tfPatterns.primaryPatternName}${patOn ? "" : " (on karo, drawing dikhegi)"}`
          : "Koi saaf pattern nahi — galat naam nahi dikhayenge";
      patternNoteEl.classList.remove("hidden");
    }

    const tightnessPillEl = document.getElementById("vcpTightnessPill");
    if (tightnessPillEl) {
      const legsStr = a.vcp?.contractions?.length
        ? a.vcp.contractions.map((c, idx) => `T${idx + 1} -${c.depthPct.toFixed(0)}%`).join(" → ")
        : "No multi-leg VCP";
      tightnessPillEl.textContent = `VCP Tightness: ${tightMetrics.tightnessScore != null ? `${tightMetrics.tightnessScore}/100` : "--"} (${legsStr})`;
    }

    const savedListEl = document.getElementById("savedDrawingsList");
    if (savedListEl) {
      const items = getStockDrawings(state.symbol);
      savedListEl.innerHTML = items.map((d, i) => `
        <span class="saved-drawing-chip">
          ${d.type === "hline" ? `Level ₹${Number(d.price).toFixed(0)}` : `Trend ${i + 1}`}
          <input type="color" value="${d.color || "#2962ff"}" data-edit-color="${d.id}" title="Colour badlo" />
          <button type="button" data-delete-drawing="${d.id}" title="Delete">✕</button>
        </span>`).join("");
    }
    const drawHintEl = document.getElementById("drawingStatusHint");
    const savedList = getStockDrawings(state.symbol);
    if (drawHintEl) {
      drawHintEl.textContent = state.drawMode === "trend"
        ? (state.draftTrendStart ? "Trendline: Tap end point on chart" : "Trendline: Tap start point on chart")
        : state.drawMode === "hline"
        ? "H-Level: Tap on chart to place line"
        : `Saved Drawings: ${savedList.length}`;
    }

    function calcSma(arr, p) {
      const out = [];
      let sum = 0;
      for (let i = 0; i < arr.length; i++) {
        sum += arr[i].close;
        if (i >= p) sum -= arr[i - p].close;
        if (i >= p - 1) out.push({ time: arr[i].time, value: sum / p });
      }
      return out;
    }
    function calcEma(arr, p) {
      const out = [];
      if (arr.length < p) return out;
      const k = 2 / (p + 1);
      let s = 0;
      for (let i = 0; i < p; i++) s += arr[i].close;
      let prev = s / p;
      out.push({ time: arr[p - 1].time, value: prev });
      for (let i = p; i < arr.length; i++) {
        prev = arr[i].close * k + prev * (1 - k);
        out.push({ time: arr[i].time, value: prev });
      }
      return out;
    }

    const barsToShow = isYearly || isMonthly ? displayBars.length : isWeekly ? Math.ceil(state.visibleDays / 5) : state.visibleDays;
    const chart = LightweightCharts.createChart(mainContainer, {
      layout: {
        background: { color: "#0a0a0a" },
        textColor: "#787b86",
        fontSize: 11,
        fontFamily: "-apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: "rgba(42, 46, 57, 0.16)" }
      },
      crosshair: {
        mode: LightweightCharts.CrosshairMode.Normal,
        vertLine: { color: "#758696", width: 1, style: LightweightCharts.LineStyle.Dashed, labelBackgroundColor: "#363a45" },
        horzLine: { color: "#758696", width: 1, style: LightweightCharts.LineStyle.Dashed, labelBackgroundColor: "#363a45" }
      },
      rightPriceScale: {
        borderColor: "rgba(42, 46, 57, 0.6)",
        scaleMargins: { top: 0.07, bottom: 0.20 }
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: { time: true, price: true }, mouseWheel: true, pinch: true },
      timeScale: { borderColor: "rgba(42, 46, 57, 0.6)", timeVisible: false, rightOffset: 6, barSpacing: Math.max(3, Math.min(14, (mainContainer.clientWidth || 360) / Math.max(10, Math.min(barsToShow, displayBars.length)))), minBarSpacing: 2.5 }
    });
    state.mainChart = chart;
    // v177: iPhone Safari pinch ko page-zoom bana deta tha — chart par
    // gesture roko, pinch chart ko mile. Zoom button bhi: ungli se na
    // ho toh + / − / ⟲ pakka chalega.
    const stopPageGesture = (ev) => { ev.preventDefault(); };
    mainContainer.ongesturestart = stopPageGesture;
    mainContainer.ongesturechange = stopPageGesture;
    mainContainer.ongestureend = stopPageGesture;
    const zoomBy = (factor) => {
      const r = chart.timeScale().getVisibleLogicalRange();
      if (!r) return;
      const span = Math.max(8, Math.min(displayBars.length, (r.to - r.from) * factor));
      chart.timeScale().setVisibleLogicalRange({ from: r.to - span, to: r.to });
    };
    const zin = document.getElementById("chartZoomIn");
    const zout = document.getElementById("chartZoomOut");
    const zreset = document.getElementById("chartZoomReset");
    if (zin) zin.onclick = () => zoomBy(0.68);
    if (zout) zout.onclick = () => zoomBy(1.5);
    if (zreset) zreset.onclick = () => {
      try { chart.priceScale("right").applyOptions({ autoScale: true }); } catch {}
      const n = displayBars.length;
      const show = Math.min(n, Math.max(20, barsToShow));
      chart.timeScale().setVisibleLogicalRange({ from: n - show, to: n + 6 });
    };

    // Price scale sirf dikh rahi candle + Entry/SL ke hisaab se (v134).
    // Pehle poori history (PARAS 600-2100) scale phaila deti thi,
    // candle upar chipak jaati thi aur neeche khaali kaala reh jaata tha.
    function visibleBarsSlice() {
      const range = chart.timeScale().getVisibleLogicalRange();
      if (range && isFinite(range.from) && isFinite(range.to)) {
        const from = Math.max(0, Math.floor(range.from));
        const to = Math.min(displayBars.length, Math.ceil(range.to));
        if (to - from >= 5) return displayBars.slice(from, to);
      }
      return displayBars.slice(-Math.min(barsToShow, displayBars.length));
    }
    function candleAutoscale() {
      const vis = visibleBarsSlice();
      if (!vis.length) return null;
      let lo = Math.min(...vis.map((b) => b.low));
      let hi = Math.max(...vis.map((b) => b.high));
      for (const v of [a.vcp?.pivotPrice, a.buySell?.sell?.hardStop, displayBars[displayBars.length - 1]?.close]) {
        if (v > 0 && isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      }
      const pad = Math.max((hi - lo) * 0.04, hi * 0.005);
      return { priceRange: { minValue: lo - pad, maxValue: hi + pad } };
    }
    function volumeAutoscale() {
      const vis = visibleBarsSlice();
      const maxVol = Math.max(1, ...vis.map((b) => b.volume || 0));
      return { priceRange: { minValue: 0, maxValue: maxVol * 1.15 } };
    }

    const candleSeries = chart.addCandlestickSeries({
      autoscaleInfoProvider: candleAutoscale,
      upColor: "#26a69a",
      downColor: "#ef5350",
      borderVisible: false,
      wickUpColor: "#26a69a",
      wickDownColor: "#ef5350",
      lastValueVisible: false,
      priceLineVisible: false
    });
    candleSeries.setData(displayBars.map((b) => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close })));

    const volSeries = chart.addHistogramSeries({
      autoscaleInfoProvider: volumeAutoscale,
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
      lastValueVisible: false,
      priceLineVisible: false
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.815, bottom: 0.005 },
      borderVisible: false
    });
    volSeries.setData(
      displayBars.map((b) => ({
        time: b.time,
        value: b.volume,
        color: b.close >= b.open ? "rgba(8, 153, 129, 0.45)" : "rgba(242, 54, 69, 0.45)"
      }))
    );

    const ema10Period = isYearly ? 2 : isMonthly ? 1 : isWeekly ? 2 : 10;
    const ema20Period = isYearly ? 3 : isMonthly ? 2 : isWeekly ? 4 : 20;
    const sma50Period = isYearly ? 5 : isMonthly ? 3 : isWeekly ? 10 : 50;
    const sma150Period = isYearly ? 8 : isMonthly ? 7 : isWeekly ? 30 : 150;
    const sma200Period = isYearly ? 10 : isWeekly ? 40 : isMonthly ? 10 : 200;
    const tfUnit = isYearly ? "Y" : isMonthly ? "M" : isWeekly ? "W" : "D";
    const maLabels = isWeekly || isMonthly || isYearly ? {
      togEma10: ema10Period > 1 ? `${ema10Period}${tfUnit} EMA` : "10 EMA (Daily)", togEma20: `${ema20Period}${tfUnit} EMA`,
      togSma50: `${sma50Period}${tfUnit} SMA`, togSma150: `${sma150Period}${tfUnit} SMA`,
      togSma200: `${sma200Period}${tfUnit} SMA`, togVolAvg: `${isYearly ? 5 : isMonthly ? 3 : 10}${tfUnit} Vol Avg`
    } : { togEma10: "10 EMA", togEma20: "20 EMA", togSma50: "50 SMA", togSma150: "150 SMA", togSma200: "200 SMA", togVolAvg: "50D Vol Avg" };
    document.querySelectorAll(".ma-label").forEach((el) => { if (maLabels[el.dataset.ma]) el.textContent = maLabels[el.dataset.ma]; });
    const tfNoteEl = document.getElementById("tfDrawingNote");
    if (tfNoteEl) {
      const showNote = isMonthly || isYearly;
      tfNoteEl.classList.toggle("hidden", !showNote);
      if (showNote) tfNoteEl.textContent = `${isYearly ? "12 Month" : "Monthly"} par Pattern/Consolidation drawing Daily/Weekly par dikhega — yahan MA (asli period label ke saath) + Entry/SL/Price hai.`;
    }

    const maUpdaters = [];
    if (document.getElementById("togVolAvg")?.checked) {
      const volAvgOut = [];
      let vSum = 0;
      const vp = isYearly ? 5 : isMonthly ? 3 : isWeekly ? 10 : 50;
      for (let i = 0; i < displayBars.length; i++) {
        vSum += displayBars[i].volume;
        if (i >= vp) vSum -= displayBars[i - vp].volume;
        if (i >= vp - 1) volAvgOut.push({ time: displayBars[i].time, value: vSum / vp });
      }
      const volLine = chart.addLineSeries({
        priceScaleId: "volume",
        color: "rgba(209, 212, 220, 0.55)",
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        autoscaleInfoProvider: () => null
      });
      volLine.setData(volAvgOut);
      maUpdaters.push({ series: volLine, compute: (bars) => { const v = bars.slice(-vp); return v.length >= vp ? { time: bars[bars.length - 1].time, value: v.reduce((x, b) => x + (b.volume || 0), 0) / vp } : null; } });
    }

    // Thick & dark 10 EMA and 20 EMA lines
    if (document.getElementById("togEma10")?.checked && ema10Period > 1) {
      const e10 = chart.addLineSeries({ color: "rgba(245,158,11,0.75)", lineWidth: 1, priceLineVisible: false, lastValueVisible: false, autoscaleInfoProvider: () => null });
      e10.setData(calcEma(displayBars, ema10Period));
      maUpdaters.push({ series: e10, compute: (bars) => { const o = calcEma(bars, ema10Period); return o[o.length - 1] || null; } });
    }
    if (document.getElementById("togEma20")?.checked) {
      const e20 = chart.addLineSeries({ color: "rgba(41,98,255,0.75)", lineWidth: 1, priceLineVisible: false, lastValueVisible: false, autoscaleInfoProvider: () => null });
      e20.setData(calcEma(displayBars, ema20Period));
      maUpdaters.push({ series: e20, compute: (bars) => { const o = calcEma(bars, ema20Period); return o[o.length - 1] || null; } });
    }
    if (document.getElementById("togSma50")?.checked) {
      const s50 = chart.addLineSeries({ color: "rgba(171,71,188,0.7)", lineWidth: 1, priceLineVisible: false, lastValueVisible: false, autoscaleInfoProvider: () => null });
      s50.setData(calcSma(displayBars, sma50Period));
      maUpdaters.push({ series: s50, compute: (bars) => { const o = calcSma(bars, sma50Period); return o[o.length - 1] || null; } });
    }
    if (document.getElementById("togSma150")?.checked) {
      const s150 = chart.addLineSeries({ color: "rgba(255,112,67,0.7)", lineWidth: 1, priceLineVisible: false, lastValueVisible: false, autoscaleInfoProvider: () => null });
      s150.setData(calcSma(displayBars, sma150Period));
      maUpdaters.push({ series: s150, compute: (bars) => { const o = calcSma(bars, sma150Period); return o[o.length - 1] || null; } });
    }
    if (document.getElementById("togSma200")?.checked) {
      const s200 = chart.addLineSeries({ color: "rgba(120,123,134,0.8)", lineWidth: 1, priceLineVisible: false, lastValueVisible: false, autoscaleInfoProvider: () => null });
      s200.setData(calcSma(displayBars, sma200Period));
      maUpdaters.push({ series: s200, compute: (bars) => { const o = calcSma(bars, sma200Period); return o[o.length - 1] || null; } });
    }

    // v156: Clean TV = sirf saaf chart, saved H-Level bhi chhupega.
    for (const d of cleanTvOn ? [] : savedList) {
      if (d.type === "hline" && typeof d.price === "number" && isFinite(d.price)) {
        candleSeries.createPriceLine({
          price: d.price,
          color: d.color || "#2962ff",
          lineWidth: Math.max(1, Math.round(d.width || 1)),
          lineStyle: LightweightCharts.LineStyle.Solid,
          axisLabelVisible: true,
          title: `LVL ₹${d.price.toFixed(1)}`
        });
      }
    }

    const showDrawings = Boolean(document.getElementById("togVcpLines")?.checked);
    const showStageHist = !cleanTvOn && Boolean(document.getElementById("togStageMarkers")?.checked);
    const allMarkers = [];

    if (showStageHist && !isMonthly && !isYearly && window.MinerviniEngine.computeHistoricalMarkers) {
      // v175: Weekly par bhi S2/S3/S4 history (10/30/40 hafte SMA),
      // aur back history ke saare transition marker — peeche scroll
      // karne par bhi stage badlav dikhega.
      const p50 = isWeekly ? 10 : 50, p150 = isWeekly ? 30 : 150, p200 = isWeekly ? 40 : 200;
      const s50Arr = new Array(displayBars.length).fill(null);
      const s150Arr = new Array(displayBars.length).fill(null);
      const s200Arr = new Array(displayBars.length).fill(null);
      calcSma(displayBars, p50).forEach((pt, idx) => { s50Arr[idx + p50 - 1] = pt.value; });
      calcSma(displayBars, p150).forEach((pt, idx) => { s150Arr[idx + p150 - 1] = pt.value; });
      calcSma(displayBars, p200).forEach((pt, idx) => { s200Arr[idx + p200 - 1] = pt.value; });
      const stageMarkers = window.MinerviniEngine.computeHistoricalMarkers(displayBars, s50Arr, s150Arr, s200Arr);
      allMarkers.push(...stageMarkers);
    }

    {
      // Entry/SL/Price hamesha — VCP toggle sirf VCP drawing ke liye hai.
      // Fresh Mother Tight par Entry = mother high, SL = tight low.
      const mtPlan = (!isMonthly && !isYearly) ? detectMotherTight(displayBars, tf) : null;
      const entryPrice = mtPlan?.fresh ? mtPlan.entry : a.vcp.pivotPrice;
      const stopPrice = mtPlan?.fresh ? mtPlan.stop : a.buySell?.sell?.hardStop;
      let entryLine = null, slLine = null, priceLineRef = null;
      if (entryPrice) {
        entryLine = candleSeries.createPriceLine({
          price: entryPrice,
          color: "#00c853",
          lineWidth: 2,
          lineStyle: LightweightCharts.LineStyle.Solid,
          axisLabelVisible: true,
          title: "Entry"
        });
      }
      if (stopPrice) {
        slLine = candleSeries.createPriceLine({
          price: stopPrice,
          color: "#ff1744",
          lineWidth: 2,
          lineStyle: LightweightCharts.LineStyle.Solid,
          axisLabelVisible: true,
          title: "Stop Loss"
        });
      }
      const currentPrice = displayBars[displayBars.length - 1]?.close;
      if (currentPrice) {
        priceLineRef = candleSeries.createPriceLine({
          price: currentPrice,
          color: "#f97316",
          lineWidth: 2,
          lineStyle: LightweightCharts.LineStyle.Dotted,
          axisLabelVisible: true,
          title: "Price"
        });
      }

      state.chartLiveRefs = { symbol: state.symbol, timeframe: state.timeframe, chart, candle: candleSeries, vol: volSeries, priceLine: priceLineRef, entryLine, slLine, displayBars, maUpdaters, rsSeries: null };
      if (!cleanTvOn && showDrawings && !isMonthly && !isYearly && a.vcp.contractions.length) {
        a.vcp.contractions.forEach((c, idx) => {
          allMarkers.push({
            time: c.troughTime,
            position: "belowBar",
            color: "#38bdf8",
            shape: "arrowUp",
            size: 0.55,
            text: `T${idx + 1}`
          });
        });
      }
    }

    if (allMarkers.length) {
      allMarkers.sort((x, y) => (x.time < y.time ? -1 : x.time > y.time ? 1 : 0));
      const dedupMarkers = [];
      const seenTimes = new Set();
      for (const m of allMarkers) {
        const key = `${m.time}|${m.position}`;
        if (!seenTimes.has(key)) {
          seenTimes.add(key);
          dedupMarkers.push(m);
        }
      }
      candleSeries.setMarkers(dedupMarkers);
    }

    const tfTag = isYearly ? "12M" : isMonthly ? "M" : isWeekly ? "W" : "D";
    const lastDisp = displayBars[displayBars.length - 1];
    studyBanner?.classList.add("hidden");
    if (isClean && lastDisp) {
      chartHud?.classList.add("hidden");
      syncChartHudToggle(false);
      if (topTicker) {
        topTicker.innerHTML = `<strong>${escapeHtml(a.symbol.replace(".NS", ""))}</strong> · ${tfTag} · Stage ${escapeHtml(String(a.stage.code ?? ""))} · ${escapeHtml(String(bpLogic.setupName).replace(/^\d+\)\s*/, ""))}`;
        topTicker.classList.remove("hidden");
      }
    } else {
      topTicker?.classList.add("hidden");
      if (chartHud) {
        const legsText = a.vcp.contractions.length
          ? a.vcp.contractions.map((c, idx) => `T${idx + 1} -${c.depthPct.toFixed(1)}%`).join(" › ")
          : "";
        // Stage ka rang sach bole: Stage 2 hara, Stage 4 laal, Stage 3 peela.
        const stageColor = a.stage.code === 2 ? "#4ade80" : a.stage.code === 4 ? "#f87171" : a.stage.code === 3 ? "#fbbf24" : "#d4d4d4";
        const stageShort = a.stage.code != null ? `Stage ${a.stage.code}` : String(a.stage.name || "Stage --");
        const rsText = a.rs?.rsScore != null ? `RS ${a.rs.rsScore}` : "RS --";
        const legsShort = a.vcp.contractions.length
          ? `T ${a.vcp.contractions.map((c) => `-${c.depthPct.toFixed(1)}`).join(" › ")}`
          : "";
        const detailText = [legsShort, `Tight ${tightMetrics.tightnessScore ?? "--"}`].filter(Boolean).join(" · ");
        chartHud.title = `${a.stage.name} · TT ${a.passedCount ?? "--"}/8 · ${rsText}/99${legsText ? ` · ${legsText}` : ""} · Tightness ${tightMetrics.tightnessScore ?? "--"}/100`;
        chartHud.innerHTML = `
          <div class="chart-hud-line">
            <strong>${escapeHtml(String(a.symbol).replace(".NS", ""))} (${tfTag})</strong>
            <strong style="color:${stageColor}">${escapeHtml(stageShort)}</strong>
            <span>TT ${a.passedCount ?? "--"}/8 · ${rsText}</span>
          </div>
          <div class="chart-hud-line chart-hud-detail">${isWeekly || isMonthly || isYearly ? "Daily VCP · " : ""}${escapeHtml(detailText)}</div>
        `;
        chartHud.classList.toggle("hud-user-hidden", chartHudHidden);
        chartHud.classList.remove("hidden");
        syncChartHudToggle(!cleanTvOn);
      }
    }

    if (isYearly && isClean && topTicker) {
      topTicker.innerHTML = `<strong>${escapeHtml(String(a.symbol).replace(".NS", ""))}</strong> · 12M · ${displayBars.length} yearly candles${yearlyLoading ? " · history load ho raha hai…" : ""}`;
      topTicker.classList.remove("hidden");
    }
    if (displayBars.length > barsToShow) {
      chart.timeScale().setVisibleLogicalRange({
        from: displayBars.length - barsToShow,
        to: displayBars.length + 8
      });
    } else {
      chart.timeScale().fitContent();
    }
    // Visible range set hone ke baad scale dobara hisaab kare.
    candleSeries.applyOptions({ autoscaleInfoProvider: candleAutoscale });
    volSeries.applyOptions({ autoscaleInfoProvider: volumeAutoscale });
    chart.priceScale("right").applyOptions({ autoScale: true });

    function findNearestBarIdx(targetDate) {
      let best = 0;
      for (let i = 0; i < displayBars.length; i++) {
        if (displayBars[i].time <= targetDate) best = i;
        else break;
      }
      return best;
    }

    const stageStripStates = computeStageStripStates(dailyBars);
    let stageStripMappedCache = null; // v151: pan ke har frame par 2500 candle map nahi hoga
    let stageStripLastKey = ""; // v177: wahi range dobara mat banao, pan halka rahe
    function drawStageStrip(w, plotRight) {
      const strip = document.getElementById("stageStrip");
      const stripSvg = document.getElementById("stageStripSvg");
      if (!strip || !stripSvg) return;
      const show = !cleanTvOn && document.getElementById("togStageStrip")?.checked !== false;
      const stripRange = chart.timeScale().getVisibleLogicalRange();
      const stripKey = show + "|" + w + "|" + (stripRange ? Math.round(stripRange.from * 2) + ":" + Math.round(stripRange.to * 2) : "");
      if (stripKey === stageStripLastKey && stripSvg.innerHTML) return;
      stageStripLastKey = stripKey;
      strip.classList.toggle("hidden", !show);
      if (!show || !displayBars.length) { stripSvg.innerHTML = ""; return; }
      const colors = { "2": "#16a34a", "2A": "#86efac", side: "#eab308", imp: "#fca5a5", "4": "#dc2626", grey: "#52525b" };
      // Display candle ko us period ke aakhri daily din ka stage do,
      // taaki Weekly/Monthly par bhi patti candle se aligned rahe.
      if (!stageStripMappedCache) {
        const mapped = [];
        let dIdx = -1;
        for (let i = 0; i < displayBars.length; i++) {
          const nextTime = displayBars[i + 1]?.time;
          while (dIdx + 1 < dailyBars.length && (!nextTime || dailyBars[dIdx + 1].time < nextTime)) dIdx++;
          const inRange = dIdx >= 0 && dailyBars[dIdx].time >= displayBars[i].time.slice(0, 4) + "-01-01" &&
            (!isYearly || dailyBars[dIdx].time.slice(0, 4) === displayBars[i].time.slice(0, 4));
          mapped.push(inRange ? stageStripStates[dIdx] : { state: "grey", tight: false });
        }
        stageStripMappedCache = mapped;
      }
      const mapped = stageStripMappedCache;
      const parts = [`<rect x="0" y="4" width="${plotRight.toFixed(1)}" height="8" rx="3" fill="rgba(255,255,255,0.05)" />`];
      let i = 0;
      while (i < displayBars.length) {
        let j = i;
        while (j + 1 < displayBars.length && mapped[j + 1].state === mapped[i].state) j++;
        const x1 = chart.timeScale().logicalToCoordinate(i);
        const x2 = chart.timeScale().logicalToCoordinate(j);
        const xNext = chart.timeScale().logicalToCoordinate(j + 1);
        const xPrev = chart.timeScale().logicalToCoordinate(i - 1);
        if (x1 != null && x2 != null) {
          const halfR = xNext != null ? Math.abs(xNext - x2) / 2 : 4;
          const halfL = xPrev != null ? Math.abs(x1 - xPrev) / 2 : halfR;
          const left = Math.max(0, x1 - halfL);
          const right = Math.min(plotRight, x2 + halfR);
          if (right > left && right > 0 && left < plotRight) {
            parts.push(`<rect x="${left.toFixed(1)}" y="4" width="${(right - left).toFixed(1)}" height="8" fill="${colors[mapped[i].state] || colors.grey}" opacity="0.92" />`);
          }
        }
        i = j + 1;
      }
      // Neeli chhoti dash: uptrend mein tight din (sirf dikh rahi range).
      const visRange = chart.timeScale().getVisibleLogicalRange();
      const kFrom = visRange ? Math.max(0, Math.floor(visRange.from)) : 0;
      const kTo = visRange ? Math.min(displayBars.length - 1, Math.ceil(visRange.to)) : displayBars.length - 1;
      for (let k = kFrom; k <= kTo; k++) {
        if (!mapped[k].tight) continue;
        const x = chart.timeScale().logicalToCoordinate(k);
        if (x == null || x < 2 || x > plotRight - 2) continue;
        parts.push(`<rect x="${(x - 2.5).toFixed(1)}" y="0.5" width="5" height="2.5" rx="1" fill="#38bdf8" />`);
      }
      parts.push(`<text x="${(plotRight + 7).toFixed(1)}" y="11" fill="#a1a1aa" font-size="9" font-weight="700" font-family="-apple-system, Segoe UI, sans-serif">Stage</text>`);
      stripSvg.setAttribute("viewBox", `0 0 ${w} 14`);
      const html = parts.join("");
      if (stripSvg._lastHtml !== html) { stripSvg._lastHtml = html; stripSvg.innerHTML = html; }
    }

    // v151: overlay ke bhari hisaab ek baar, pan par sirf coordinate badle.
    let consolCache; let motherCache; let epCache; let motherTightCache;
    let basesCache; let mtHistCache;
    function drawCleanOverlay() {
      if (!overlaySvg) return;
      const currentSaved = getStockDrawings(state.symbol);
      if (!displayBars.length) {
        overlaySvg.innerHTML = "";
        return;
      }
      const w = mainContainer.clientWidth;
      const h = mainContainer.clientHeight;
      if (!w || !h) return;

      if (!drawCleanOverlay._noteDone) { drawCleanOverlay._noteDone = true; syncMotherTightNote(); }
      let svgParts = [];
      const plotRight = chart.timeScale().width() || w - 60;
      // v175 back-history: drawing sirf dikh rahi range me bane, taaki
      // peeche scroll karne par purane tool dikhen par chart saaf rahe.
      const visRangeNow = chart.timeScale().getVisibleLogicalRange();
      const visFrom = visRangeNow ? Math.floor(visRangeNow.from) : 0;
      const visTo = visRangeNow ? Math.ceil(visRangeNow.to) : displayBars.length - 1;
      const inView = (a, b) => b >= visFrom - 2 && a <= visTo + 2;


      const addLevelCallout = (price, text, color, fill) => {
        const y = candleSeries.priceToCoordinate(price);
        if (y == null || y < 12 || y > h - 24) return;
        const labelWidth = Math.min(154, Math.max(94, text.length * 6 + 16));
        const x = Math.max(12, plotRight - labelWidth - 8);
        svgParts.push(`
          <rect x="${x.toFixed(1)}" y="${(y - 11).toFixed(1)}" width="${labelWidth.toFixed(1)}" height="20" rx="5" fill="${fill}" stroke="${color}" stroke-width="1.2" />
          <text x="${(x + labelWidth / 2).toFixed(1)}" y="${(y + 3).toFixed(1)}" text-anchor="middle" fill="${color}" font-size="10" font-weight="800" font-family="Inter, Segoe UI, sans-serif">${text}</text>
        `);
      };

      // Entry/SL axis label hi kaafi — duplicate callout hata diya.

      const lastClose = displayBars[displayBars.length - 1]?.close;
      const pivot = Number(a.vcp?.pivotPrice || 0);
      const volumeRatio = Number(a.indicators?.current?.volRatio || 0);
      const triggerActive = a.buySell?.minerviniQualified &&
        a.buySell?.actionSignal === "BUY NOW" &&
        pivot > 0 &&
        lastClose >= pivot &&
        volumeRatio >= 1.35;
      if (!cleanTvOn && !isClean && !isWeekly && !isMonthly && !isYearly && triggerActive) {
        const lastBar = displayBars[displayBars.length - 1];
        const x = chart.timeScale().timeToCoordinate(lastBar.time);
        const y = candleSeries.priceToCoordinate(lastBar.high);
        if (x != null && y != null && x > 34) {
          const labelX = Math.max(8, Math.min(plotRight - 196, x - 124));
          const labelY = Math.max(54, y - 34);
          svgParts.push(`
            <defs><marker id="sepa-trigger-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L6,3 z" fill="#4ade80" /></marker></defs>
            <rect x="${labelX.toFixed(1)}" y="${labelY.toFixed(1)}" width="104" height="20" rx="6" fill="rgba(6, 40, 25, 0.82)" stroke="rgba(74,222,128,0.75)" stroke-width="1" />
            <text x="${(labelX + 52).toFixed(1)}" y="${(labelY + 13.5).toFixed(1)}" text-anchor="middle" fill="#bbf7d0" font-size="9" font-weight="800" font-family="Inter, Segoe UI, sans-serif">BUY · VOL OK</text>
            <line x1="${(labelX + 92).toFixed(1)}" y1="${(labelY + 20).toFixed(1)}" x2="${x.toFixed(1)}" y2="${(y - 4).toFixed(1)}" stroke="rgba(74,222,128,0.85)" stroke-width="1.2" marker-end="url(#sepa-trigger-arrow)" />
          `);
        }
      }

      // Bullopedia Technical drawing: Linear/Choppy Base + Consolidation box.
      // Daily/Weekly only — Monthly/12M par 5-6 candle ka "base" jhootha label deta tha.
      if (!cleanTvOn && state.bullopediaTech && !isMonthly && !isYearly && displayBars.length > 40) {
        // Linear / Choppy Base box+label — tools toggle (default ON).
        // OFF hides only this box; Consolidation ka apna alag toggle hai (v156).
        const showBaseBox = Boolean(document.getElementById("togBaseBox")?.checked);
        const linearSvgIndex = svgParts.length;
        // v175: lamba base + back-history ke purane base (gold box).
        if (basesCache === undefined) basesCache = detectHistoricalBases(displayBars, state.timeframe);
        const histBases = showBaseBox ? basesCache : [];
        const latestBase = histBases[histBases.length - 1];
        const baseCoversRecent = Boolean(latestBase && latestBase.end >= displayBars.length - (isWeekly ? 14 : 35));
        // Pehle wala sab-dikhne wala view: base box hamesha (toggle ON par),
        // consolidation mile toh woh iski jagah le leta hai — dohra nahi.
        if (showBaseBox && !baseCoversRecent) {
        const baseBars = displayBars.slice(-(isWeekly ? 12 : 30));
        const baseHigh = Math.max(...baseBars.map((b) => b.high));
        const baseLow = Math.min(...baseBars.map((b) => b.low));
        const lastClose = displayBars[displayBars.length - 1].close;
        const rangePct = lastClose > 0 ? ((baseHigh - baseLow) / lastClose) * 100 : 99;
        // 5-Pillar wala hi linear score — chart label aur checklist ek baat bole.
        const avgRangeB = baseBars.reduce((sum, b) => sum + (b.close > 0 ? ((b.high - b.low) / b.close) * 100 : 0), 0) / baseBars.length;
        const avgWickB = baseBars.reduce((sum, b) => { const r = b.high - b.low; return sum + (r > 0 ? (r - Math.abs(b.close - b.open)) / r : 0); }, 0) / baseBars.length;
        const linearScore = Math.max(0, Math.min(100, Math.round(115 - rangePct * 2.6 - avgRangeB * 7 - Math.max(0, avgWickB - 0.55) * 90)));
        // Trend bina base nahi: 50 DMA (Weekly par 10W SMA) ke neeche
        // tight range ko "Linear Base" bolna galat tha (548 stock aise the).
        const maBars = displayBars.slice(-(isWeekly ? 10 : 50));
        const ma50 = maBars.reduce((sum, b) => sum + b.close, 0) / maBars.length;
        const aboveMa = lastClose > ma50;
        const baseLabel = !aboveMa ? `Weak Base · ${isWeekly ? "10W" : "50 DMA"} neeche`
          : linearScore >= 60 ? `Linear Base ${rangePct.toFixed(0)}%`
          : `Choppy Base ${rangePct.toFixed(0)}%`;
        const baseColor = !aboveMa ? "#f87171" : "#fb923c";
        const x1 = chart.timeScale().timeToCoordinate(baseBars[0].time);
        const x2 = chart.timeScale().timeToCoordinate(baseBars[baseBars.length - 1].time);
        const y1 = candleSeries.priceToCoordinate(baseHigh);
        const y2 = candleSeries.priceToCoordinate(baseLow);
        if (x1 != null && x2 != null && y1 != null && y2 != null && x2 > x1) {
          svgParts.push(`
            <rect x="${Math.max(0, x1).toFixed(1)}" y="${y1.toFixed(1)}" width="${(Math.min(plotRight, x2) - Math.max(0, x1)).toFixed(1)}" height="${Math.max(4, y2 - y1).toFixed(1)}" fill="rgba(249,115,22,0.06)" stroke="rgba(249,115,22,0.65)" stroke-width="1" stroke-dasharray="5 4" />
            <text x="${(Math.max(0, x1) + 6).toFixed(1)}" y="${Math.max(14, y1 - 6).toFixed(1)}" fill="${baseColor}" font-size="10.5" font-weight="700" font-family="-apple-system, Segoe UI, sans-serif">${baseLabel}</text>
          `);
        }
        }
        // Gold base box: label "Base lo–hi · 47W", breakout candle par
        // "Weekly Base Breakout" (Daily par "Base Breakout"). Purane
        // base halke rang me, sirf dikh rahi range wale.
        for (const base of histBases) {
          if (!inView(base.start, base.breakoutIndex ?? base.end)) continue;
          const bx1 = chart.timeScale().logicalToCoordinate(base.start);
          const bx2 = chart.timeScale().logicalToCoordinate(base.end);
          const by1 = candleSeries.priceToCoordinate(base.hi);
          const by2 = candleSeries.priceToCoordinate(base.lo);
          if (bx1 == null || bx2 == null || by1 == null || by2 == null || bx2 <= bx1) continue;
          const isLatest = base === latestBase;
          const boxX = Math.max(0, bx1), boxR = Math.min(plotRight, bx2);
          if (boxR - boxX < 14) continue;
          svgParts.push(`
            <rect x="${boxX.toFixed(1)}" y="${by1.toFixed(1)}" width="${(boxR - boxX).toFixed(1)}" height="${Math.max(5, by2 - by1).toFixed(1)}" fill="rgba(212,175,55,${isLatest ? 0.08 : 0.045})" stroke="rgba(212,175,55,${isLatest ? 0.9 : 0.5})" stroke-width="${isLatest ? 1.3 : 1}" />
            ${boxR - boxX > 86 ? `<text x="${(boxX + 6).toFixed(1)}" y="${Math.max(13, by1 - 5).toFixed(1)}" fill="rgba(232,197,90,0.95)" font-size="9.5" font-weight="800" font-family="-apple-system, Segoe UI, sans-serif">Base ₹${Math.round(base.lo).toLocaleString("en-IN")}–₹${Math.round(base.hi).toLocaleString("en-IN")} · ${base.len}${isWeekly ? "W" : "D"}</text>` : ""}
          `);
          if (base.breakoutIndex != null && inView(base.breakoutIndex, base.breakoutIndex)) {
            const kx = chart.timeScale().logicalToCoordinate(base.breakoutIndex);
            const ky = candleSeries.priceToCoordinate(displayBars[base.breakoutIndex].high);
            if (kx != null && ky != null) {
              const lbl = isWeekly ? "Weekly Base Breakout ↑" : "Base Breakout ↑";
              svgParts.push(`<text x="${Math.max(70, Math.min(plotRight - 4, kx)).toFixed(1)}" y="${Math.max(13, ky - 8).toFixed(1)}" text-anchor="end" fill="#4ade80" font-size="9.5" font-weight="800" font-family="-apple-system, Segoe UI, sans-serif">${lbl}</text>`);
            }
          }
        }
        // Consolidation tight-range box (Haresh reference image): dashed
        // teal box around recent small tight candles above a rising 20 EMA.
        // Genuine base only (~11% of universe; ALIVUS-type 12% linear
        // bases included) — loose/choppy/downtrend = no box.
        const mtRawForChart = (!isMonthly && !isYearly)
          ? (motherTightCache !== undefined ? motherTightCache : (motherTightCache = detectMotherTight(displayBars, state.timeframe))) : null;
        const mtForChart = mtRawForChart?.fresh ? mtRawForChart : null;
        const showMotherTight = document.getElementById("togMotherTight")?.checked !== false;
        // Mother Tight zyada khaas pehchan hai — usi ka box, Consolidation
        // dohra box nahi banayega.
        const showConsolidation = document.getElementById("togConsolidation")?.checked !== false && !(showMotherTight && mtForChart);
        if (showConsolidation && !isMonthly && !isYearly && displayBars.length > 30) {
          // v175: consolidation poori history me (Daily + Weekly),
          // sirf dikh rahi range wale box bante hain.
          if (consolCache === undefined) consolCache = detectHistoricalConsolidations(displayBars, state.timeframe);
          const boxes = consolCache || [];
          const latestBox = boxes[boxes.length - 1];
          let splicedLinear = false;
          for (const best of boxes) {
            if (!inView(best.start, best.end)) continue;
            const cx1 = chart.timeScale().logicalToCoordinate(best.start);
            const cx2 = chart.timeScale().logicalToCoordinate(best.end);
            const cy1 = candleSeries.priceToCoordinate(best.hi);
            const cy2 = candleSeries.priceToCoordinate(best.lo);
            if (cx1 == null || cx2 == null || cy1 == null || cy2 == null || cx2 <= cx1 + 14) continue;
            const isLatest = best === latestBox && best.end >= displayBars.length - 3;
            if (isLatest && !splicedLinear && svgParts.length > linearSvgIndex && !baseCoversRecent) {
              svgParts.splice(linearSvgIndex, 1); splicedLinear = true;
            }
            const pad = 6;
            const boxX = Math.max(0, cx1 - pad), boxR = Math.min(plotRight, cx2 + pad);
            svgParts.push(`
              <rect x="${boxX.toFixed(1)}" y="${(cy1 - pad).toFixed(1)}" width="${(boxR - boxX).toFixed(1)}" height="${Math.max(6, cy2 - cy1 + pad * 2).toFixed(1)}" fill="rgba(45,212,191,${isLatest ? 0.05 : 0.03})" stroke="rgba(45,212,191,${isLatest ? 0.8 : 0.45})" stroke-width="1" stroke-dasharray="4 3" />
              ${boxR - boxX > 74 ? `<text x="${Math.max(2, Math.min(boxX, plotRight - 132)).toFixed(1)}" y="${Math.max(12, cy1 - pad - 4).toFixed(1)}" fill="rgba(45,212,191,0.92)" font-size="9" font-weight="700" font-family="-apple-system, Segoe UI, sans-serif">Consol. ${best.rangePct.toFixed(1)}%${isLatest ? ` · Tight ${tightMetrics.tightnessScore ?? "--"}` : ""}</text>` : ""}
            `);
            if (best.breakout && !triggerActive && inView(best.end + 1, best.end + 1)) {
              const bx = chart.timeScale().logicalToCoordinate(best.end + 1);
              const by = candleSeries.priceToCoordinate(displayBars[best.end + 1].high);
              if (bx != null && by != null) {
                svgParts.push(`<text x="${Math.min(plotRight - 4, bx).toFixed(1)}" y="${Math.max(12, by - 8).toFixed(1)}" text-anchor="end" fill="#34d399" font-size="9" font-weight="800" font-family="-apple-system, Segoe UI, sans-serif">BREAKOUT ↑</text>`);
              }
            }
          }
        }
      }


      // Mother Tight box: mother candle amber highlight + tight range teal
      // box + chhota label. Default ON, Clean TV mein chhupa, Daily+Weekly.
      if (!cleanTvOn && !isMonthly && !isYearly
          && document.getElementById("togMotherTight")?.checked !== false) {
        const mtRaw = motherTightCache !== undefined ? motherTightCache
          : (motherTightCache = detectMotherTight(displayBars, state.timeframe));
        const mt = mtRaw?.fresh ? mtRaw : null;
        if (mt) {
          const tx1 = chart.timeScale().logicalToCoordinate(mt.tightStart);
          const tx2 = chart.timeScale().logicalToCoordinate(mt.tightEnd);
          const ty1 = candleSeries.priceToCoordinate(mt.tightHigh);
          const ty2 = candleSeries.priceToCoordinate(mt.tightLow);
          const mx = chart.timeScale().logicalToCoordinate(mt.motherIndex);
          const my1 = candleSeries.priceToCoordinate(mt.mother.high);
          const my2 = candleSeries.priceToCoordinate(mt.mother.low);
          if (mx != null && my1 != null && my2 != null) {
            svgParts.push(`<rect x="${Math.max(0, mx - 6).toFixed(1)}" y="${(my1 - 2).toFixed(1)}" width="12" height="${Math.max(8, my2 - my1 + 4).toFixed(1)}" rx="2" fill="rgba(251,191,36,0.28)" stroke="rgba(251,191,36,1)" stroke-width="1.4" />`);
          }
          if (tx1 != null && tx2 != null && ty1 != null && ty2 != null && tx2 > tx1) {
            const pad = 6;
            const label = `${isWeekly ? "Weekly Mother Tight" : "Mother Tight"} · Entry ₹${mt.entry.toFixed(1)} · Risk ${mt.riskPct.toFixed(1)}%${mt.breakout ? " · Breakout ↑" : ""}`;
            svgParts.push(`
              <rect x="${Math.max(0, tx1 - pad).toFixed(1)}" y="${(ty1 - pad).toFixed(1)}" width="${(Math.min(plotRight, tx2 + pad) - Math.max(0, tx1 - pad)).toFixed(1)}" height="${Math.max(6, ty2 - ty1 + pad * 2).toFixed(1)}" fill="rgba(45,212,191,0.10)" stroke="rgba(45,212,191,1)" stroke-width="1.4" stroke-dasharray="4 3" />
              <text x="${Math.max(2, Math.min(tx1 - pad, plotRight - 210)).toFixed(1)}" y="${Math.max(12, ty1 - pad - 4).toFixed(1)}" fill="#2dd4bf" font-size="9.5" font-weight="800" font-family="-apple-system, Segoe UI, sans-serif">${label}</text>
            `);
          }
        }
        // v175: back history ke purane Mother Tight — halka box, chhota
        // label, fresh wale se dohra nahi.
        if (mtHistCache === undefined) mtHistCache = detectHistoricalMotherTights(displayBars, state.timeframe);
        for (const hmt of mtHistCache || []) {
          if (mt && hmt.motherIndex === mt.motherIndex) continue;
          if (!inView(hmt.motherIndex, hmt.tightEnd)) continue;
          const hx1 = chart.timeScale().logicalToCoordinate(hmt.tightStart);
          const hx2 = chart.timeScale().logicalToCoordinate(hmt.tightEnd);
          const hy1 = candleSeries.priceToCoordinate(hmt.tightHigh);
          const hy2 = candleSeries.priceToCoordinate(hmt.tightLow);
          const hmx = chart.timeScale().logicalToCoordinate(hmt.motherIndex);
          const hmy1 = candleSeries.priceToCoordinate(hmt.mother.high);
          const hmy2 = candleSeries.priceToCoordinate(hmt.mother.low);
          if (hmx != null && hmy1 != null && hmy2 != null) {
            svgParts.push(`<rect x="${Math.max(0, hmx - 5).toFixed(1)}" y="${(hmy1 - 2).toFixed(1)}" width="10" height="${Math.max(8, hmy2 - hmy1 + 4).toFixed(1)}" rx="2" fill="rgba(251,191,36,0.16)" stroke="rgba(251,191,36,0.6)" stroke-width="1" />`);
          }
          if (hx1 != null && hx2 != null && hy1 != null && hy2 != null && hx2 > hx1 + 10) {
            const pad = 5;
            const boxX = Math.max(0, hx1 - pad), boxR = Math.min(plotRight, hx2 + pad);
            svgParts.push(`
              <rect x="${boxX.toFixed(1)}" y="${(hy1 - pad).toFixed(1)}" width="${(boxR - boxX).toFixed(1)}" height="${Math.max(6, hy2 - hy1 + pad * 2).toFixed(1)}" fill="rgba(45,212,191,0.05)" stroke="rgba(45,212,191,0.55)" stroke-width="1" stroke-dasharray="4 3" />
              ${boxR - boxX > 64 ? `<text x="${Math.max(2, Math.min(boxX, plotRight - 96)).toFixed(1)}" y="${Math.max(12, hy1 - pad - 4).toFixed(1)}" fill="rgba(45,212,191,0.85)" font-size="8.5" font-weight="700" font-family="-apple-system, Segoe UI, sans-serif">Mother Tight${hmt.breakout ? " ↑" : ""}</text>` : ""}
            `);
          }
        }
      }

      // Mother Candle tool: default OFF, ON par sirf colour highlight.
      // Chart par koi text/label nahi — Haresh ki saaf hidayat.
      const motherNote = document.getElementById("motherCandleNote");
      const showMother = Boolean(document.getElementById("togMotherCandle")?.checked);
      if (!showMother || cleanTvOn) {
        motherNote?.classList.add("hidden");
      } else if (isMonthly || isYearly) {
        if (motherNote) {
          motherNote.textContent = "Mother Candle Daily/Weekly chart par dikhega";
          motherNote.classList.remove("hidden");
        }
      } else {
        // v175: Weekly par bhi, aur back history ki saari mother candle
        // (sirf rang highlight, chart par text nahi — Haresh ka rule).
        const foundList = motherCache !== undefined ? motherCache
          : (motherCache = detectHistoricalMotherCandles(displayBars, state.timeframe));
        const latest = foundList[foundList.length - 1];
        if (motherNote) {
          motherNote.textContent = latest
            ? `Mother ₹${latest.bar.high.toFixed(1)} · ${latest.insideCount} candle andar · history me ${foundList.length}`
            : "Mother candle nahi dikha";
          motherNote.classList.remove("hidden");
        }
        for (const found of foundList) {
          if (!inView(found.index, found.insideEnd)) continue;
          const mx1 = chart.timeScale().logicalToCoordinate(found.index);
          const mx2 = chart.timeScale().logicalToCoordinate(found.insideEnd);
          const my1 = candleSeries.priceToCoordinate(found.bar.high);
          const my2 = candleSeries.priceToCoordinate(found.bar.low);
          if (mx1 == null || mx2 == null || my1 == null || my2 == null || mx2 <= mx1) continue;
          const pad = 5;
          const boxX = Math.max(0, mx1 - pad);
          const boxW = Math.max(12, Math.min(plotRight, mx2 + pad) - boxX);
          const mxNext = chart.timeScale().logicalToCoordinate(found.index + 1);
          const halfCandle = Math.max(4, Math.min(9, mxNext != null ? Math.abs(mxNext - mx1) / 2 : 6));
          svgParts.push(`
            <rect x="${boxX.toFixed(1)}" y="${(my1 - pad).toFixed(1)}" width="${boxW.toFixed(1)}" height="${Math.max(8, my2 - my1 + pad * 2).toFixed(1)}" fill="rgba(251,191,36,0.035)" stroke="rgba(251,191,36,0.35)" stroke-width="1" stroke-dasharray="4 3" />
            <rect x="${Math.max(0, mx1 - halfCandle).toFixed(1)}" y="${(my1 - 2).toFixed(1)}" width="${(halfCandle * 2).toFixed(1)}" height="${Math.max(8, my2 - my1 + 4).toFixed(1)}" rx="2" fill="rgba(251,191,36,0.20)" stroke="rgba(251,191,36,0.95)" stroke-width="1.2" />
          `);
        }
      }

      // EP marker: pehle chart par dikhta tha, declutter mein gaya tha.
      // Chhota orange nishan EP candle ke upar, default ON (Tools toggle),
      // Clean TV mein chhupa. Bada pill nahi, Entry/SL/Price tag se door.
      const showEp = document.getElementById("togEpMarker")?.checked !== false;
      if (showEp && !cleanTvOn && !isMonthly && !isYearly) {
        // v175: EP poori history me, Weekly par bhi.
        const epList = epCache !== undefined ? epCache
          : (epCache = detectHistoricalEps(displayBars, state.timeframe));
        for (const epFound of epList) {
          if (!inView(epFound.index, epFound.index)) continue;
          const exRaw = chart.timeScale().logicalToCoordinate(epFound.index);
          const ey = candleSeries.priceToCoordinate(epFound.bar.high);
          if (exRaw == null || ey == null) continue;
          const ex = Math.max(12, Math.min(plotRight - 12, exRaw));
          const cy = ey > 66 ? ey - 16 : ey + 18;
          const stemY2 = ey > 66 ? cy + 9 : cy - 9;
          svgParts.push(`
            <line x1="${ex.toFixed(1)}" y1="${stemY2.toFixed(1)}" x2="${exRaw.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="rgba(249,115,22,0.8)" stroke-width="1" />
            <circle cx="${ex.toFixed(1)}" cy="${cy.toFixed(1)}" r="9" fill="#f97316" stroke="rgba(0,0,0,0.45)" stroke-width="1" />
            <text x="${ex.toFixed(1)}" y="${(cy + 3).toFixed(1)}" text-anchor="middle" fill="#fff" font-size="8" font-weight="800" font-family="-apple-system, Segoe UI, sans-serif">EP</text>
          `);
        }
      }

      // v156: Clean TV mein saved trendline bhi nahi dikhegi.
      for (const d of cleanTvOn ? [] : currentSaved) {
        if (d.type === "trend" && d.p1 && d.p2) {
          const x1 = chart.timeScale().logicalToCoordinate(findNearestBarIdx(d.p1.time));
          const x2 = chart.timeScale().logicalToCoordinate(findNearestBarIdx(d.p2.time));
          const y1 = candleSeries.priceToCoordinate(d.p1.price);
          const y2 = candleSeries.priceToCoordinate(d.p2.price);
          if (x1 != null && x2 != null && y1 != null && y2 != null) {
            svgParts.push(`
              <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"
                    stroke="${d.color || "#2962ff"}" stroke-width="${d.width || 1.5}" />
              <circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="4" fill="${d.color || "#2962ff"}" />
              <circle cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="4" fill="${d.color || "#2962ff"}" />
            `);
          }
        }
      }

      if (!cleanTvOn && state.draftTrendStart) {
        const xd = chart.timeScale().logicalToCoordinate(findNearestBarIdx(state.draftTrendStart.time));
        const yd = candleSeries.priceToCoordinate(state.draftTrendStart.price);
        if (xd != null && yd != null) {
          svgParts.push(`<circle cx="${xd.toFixed(1)}" cy="${yd.toFixed(1)}" r="5" fill="#fbbf24" />`);
        }
      }

      if (!cleanTvOn && showDrawings && !isMonthly && !isYearly && a.vcp.contractions && a.vcp.contractions.length) {
        const firstTrough = a.vcp.contractions[0];
        const lastTrough = a.vcp.contractions[a.vcp.contractions.length - 1];
        const xBaseStart = chart.timeScale().logicalToCoordinate(findNearestBarIdx(firstTrough.troughTime));
        const xBaseEnd = chart.timeScale().logicalToCoordinate(findNearestBarIdx(lastTrough.troughTime));
        const yBase = candleSeries.priceToCoordinate(Math.min(...a.vcp.contractions.map((c) => c.troughPrice)));
        if (xBaseStart != null && xBaseEnd != null && yBase != null && xBaseEnd > xBaseStart + 24) {
          const by = Math.min(h - 24, yBase + 22);
          const midX = (xBaseStart + xBaseEnd) / 2;
          svgParts.push(`
            <line x1="${xBaseStart.toFixed(1)}" y1="${by.toFixed(1)}" x2="${xBaseEnd.toFixed(1)}" y2="${by.toFixed(1)}"
                  stroke="rgba(226,232,240,0.75)" stroke-width="1" />
            <rect x="${(midX - 46).toFixed(1)}" y="${(by + 4).toFixed(1)}" width="92" height="15" rx="5" fill="rgba(2,132,199,0.72)" />
            <text x="${midX.toFixed(1)}" y="${(by + 14.5).toFixed(1)}" text-anchor="middle" fill="rgba(255,255,255,0.94)" font-size="8.5" font-weight="800" font-family="Inter, Segoe UI, sans-serif">VCP · ${tightMetrics.tightnessScore ?? "--"}/100</text>
          `);
        }
      }

      if (!cleanTvOn && showDrawings && !isMonthly && !isYearly && a.vcp?.isDryUp && a.vcp.contractions?.length >= 2) {
        const firstTrough = a.vcp.contractions[0];
        const lastTrough = a.vcp.contractions[a.vcp.contractions.length - 1];
        const xStart = chart.timeScale().logicalToCoordinate(findNearestBarIdx(firstTrough.troughTime));
        const xEnd = chart.timeScale().logicalToCoordinate(findNearestBarIdx(lastTrough.troughTime));
        const yVolume = Math.min(h - 18, h * 0.88);
        if (xStart != null && xEnd != null && xEnd > xStart + 36) {
          const midX = (xStart + xEnd) / 2;
          const labelWidth = 128;
          const labelX = Math.max(12, Math.min(plotRight - labelWidth, midX - labelWidth / 2));
          svgParts.push(`
            <defs><marker id="sepa-dryup-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L6,3 z" fill="#38bdf8" /></marker></defs>
            <rect x="${labelX.toFixed(1)}" y="${(yVolume - 29).toFixed(1)}" width="${labelWidth}" height="17" rx="6" fill="rgba(8, 47, 73, 0.72)" stroke="rgba(56,189,248,0.65)" stroke-width="1" />
            <text x="${(labelX + labelWidth / 2).toFixed(1)}" y="${(yVolume - 17.5).toFixed(1)}" text-anchor="middle" fill="#bae6fd" font-size="8.5" font-weight="800" font-family="Inter, Segoe UI, sans-serif">VOL DRY-UP ${a.vcp.dryUpPct.toFixed(0)}%</text>
            <line x1="${xStart.toFixed(1)}" y1="${yVolume.toFixed(1)}" x2="${xEnd.toFixed(1)}" y2="${yVolume.toFixed(1)}" stroke="rgba(56,189,248,0.8)" stroke-width="1.1" stroke-dasharray="4 3" marker-end="url(#sepa-dryup-arrow)" />
          `);
        }
      }

      if (showPatterns && tfPatterns?.primaryType === "cup" && tfPatterns?.cupHandle) {
        const ch = tfPatterns.cupHandle;
        const xL = chart.timeScale().logicalToCoordinate(findNearestBarIdx(ch.leftLipTime));
        const xB = chart.timeScale().logicalToCoordinate(findNearestBarIdx(ch.bottomTime));
        const xR = chart.timeScale().logicalToCoordinate(findNearestBarIdx(ch.rightLipTime));
        const yL = candleSeries.priceToCoordinate(ch.leftLipPrice);
        const yB = candleSeries.priceToCoordinate(ch.bottomPrice);
        const yR = candleSeries.priceToCoordinate(ch.rightLipPrice);
        if (xL != null && xB != null && xR != null && yL != null && yB != null && yR != null && xR > xL + 15) {
          const cy = 2 * yB - 0.5 * (yL + yR);
          const xH = chart.timeScale().logicalToCoordinate(findNearestBarIdx(ch.handleEndTime));
          const yHandleLow = candleSeries.priceToCoordinate(ch.handleLow);
          const yRim = candleSeries.priceToCoordinate(ch.rimPrice);
          svgParts.push(`
            <path d="M ${xL.toFixed(1)} ${yL.toFixed(1)} Q ${xB.toFixed(1)} ${cy.toFixed(1)} ${xR.toFixed(1)} ${yR.toFixed(1)}"
                  fill="rgba(56, 189, 248, 0.08)" stroke="#38bdf8" stroke-width="2" />
            <circle cx="${xL.toFixed(1)}" cy="${yL.toFixed(1)}" r="3.5" fill="#38bdf8" />
            <circle cx="${xR.toFixed(1)}" cy="${yR.toFixed(1)}" r="3.5" fill="#38bdf8" />
            <text x="${xB.toFixed(1)}" y="${(yB + 18).toFixed(1)}" text-anchor="middle" fill="#38bdf8" font-size="11" font-weight="800" font-family="-apple-system, Segoe UI, sans-serif">Cup &amp; Handle</text>
          `);
          if (yRim != null) {
            svgParts.push(`<line x1="${xL.toFixed(1)}" y1="${yRim.toFixed(1)}" x2="${plotRight}" y2="${yRim.toFixed(1)}" stroke="rgba(56,189,248,0.6)" stroke-width="1" stroke-dasharray="5 4" />`);
          }
          if (xH != null && yHandleLow != null && xH > xR + 6) {
            const hx = (xR + xH) / 2;
            svgParts.push(`
              <path d="M ${xR.toFixed(1)} ${yR.toFixed(1)} Q ${hx.toFixed(1)} ${(2 * yHandleLow - yR).toFixed(1)} ${xH.toFixed(1)} ${yHandleLow.toFixed(1)}"
                    fill="none" stroke="#fbbf24" stroke-width="2" />
              <text x="${hx.toFixed(1)}" y="${(yHandleLow + 16).toFixed(1)}" text-anchor="middle" fill="#fbbf24" font-size="10" font-weight="700" font-family="-apple-system, Segoe UI, sans-serif">Handle</text>
            `);
          }
        }
      }

      if (showPatterns && tfPatterns?.primaryType === "flag" && tfPatterns?.flagPattern) {
        const fl = tfPatterns.flagPattern;
        const xPS = chart.timeScale().logicalToCoordinate(findNearestBarIdx(fl.poleStartTime));
        const xPP = chart.timeScale().logicalToCoordinate(findNearestBarIdx(fl.polePeakTime));
        const yPS = candleSeries.priceToCoordinate(fl.poleStartPrice);
        const yPP = candleSeries.priceToCoordinate(fl.polePeakPrice);
        if (xPS != null && xPP != null && yPS != null && yPP != null) {
          const xFE = chart.timeScale().logicalToCoordinate(findNearestBarIdx(fl.flagEndTime));
          const yUpperEnd = candleSeries.priceToCoordinate(fl.upperEndPrice);
          const yLowerStart = candleSeries.priceToCoordinate(fl.lowerStartPrice);
          const yLowerEnd = candleSeries.priceToCoordinate(fl.lowerEndPrice);
          svgParts.push(`
            <line x1="${xPS.toFixed(1)}" y1="${yPS.toFixed(1)}" x2="${xPP.toFixed(1)}" y2="${yPP.toFixed(1)}"
                  stroke="#a855f7" stroke-width="2.5" />
          `);
          if (xFE != null && yUpperEnd != null && yLowerStart != null && yLowerEnd != null && xFE > xPP + 8) {
            svgParts.push(`
              <polygon points="${xPP.toFixed(1)},${yPP.toFixed(1)} ${xFE.toFixed(1)},${yUpperEnd.toFixed(1)} ${xFE.toFixed(1)},${yLowerEnd.toFixed(1)} ${xPP.toFixed(1)},${yLowerStart.toFixed(1)}"
                       fill="rgba(168,85,247,0.12)" stroke="#a855f7" stroke-width="1.5" />
              <text x="${((xPP + xFE) / 2).toFixed(1)}" y="${(Math.min(yPP, yUpperEnd) - 8).toFixed(1)}" text-anchor="middle" fill="#c084fc" font-size="11" font-weight="800" font-family="-apple-system, Segoe UI, sans-serif">${fl.isHighTight ? "High Tight Flag" : "Flag"} -${fl.flagDepthPct.toFixed(0)}%</text>
            `);
          }
        }
      }

      // v183: Double Bottom / Ascending Triangle / Inside Bar bhi detector
      // se aayenge, sirf jab wahi ek best primary ho. Pehle yahan alag
      // dheela hisaab tha jo girte stock par bhi naam chipka deta tha.
      if (showPatterns && tfPatterns?.primaryType === "doubleBottom" && tfPatterns.doubleBottom) {
        const db = tfPatterns.doubleBottom;
        const pts = [[db.low1Time, db.low1Price], [db.peakTime, db.peakPrice], [db.low2Time, db.low2Price]].map(([t, p]) => [
          chart.timeScale().logicalToCoordinate(findNearestBarIdx(t)),
          candleSeries.priceToCoordinate(p)
        ]);
        if (pts.every(([x, y]) => x != null && y != null) && pts[2][0] > pts[0][0] + 20) {
          svgParts.push(`
            <polyline points="${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}" fill="none" stroke="#22d3ee" stroke-width="2" />
            <line x1="${pts[0][0].toFixed(1)}" y1="${pts[1][1].toFixed(1)}" x2="${plotRight}" y2="${pts[1][1].toFixed(1)}" stroke="rgba(34,211,238,0.55)" stroke-width="1" stroke-dasharray="5 4" />
            <text x="${pts[1][0].toFixed(1)}" y="${(pts[1][1] - 8).toFixed(1)}" text-anchor="middle" fill="#22d3ee" font-size="11" font-weight="800" font-family="-apple-system, Segoe UI, sans-serif">Double Bottom</text>
          `);
        }
      }
      if (showPatterns && tfPatterns?.primaryType === "ascendingTriangle" && tfPatterns.ascendingTriangle) {
        const at = tfPatterns.ascendingTriangle;
        const x1 = chart.timeScale().logicalToCoordinate(findNearestBarIdx(at.startTime));
        const x2 = chart.timeScale().logicalToCoordinate(findNearestBarIdx(at.endTime));
        const yR = candleSeries.priceToCoordinate(at.resistance);
        const yL1 = candleSeries.priceToCoordinate(at.firstLow);
        const yL2 = candleSeries.priceToCoordinate(at.lastLow);
        if (x1 != null && x2 != null && yR != null && yL1 != null && yL2 != null && x2 > x1 + 20) {
          svgParts.push(`
            <polygon points="${x1.toFixed(1)},${yR.toFixed(1)} ${x2.toFixed(1)},${yR.toFixed(1)} ${x2.toFixed(1)},${yL2.toFixed(1)}" fill="rgba(251,191,36,0.08)" stroke="#fbbf24" stroke-width="1.5" />
            <line x1="${x1.toFixed(1)}" y1="${yL1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${yL2.toFixed(1)}" stroke="#fbbf24" stroke-width="1.5" />
            <text x="${((x1 + x2) / 2).toFixed(1)}" y="${(yR - 8).toFixed(1)}" text-anchor="middle" fill="#fbbf24" font-size="11" font-weight="800" font-family="-apple-system, Segoe UI, sans-serif">Ascending Triangle</text>
          `);
        }
      }
      if (showPatterns && tfPatterns?.primaryType === "insideBar" && tfPatterns.insideBar) {
        const ib = tfPatterns.insideBar;
        const x = chart.timeScale().logicalToCoordinate(findNearestBarIdx(ib.time));
        const y = candleSeries.priceToCoordinate(ib.high);
        if (x != null && y != null) {
          svgParts.push(`
            <circle cx="${x.toFixed(1)}" cy="${(y - 12).toFixed(1)}" r="4" fill="#e879f9" />
            <text x="${x.toFixed(1)}" y="${(y - 22).toFixed(1)}" text-anchor="middle" fill="#e879f9" font-size="10" font-weight="800" font-family="-apple-system, Segoe UI, sans-serif">Inside Bar</text>
          `);
        }
      }

      drawStageStrip(w, plotRight);
      overlaySvg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      const nextHtml = svgParts.join("");
      if (overlaySvg._lastHtml !== nextHtml) {
        overlaySvg._lastHtml = nextHtml;
        overlaySvg.innerHTML = nextHtml;
      }
    }

    drawCleanOverlay();
    let overlayQueued = false;
    state.redrawOverlay = () => {
      if (overlayQueued) return;
      overlayQueued = true;
      requestAnimationFrame(() => {
        overlayQueued = false;
        drawCleanOverlay();
      });
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
      state.redrawOverlay();
    });

    if (overlaySvg) {
      overlaySvg.classList.toggle("is-drawing", state.drawMode !== "none");
      // v152: drawing mode chart ko lock nahi karega. Tap = drawing,
      // drag = pan, do ungli = pinch zoom (TradingView jaisa). Drawing
      // complete hote hi mode auto-off, chart turant free.
      const gesturePointers = new Map();
      let gestureStart = null;
      let gestureRange = null;
      let gestureMoved = false;
      let pinchStartDist = 0;
      const endDrawingMode = () => {
        state.drawMode = "none";
        state.draftTrendStart = null;
        overlaySvg.classList.remove("is-drawing");
        document.querySelectorAll(".draw-btn").forEach((b) => b.classList.toggle("active", (b.dataset.draw || "none") === "none"));
      };
      const placeDrawing = (ev) => {
        if (state.drawMode === "none" || !displayBars.length) return;
        const rect = overlaySvg.getBoundingClientRect();
        const px = ev.clientX - rect.left;
        const py = ev.clientY - rect.top;
        const priceVal = candleSeries.coordinateToPrice(py);
        const logIdx = chart.timeScale().coordinateToLogical(px);
        if (priceVal == null || !isFinite(priceVal)) return;
        const barIdx = Math.max(0, Math.min(displayBars.length - 1, Math.round(logIdx ?? displayBars.length - 1)));
        const barTime = displayBars[barIdx].time;
        const list = getStockDrawings(state.symbol);
        if (state.drawMode === "hline") {
          list.push({ id: Date.now(), type: "hline", price: Number(priceVal.toFixed(2)),
            color: document.getElementById("drawColorInput")?.value || "#f97316",
            width: Number(document.getElementById("drawWidthSelect")?.value || 2) });
          setStockDrawings(state.symbol, list);
          endDrawingMode();
          renderCharts(a, studyBox, patterns);
        } else if (state.drawMode === "trend") {
          if (!state.draftTrendStart) {
            state.draftTrendStart = { time: barTime, price: Number(priceVal.toFixed(2)) };
            drawCleanOverlay();
            if (drawHintEl) drawHintEl.textContent = "Trendline: dusra point tap karo (drag = chart ghumega)";
          } else {
            list.push({ id: Date.now(), type: "trend", p1: state.draftTrendStart,
              p2: { time: barTime, price: Number(priceVal.toFixed(2)) },
              color: document.getElementById("drawColorInput")?.value || "#f97316",
              width: Number(document.getElementById("drawWidthSelect")?.value || 2) });
            setStockDrawings(state.symbol, list);
            endDrawingMode();
            drawCleanOverlay();
            if (drawHintEl) drawHintEl.textContent = `Saved Drawings: ${list.length} · chart free hai, drag karo`;
          }
        }
      };
      overlaySvg.onpointerdown = (ev) => {
        if (state.drawMode === "none") return;
        overlaySvg.setPointerCapture?.(ev.pointerId);
        gesturePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        gestureStart = { x: ev.clientX, y: ev.clientY, t: Date.now() };
        gestureRange = chart.timeScale().getVisibleLogicalRange();
        gestureMoved = false;
        if (gesturePointers.size === 2) {
          const pts = [...gesturePointers.values()];
          pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
          gestureMoved = true;
        }
      };
      overlaySvg.onpointermove = (ev) => {
        if (!gesturePointers.has(ev.pointerId) || !gestureRange) return;
        gesturePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        const span = gestureRange.to - gestureRange.from;
        if (gesturePointers.size === 2) {
          const pts = [...gesturePointers.values()];
          const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
          const scale = pinchStartDist / dist;
          const mid = (gestureRange.from + gestureRange.to) / 2;
          const nextSpan = Math.max(8, Math.min(displayBars.length, span * scale));
          chart.timeScale().setVisibleLogicalRange({ from: mid - nextSpan / 2, to: mid + nextSpan / 2 });
          gestureMoved = true;
          return;
        }
        const dx = ev.clientX - gestureStart.x;
        const dy = ev.clientY - gestureStart.y;
        if (Math.hypot(dx, dy) > 8) gestureMoved = true;
        if (!gestureMoved) return;
        const width = overlaySvg.getBoundingClientRect().width || 360;
        const shift = -(dx / width) * span;
        chart.timeScale().setVisibleLogicalRange({ from: gestureRange.from + shift, to: gestureRange.to + shift });
      };
      const gestureEnd = (ev) => {
        const wasTap = gesturePointers.size === 1 && !gestureMoved && gestureStart && Date.now() - gestureStart.t < 500;
        gesturePointers.delete(ev.pointerId);
        if (gesturePointers.size === 0) { gestureStart = null; gestureRange = null; }
        else { const pt = [...gesturePointers.values()][0]; gestureStart = { x: pt.x, y: pt.y, t: Date.now() }; gestureRange = chart.timeScale().getVisibleLogicalRange(); }
        if (wasTap) placeDrawing(ev);
      };
      overlaySvg.onpointerup = gestureEnd;
      overlaySvg.onpointercancel = (ev) => { gesturePointers.delete(ev.pointerId); gestureStart = null; gestureRange = null; };
    }

    const rsChart = LightweightCharts.createChart(rsContainer, {
      layout: { background: { color: "#0a0a0a" }, textColor: "#d1d4dc" },
      grid: { vertLines: { color: "rgba(42, 46, 57, 0.35)" }, horzLines: { color: "rgba(42, 46, 57, 0.35)" } },
      rightPriceScale: { borderColor: "#2a2e39" },
      timeScale: { borderColor: "#2a2e39", visible: false }
    });
    state.rsChart = rsChart;

    const bench = getBenchmarkForStock(state.stockMeta);
    const capRs = computeBenchmarkRsSeries(dailyBars, bench.bars, a.rs);
    const rsNoteEl = document.getElementById("rsLineNote");

    if (capRs.rsLine && capRs.rsLine.length) {
      const rsSeries = rsChart.addLineSeries({
        color: capRs.rsNewHigh ? "#26a69a" : "#2962ff",
        lineWidth: 2,
        priceLineVisible: false
      });
      rsSeries.setData(capRs.rsLine);
      if (state.chartLiveRefs) state.chartLiveRefs.rsSeries = rsSeries;

      const exText = capRs.excess12M != null
        ? `12M Excess (${capRs.excess12M >= 0 ? "+" : ""}${capRs.excess12M.toFixed(1)}%)`
        : "Cap RS";
      if (rsNoteEl) {
        rsNoteEl.textContent = (capRs.rsNewHigh
          ? `RS new 52W high · ${bench.label} · ${exText}`
          : `${bench.label} · ${exText}`) + (isWeekly || isMonthly || isYearly ? " · Daily RS line" : "");
      }

      const initRange = chart.timeScale().getVisibleLogicalRange();
      if (initRange && !isWeekly && !isMonthly && !isYearly) {
        rsChart.timeScale().setVisibleLogicalRange(initRange);
      } else {
        rsChart.timeScale().fitContent();
      }

      if (!isWeekly && !isMonthly && !isYearly) {
        let syncing = false;
        chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
          if (syncing || !range) return;
          syncing = true;
          rsChart.timeScale().setVisibleLogicalRange(range);
          syncing = false;
        });
      }
      } else if (rsNoteEl) {
      rsNoteEl.textContent = `Benchmark (${bench.label}) unavailable`;
    }
    if (savedVisibleRange && savedRangeSymbol === state.symbol && savedRangeTf === state.timeframe) {
      try { chart.timeScale().setVisibleLogicalRange(savedVisibleRange); } catch {}
    }
  }

  function renderMetrics(a) {
    const grid = document.getElementById("metricsGrid");
    if (!grid) return;
    const c = a.indicators.current;
    const tight = computeTightnessAndEntry(state.dailyBars, a);
    const metrics = [
      { k: "VCP Tightness Score", v: tight.tightnessScore != null ? `${tight.tightnessScore} / 100` : "--", cls: (tight.tightnessScore ?? 0) >= 75 ? "good" : "warn" },
      { k: "52-Week High", v: fmtInr(c.high52), cls: "" },
      { k: "52-Week Low", v: fmtInr(c.low52), cls: "" },
      {
        k: "From 52W High",
        v: `-${c.pctBelowHigh52.toFixed(1)}%`,
        cls: c.pctBelowHigh52 <= 15 ? "good" : c.pctBelowHigh52 <= 25 ? "warn" : "bad"
      },
      {
        k: "Above 52W Low",
        v: `+${c.pctAboveLow52.toFixed(1)}%`,
        cls: c.pctAboveLow52 >= 30 ? "good" : "warn"
      },
      {
        k: "Ext. vs 50-SMA",
        v: `${c.ext50Pct >= 0 ? "+" : ""}${c.ext50Pct.toFixed(1)}%`,
        cls: c.ext50Pct >= 0 && c.ext50Pct <= 15 ? "good" : c.ext50Pct > 20 ? "bad" : "warn"
      },
      {
        k: "Today Volume",
        v: `${c.volRatio.toFixed(2)}x 50D Avg`,
        cls: c.volRatio >= 1.4 && a.changePct > 0 ? "good" : ""
      },
      { k: "20-Day ADR %", v: `${c.adr20Pct.toFixed(2)}%`, cls: c.adr20Pct <= 5 ? "good" : "warn" },
      {
        k: "Accum / Dist (25D)",
        v: `${c.accumDays} Accum / ${c.distDays} Dist`,
        cls: c.accumDays >= c.distDays ? "good" : "bad"
      },
      {
        k: "10D Vol Dry-Up",
        v: `${a.vcp.dryUpPct.toFixed(0)}% of 50D`,
        cls: a.vcp.dryUpPct <= 75 ? "good" : "warn"
      }
    ];

    grid.innerHTML = metrics
      .map(
        (m) => `
      <div class="metric-item">
        <div class="metric-k">${escapeHtml(m.k)}</div>
        <div class="metric-v ${m.cls}">${escapeHtml(m.v)}</div>
      </div>`
      )
      .join("");
  }

  function renderVcpTable(a) {
    const vcp = a.vcp;
    const badge = document.getElementById("vcpSummaryBadge");
    if (badge) {
      badge.textContent = vcp.isHighTightFlag ? "High Tight Flag Candidate!" : `${vcp.quality} · Base ${vcp.baseDepthPct.toFixed(1)}% / ${vcp.baseWeeks}W`;
    }

    const wrap = document.getElementById("vcpTableWrap");
    if (!wrap) return;
    if (!vcp.contractions.length) {
      wrap.innerHTML = `<p class="muted-note">No clear multi-leg pullback contractions detected in the recent consolidation window. Right-side 5D range: ${vcp.last5RangePct.toFixed(1)}%.</p>`;
      return;
    }

    wrap.innerHTML = `
      <table class="vcp-table">
        <thead>
          <tr>
            <th>Leg</th>
            <th>Peak → Trough</th>
            <th>Depth %</th>
            <th>Duration</th>
            <th>Avg Vol vs 50D</th>
            <th>Dates</th>
          </tr>
        </thead>
        <tbody>
          ${vcp.contractions
            .map(
              (c, i) => `
            <tr>
              <td><strong>T${i + 1}</strong></td>
              <td>${fmtInr(c.peakPrice)} → ${fmtInr(c.troughPrice)}</td>
              <td style="color:${c.depthPct <= 8 ? "var(--green)" : c.depthPct <= 16 ? "var(--amber)" : "var(--red)"}; font-weight:700;">-${c.depthPct.toFixed(1)}%</td>
              <td>${c.days} days</td>
              <td style="color:${c.volVs50Pct <= 80 ? "var(--green)" : "var(--text-muted)"}">${c.volVs50Pct.toFixed(0)}%</td>
              <td class="muted-note">${c.peakTime} → ${c.troughTime}</td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;
  }

  function renderBuySell(a) {
    const bs = a.buySell;
    if (!bs) return;

    const pill = document.getElementById("buySellSignalBadge");
    if (pill) {
      pill.textContent = bs.actionSignal;
      pill.className = `signal-pill signal-${bs.actionTone}`;
    }

    const gate = document.getElementById("minerviniGateBanner");
    if (gate) {
      if (bs.minerviniQualified) {
        gate.className = "gate-banner gate-pass";
        gate.textContent = a.isIpoMode
          ? `MINERVINI IPO PRIMARY BASE QUALIFIED (${a.barsCount} trading days): Holding post-IPO Stage 2 structure — eligible for SEPA Buy/Sell tracking.`
          : `MINERVINI QUALIFIED STOCK: Passes ${a.passedCount}/8 Trend Template rules in Stage 2 — eligible for SEPA Buy/Sell tracking.`;
      } else {
        gate.className = "gate-banner gate-fail";
        gate.textContent = a.isIpoMode
          ? `REJECTED BY MINERVINI IPO FILTER (${a.barsCount} trading days): ${a.stage.name}. Wait for post-IPO reclaim of 20-EMA/50-SMA.`
          : `REJECTED BY MINERVINI FILTER: Only ${a.passedCount}/8 Trend Template rules passed (${a.stage.name}). Strict rule: Do NOT buy non-Stage-2 stocks.`;
      }
    }

    document.getElementById("buyStatusText").textContent = bs.buy.status;
    document.getElementById("buyReasonText").textContent = bs.buy.reason;
    document.getElementById("buyRulesList").innerHTML = bs.buy.rules
      .map((r) => `<li>${escapeHtml(r)}</li>`)
      .join("");

    document.getElementById("sellStatusText").textContent = bs.sell.status;
    document.getElementById("sellRulesList").innerHTML = bs.sell.rules
      .map(
        (rule) => `
      <div class="sell-rule-row">
        <div class="sell-rule-top">
          <span>${escapeHtml(rule.label)}</span>
          <span class="sell-rule-price">${escapeHtml(rule.price)}</span>
        </div>
        <div class="sell-rule-note">${escapeHtml(rule.note)}</div>
      </div>`
      )
      .join("");
  }

  function renderMentor(a) {
    document.getElementById("mentorHeadline").innerHTML = formatMarkdownInline(a.mentor.headline);
    document.getElementById("mentorBullets").innerHTML = a.mentor.bullets
      .map((b) => `<div class="mentor-bullet">${formatMarkdownInline(b)}</div>`)
      .join("");
    document.getElementById("mentorChecklist").innerHTML = a.mentor.checklistNext
      .map((item) => `<li>${escapeHtml(item)}</li>`)
      .join("");
  }

  function renderTradePlan(a) {
    const p = motherTightTradePlan(a.mentor.tradePlan, detectMotherTight(state.dailyBars || []));
    const eligEl = document.getElementById("planEligibility");
    if (eligEl) {
      eligEl.textContent = p.eligible ? "Setup Active / Stalkable" : "Wait / Reference Only";
      eligEl.style.color = p.eligible ? "var(--green)" : "var(--amber)";
    }

    const cells = [
      { k: p.motherTight ? "Mother Tight Entry" : (a.vcp.pivotType || "Pivot Entry"), v: fmtInr(p.pivot), c: "var(--green)" },
      { k: "Max Buy Zone (+5%)", v: fmtInr(p.buyZoneMax), c: "var(--accent)" },
      { k: "Hard Stop-Loss", v: fmtInr(p.stop), c: "var(--red)" },
      { k: "Technical Risk %", v: `${p.riskPct.toFixed(2)}%`, c: p.riskPct <= 8 ? "var(--green)" : "var(--amber)" },
      { k: "2R Target", v: fmtInr(p.target2R), c: "var(--text)" },
      { k: "3R Target", v: fmtInr(p.target3R), c: "var(--text)" }
    ];

    document.getElementById("tradeLevelsGrid").innerHTML = cells
      .map(
        (c) => `
      <div class="level-cell">
        <span>${escapeHtml(c.k)}</span>
        <strong style="color:${c.c}">${escapeHtml(c.v)}</strong>
      </div>`
      )
      .join("");

    updateSizer();
  }

  function updateSizer() {
    if (!state.analysis || !capitalInput || !riskInput) return;
    const p = motherTightTradePlan(state.analysis.mentor.tradePlan, detectMotherTight(state.dailyBars || []));
    const cap = Math.max(0, Number(capitalInput.value) || 0);
    const riskPct = Math.max(0.1, Number(riskInput.value) || 1);

    const maxRupeeRisk = cap * (riskPct / 100);
    // v174: size asal khareed price se — price pivot ke upar (buy zone
    // ke andar) ho toh wahi entry hai, pivot se size jhootha bada banta tha.
    const curPrice = Number(state.analysis.lastBar?.close) || 0;
    const entryPrice = curPrice > p.pivot && curPrice <= (p.buyZoneMax || p.pivot * 1.05)
      ? curPrice : p.pivot;
    const riskPerShare = Math.max(0.05, entryPrice - p.stop);
    const shares = Math.floor(maxRupeeRisk / riskPerShare);
    const posValue = shares * entryPrice;
    const allocPct = cap > 0 ? (posValue / cap) * 100 : 0;

    document.getElementById("sizerOutput").innerHTML = `
      <div class="sizer-stat">
        <span>NSE Qty (Shares)</span>
        <strong>${shares.toLocaleString("en-IN")}</strong>
      </div>
      <div class="sizer-stat">
        <span>Position Size</span>
        <strong>${fmtInr(posValue)} (${allocPct.toFixed(1)}%)</strong>
      </div>
      <div class="sizer-stat">
        <span>Entry Price (size isi se)</span>
        <strong>${fmtInr(entryPrice)}</strong>
      </div>
      <div class="sizer-stat">
        <span>Max Loss @ Stop</span>
        <strong style="color:var(--red)">-${fmtInr(shares * riskPerShare)}</strong>
      </div>
    `;
  }

  function renderTrendTemplate(a) {
    document.getElementById("templateBadge").textContent = `${a.passedCount} / 8 PASS`;
    document.getElementById("trendTemplateList").innerHTML = a.trendTemplate
      .map(
        (t) => `
      <div class="tpl-row">
        <div class="tpl-left">
          <span class="tpl-icon">${t.pass ? "✅" : "❌"}</span>
          <div>
            <div class="tpl-title">${t.id}. ${escapeHtml(t.title)}</div>
            <div class="tpl-actual">${escapeHtml(t.actual)}</div>
          </div>
        </div>
        <span class="tpl-badge ${t.pass ? "tpl-pass" : "tpl-fail"}">${t.pass ? "PASS" : "FAIL"}</span>
      </div>`
      )
      .join("");
  }

  searchInput?.addEventListener("input", handleSearchInput);
  searchInput?.addEventListener("keydown", (e) => {
    const items = state.dropdownItems;
    if (e.key === "ArrowDown" && items.length) {
      e.preventDefault();
      state.activeDropdownIdx = Math.min(items.length - 1, state.activeDropdownIdx + 1);
      updateDropdownHighlight();
    } else if (e.key === "ArrowUp" && items.length) {
      e.preventDefault();
      state.activeDropdownIdx = Math.max(0, state.activeDropdownIdx - 1);
      updateDropdownHighlight();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (state.activeDropdownIdx >= 0 && items[state.activeDropdownIdx]) {
        selectStock(items[state.activeDropdownIdx], { scrollToChart: true });
      } else {
        resolveAndAnalyzeQuery(searchInput.value);
      }
    } else if (e.key === "Escape") {
      renderDropdown([]);
    }
  });

  function updateDropdownHighlight() {
    searchDropdown?.querySelectorAll(".dropdown-item").forEach((el, idx) => {
      el.classList.toggle("active", idx === state.activeDropdownIdx);
    });
  }

  analyzeBtn?.addEventListener("click", () => resolveAndAnalyzeQuery(searchInput?.value));

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search-wrap")) {
      renderDropdown([]);
    }
  });

  document.querySelectorAll(".tf-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.timeframe = btn.dataset.tf;
      syncTimeframeButtons();
      state.visibleDays = Number(btn.dataset.days);
      saveCurrentViewPrefs();
      if (state.analysis) renderCharts(state.analysis);
    });
  });

  document.querySelectorAll(".draw-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".draw-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.drawMode = btn.dataset.draw || "none";
      state.draftTrendStart = null;
      if (state.analysis) renderCharts(state.analysis);
    });
  });

  document.getElementById("undoDrawingBtn")?.addEventListener("click", () => {
    if (state.draftTrendStart) {
      state.draftTrendStart = null;
      if (state.redrawOverlay) requestAnimationFrame(state.redrawOverlay);
      return;
    }
    const list = getStockDrawings(state.symbol);
    if (!list.length) return;
    list.pop();
    setStockDrawings(state.symbol, list);
    if (state.analysis) renderCharts(state.analysis);
  });

  document.getElementById("savedDrawingsList")?.addEventListener("input", (event) => {
    const id = event.target.dataset?.editColor;
    if (!id) return;
    const list = getStockDrawings(state.symbol);
    const item = list.find((d) => String(d.id) === String(id));
    if (!item) return;
    item.color = event.target.value;
    setStockDrawings(state.symbol, list);
    if (state.analysis) renderCharts(state.analysis);
  });
  document.getElementById("savedDrawingsList")?.addEventListener("click", (event) => {
    const id = event.target.dataset?.deleteDrawing;
    if (!id) return;
    setStockDrawings(state.symbol, getStockDrawings(state.symbol).filter((d) => String(d.id) !== String(id)));
    if (state.analysis) renderCharts(state.analysis);
  });

  document.getElementById("saveSetupBtn")?.addEventListener("click", (event) => {
    saveCurrentViewPrefs();
    const btn = event.currentTarget;
    const old = btn.textContent;
    btn.textContent = "✓ Saved";
    setTimeout(() => { btn.textContent = old; }, 1500);
  });
  document.getElementById("drawColorInput")?.addEventListener("change", saveCurrentViewPrefs);
  document.getElementById("drawWidthSelect")?.addEventListener("change", saveCurrentViewPrefs);

  document.getElementById("clearDrawingsBtn")?.addEventListener("click", () => {
    state.draftTrendStart = null;
    setStockDrawings(state.symbol, []);
    if (state.analysis) renderCharts(state.analysis);
  });

  document.getElementById("togCleanChart")?.addEventListener("change", () => {
    if (state.analysis) renderCharts(state.analysis);
  });

  ["togEma10", "togEma20", "togSma50", "togSma150", "togSma200", "togVolAvg", "togVcpLines", "togBaseBox", "togConsolidation", "togPatterns", "togStageMarkers", "togMotherCandle", "togMotherTight", "togEpMarker", "togStageStrip"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener("change", () => {
        saveCurrentViewPrefs();
        if (id === "togMotherTight") syncMotherTightNote();
        if (state.analysis) renderCharts(state.analysis);
        else if (state.redrawOverlay) requestAnimationFrame(state.redrawOverlay);
      });
    }
  });

  studySlider?.addEventListener("input", () => {
    state.studyIndex = Number(studySlider.value);
    runStudySlice();
  });

  studyDateInput?.addEventListener("change", () => {
    const target = studyDateInput.value;
    if (!target || !state.fullDailyBars.length) return;
    let idx = state.fullDailyBars.findIndex((b) => b.time >= target);
    if (idx === -1) idx = state.fullDailyBars.length - 1;
    state.studyIndex = idx;
    runStudySlice();
  });

  document.querySelectorAll(".step-btn[data-step]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!state.fullDailyBars.length) return;
      const delta = Number(btn.dataset.step);
      state.studyIndex = state.studyIndex + delta;
      runStudySlice();
    });
  });

  studyLiveBtn?.addEventListener("click", () => {
    if (!state.fullDailyBars.length) return;
    state.studyIndex = state.fullDailyBars.length - 1;
    runStudySlice();
  });

  try {
    const savedCap = localStorage.getItem("bullopediaCapital");
    const savedRisk = localStorage.getItem("bullopediaRiskPct");
    if (savedCap && capitalInput) capitalInput.value = savedCap;
    if (savedRisk && riskInput) riskInput.value = savedRisk;
  } catch {}
  capitalInput?.addEventListener("input", () => { try { localStorage.setItem("bullopediaCapital", capitalInput.value); } catch {} updateSizer(); });
  riskInput?.addEventListener("input", () => { try { localStorage.setItem("bullopediaRiskPct", riskInput.value); } catch {} updateSizer(); });

  const SIGNAL_PRIORITY = {
    "BUY NOW": 1,
    "BUY ON VOLUME": 2,
    "STALK PIVOT": 3,
    "WATCH (WAIT VCP)": 4,
    "HOLD / TRAIL": 5,
    "NO BUY (WAIT)": 6,
    "SELL / AVOID": 7,
    "NO BUY (NON-MINERVINI)": 8
  };

  async function ensureNseUniverse() {
    if (state.nseUniverse && state.nseUniverse.length > 0) return state.nseUniverse;
    try {
      const isStatic = await detectBackendMode();
      let res = null;
      if (!isStatic) {
        res = await fetch("/api/nse-universe");
      }
      if (!res || !res.ok) {
        res = await fetch("./nse-universe.json");
      }
      if (!res.ok) throw new Error("Failed to fetch full NSE equity universe");
      const data = await res.json();
      const stocks = data?.stocks || [];
      try {
        const secRes = await fetch("./sectors.json");
        if (secRes.ok) {
          const sectorMap = await secRes.json();
          for (const s of stocks) {
            if (sectorMap[s.symbol]) s.sector = sectorMap[s.symbol];
          }
        }
      } catch {}
      if (stocks.length) {
        state.nseUniverse = stocks;
        const existingMap = new Map((window.NSE_STOCKS || []).map((s) => [s.symbol, s]));
        for (const s of stocks) {
          existingMap.set(s.symbol, {
            symbol: s.symbol,
            ticker: s.ticker,
            name: s.name,
            sector: s.isIpo ? `IPO · ${s.capSegment}` : `${s.capSegment} · ${s.sector}`,
            capSegment: s.capSegment,
            isIpo: s.isIpo,
            listingDate: s.listingDate
          });
        }
        window.NSE_STOCKS = Array.from(existingMap.values());
      }
      return state.nseUniverse || [];
    } catch {
      return [];
    }
  }

  function getFilteredRadarUniverse() {
    const mode = radarUniverseSelect?.value || "ALL_NSE";
    const all = state.nseUniverse && state.nseUniverse.length
      ? state.nseUniverse
      : RADAR_SYMBOLS.map((sym) => ({ symbol: sym, name: sym.replace(".NS", ""), capSegment: "Leader", isIpo: false, sector: "NSE" }));

    if (mode === "ALL_NSE") {
      const order = { "Large Cap": 1, "Mid Cap": 2, "Small Cap": 3, "Small / Micro Cap": 4 };
      return [...all].sort((a, b) => {
        if (a.isIpo !== b.isIpo) return a.isIpo ? -1 : 1;
        return (order[a.capSegment] || 9) - (order[b.capSegment] || 9);
      });
    }
    if (mode === "NIFTY500") return all.filter((s) => s.capSegment === "Large Cap" || s.capSegment === "Mid Cap" || s.capSegment === "Small Cap");
    if (mode === "IPO") return all.filter((s) => s.isIpo);
    if (mode === "LARGE") return all.filter((s) => s.capSegment === "Large Cap");
    if (mode === "MID") return all.filter((s) => s.capSegment === "Mid Cap");
    if (mode === "SMALL") return all.filter((s) => s.capSegment === "Small Cap");
    if (mode === "MICRO") return all.filter((s) => s.capSegment === "Small / Micro Cap");
    return all;
  }

  function renderRadarTable() {
    const wrap = document.getElementById("radarTableWrap");
    const statusEl = document.getElementById("radarStatusText");
    if (!wrap || !statusEl) return;
    const onlyMinervini = Boolean(radarQualifiedOnly?.checked);
    const sigFilter = radarSignalFilter?.value || "ALL";
    const patFilter = radarPatternFilter?.value || "ALL";

    let filtered = onlyMinervini
      ? state.radarResults.filter((r) => r.buySell.minerviniQualified)
      : state.radarResults;

    if (patFilter === "CUP") {
      filtered = filtered.filter((r) => r.patterns?.primaryType === "cup");
    } else if (patFilter === "FLAG") {
      filtered = filtered.filter((r) => r.patterns?.primaryType === "flag");
    } else if (patFilter === "VCP") {
      filtered = filtered.filter((r) => Boolean(r.vcp?.detected));
    } else if (patFilter === "VDU") {
      filtered = filtered.filter((r) => Boolean(r.footprints?.vdu));
    } else if (patFilter === "SHAKEOUT") {
      filtered = filtered.filter((r) => Boolean(r.footprints?.shakeout));
    } else if (patFilter === "EARLY_BASE") {
      filtered = filtered.filter((r) => r.baseCount && r.baseCount.number <= 2);
    } else if (patFilter === "LINEAR") {
      filtered = filtered.filter((r) => (fivePillarScore(r._bars, r, state.sectorScoreMap?.get(extractSectorName(r)))?.total ?? 0) >= 65);
    } else if (patFilter === "EP") {
      filtered = filtered.filter((r) => detectBullopediaSetupLogic(r._bars, r, r.patterns).setupName.includes("EP"));
    } else if (patFilter === "PULLBACK") {
      filtered = filtered.filter((r) => detectBullopediaSetupLogic(r._bars, r, r.patterns).setupName.includes("Pullback"));
    }

    if (sigFilter === "ACTIONABLE") {
      filtered = filtered.filter((r) => ["BUY NOW", "BUY ON VOLUME", "STALK PIVOT"].includes(r.buySell.actionSignal));
    } else if (sigFilter === "HOLD") {
      filtered = filtered.filter((r) => ["WATCH (WAIT VCP)", "HOLD / TRAIL"].includes(r.buySell.actionSignal));
    }

    const qualifiedCount = state.radarResults.filter((r) => r.buySell.minerviniQualified).length;
    const pct = state.radarTargetTotal > 0 ? Math.min(100, Math.round((state.radarScannedCount / state.radarTargetTotal) * 100)) : 0;
    if (radarProgressBar) radarProgressBar.style.width = `${pct}%`;
    if (state.radarScanning) bpSplashSet(pct, `Scanning NSE… ${state.radarScannedCount.toLocaleString("en-IN")} / ${state.radarTargetTotal.toLocaleString("en-IN")} stocks`);
    if (state.radarScanning && scanRadarBtn) {
      scanRadarBtn.textContent = `Scanning NSE... ${pct}%`;
    }

    statusEl.textContent = state.radarScanning
      ? `Scanning ${state.radarScannedCount.toLocaleString("en-IN")} / ${state.radarTargetTotal.toLocaleString("en-IN")} (${pct}%) · ${qualifiedCount} qualified`
      : state.radarScanStatus === "paused"
        ? `Partial scan · ${state.radarScannedCount.toLocaleString("en-IN")} / ${state.radarTargetTotal.toLocaleString("en-IN")} · ${qualifiedCount} qualified`
        : `${state.radarScannedCount.toLocaleString("en-IN")} stocks scanned · ${qualifiedCount} qualified · showing ${filtered.length}`;

    if (!filtered.length) {
      wrap.innerHTML = `<p class="muted-note">${
        state.radarScanning
          ? "Scanning NSE Large, Mid, Small & IPO stocks in parallel..."
          : state.radarScanStatus === "paused"
            ? "This saved scan was interrupted. Start a new scan to refresh the results."
            : "No stocks match the current filters yet. Try unchecking 'Minervini Qualified Only' or switching Signal Filter."
      }</p>`;
      return;
    }

    // v151: score/pillar/setup har render par 300 baar dobara hisaab hota tha.
    const scoreOf = (r) => r._scoreCache ?? (r._scoreCache = bullopediaScore(r));
    const sorted = [...filtered].sort((x, y) => scoreOf(y) - scoreOf(x));

    wrap.innerHTML = `
      <table class="vcp-table">
        <thead>
          <tr>
            <th>Stock & Cap</th>
            <th>Close</th>
            <th>Trend / Base #</th>
            <th>RS</th>
            <th>5-Pillar</th>
            <th>Setup</th>
            <th>Signal</th>
            <th>Buy Trigger</th>
            <th>Hard Stop (Sell)</th>
          </tr>
        </thead>
        <tbody>
          ${sorted
            .slice(0, 300)
            .map((r) => {
              const patTags = [];
              if (r.patterns?.cupHandle) patTags.push(`<span class="pat-badge pat-cup">CUP & HANDLE</span>`);
              if (r.patterns?.flagPattern) {
                patTags.push(`<span class="pat-badge pat-flag">${r.patterns.flagPattern.isHighTight ? "HIGH TIGHT FLAG" : "BULL FLAG"}</span>`);
              }
              if (r.footprints?.vdu) patTags.push(`<span class="pat-badge pat-vdu">VDU ${r.footprints.vdu.volPct}%</span>`);
              if (r.footprints?.shakeout) patTags.push(`<span class="pat-badge pat-shk">SHAKEOUT</span>`);
              return `
            <tr class="radar-row" data-sym="${escapeHtml(r.symbol)}">
              <td>
                <button type="button" class="radar-star ${getActiveWatchlist()?.symbols.includes(r.symbol) ? "on" : ""}" data-star="${escapeHtml(r.symbol)}" title="Watchlist mein add/remove karo" aria-label="Toggle watchlist">${getActiveWatchlist()?.symbols.includes(r.symbol) ? "★" : "☆"}</button>
                <strong>${escapeHtml(r.symbol.replace(".NS", ""))}</strong>
                ${r.metaExtra?.isIpo ? `<span class="seg-badge seg-ipo">IPO</span>` : ""}
                <span class="seg-badge">${escapeHtml(r.metaExtra?.capSegment || "NSE")}</span>
                <br><span class="muted-note">${escapeHtml(r.name)}</span>
              </td>
              <td>${fmtInr(r.lastBar.close)}<br><span class="${r.changePct >= 0 ? "price-change up" : "price-change down"}" style="font-size:11px;">${r.changePct >= 0 ? "+" : ""}${r.changePct.toFixed(1)}%</span></td>
              <td style="color:${r.isIpoMode ? "var(--accent)" : r.passedCount === 8 ? "var(--green)" : r.passedCount >= 7 ? "var(--accent)" : "var(--red)"};font-weight:700;">${r.isIpoMode ? "IPO Base" : `${r.passedCount}/8`}<br><span class="muted-note">Base #${r.baseCount?.number || 1}</span></td>
              <td>${r.rs.rsScore ?? "--"}</td>
              <td><strong style="color:#fb923c;">${(r._pillarCache ?? (r._pillarCache = fivePillarScore(r._bars, r, state.sectorScoreMap?.get(extractSectorName(r)))?.total ?? "--"))}</strong></td>
              <td><div>${escapeHtml((r._setupCache ?? (r._setupCache = detectBullopediaSetupLogic(r._bars, r, r.patterns).setupName)).replace(/^\d+\)\s*/, ""))}</div><div>${patTags.join("")}</div></td>
              <td><span class="signal-pill signal-${r.buySell.actionTone}">${escapeHtml(r.buySell.actionSignal)}</span></td>
              <td>${r.buySell.buy.allowed ? fmtInr(r.buySell.buy.triggerPrice) : `<span class="muted-note">${escapeHtml(r.buySell.buy.status)}</span>`}</td>
              <td style="color:var(--red);font-weight:600;">${fmtInr(r.buySell.sell.hardStop)}</td>
            </tr>`;
            })
            .join("")}
        </tbody>
      </table>
    `;

    // v151: ek delegation listener, 300 rows par 600 listener nahi.
    if (!wrap.dataset.delegated) {
      wrap.dataset.delegated = "1";
      wrap.addEventListener("click", (event) => {
        const btn = event.target.closest(".radar-star");
        if (btn) {
          event.stopPropagation();
          const sym = btn.dataset.star;
          const list = getActiveWatchlist();
          if (!list || !sym) return;
          const idx = list.symbols.indexOf(sym);
          if (idx >= 0) list.symbols.splice(idx, 1);
          else list.symbols.push(sym);
          saveWatchlists();
          btn.classList.toggle("on", idx < 0);
          btn.textContent = idx < 0 ? "★" : "☆";
          renderWatchlistPanel();
          updateWatchlistAddButton();
          return;
        }
        const row = event.target.closest(".radar-row");
        if (row) {
          const sym = row.dataset.sym;
          const match = (window.NSE_STOCKS || []).find((x) => x.symbol === sym);
          selectStock(match || { symbol: sym, name: sym.replace(".NS", ""), sector: "NSE Equity" });
        }
      });
    }
  }

  // v181: opening logo scanning 100% tak, asli % splash par
  const bpSplashSet = (p, label) => { try { window.__bpSplash?.set(p, label); } catch {} };
  const bpSplashDone = (label) => { try { window.__bpSplash?.done(label); } catch {} };
  const bpSplashFinish = (p, label) => { try { window.__bpSplash?.finish(p, label); } catch {} };

  async function runMinerviniRadar(options = {}) {
    if (!options.auto) radarSection?.classList.remove("hidden");
    if (state.radarScanning) return;

    state.radarScanning = true;
    bpSplashSet(1, "Scanning NSE…");
    state.radarAbort = false;
    state.radarScanStatus = "running";
    state.radarScanUniverse = radarUniverseSelect?.value || "ALL_NSE";
    // v178 smooth: purani list screen par rehne do, nayi scan peeche bane.
    // Pehle list khali ho jaati thi aur poora app chipka lagta tha.
    const scanResults = [];
    state._scanResults = scanResults;
    state.radarSavedSymbols = new Set();
    state.radarScannedCount = 0;
    if (scanRadarBtn) {
      scanRadarBtn.disabled = true;
      scanRadarBtn.textContent = options.auto ? "Auto-scanning NSE..." : "Scanning NSE...";
    }
    stopRadarBtn?.classList.remove("hidden");
    radarProgressWrap?.classList.remove("hidden");
    if (radarProgressBar) radarProgressBar.style.width = "2%";
    const statusTextEl = document.getElementById("radarStatusText");
    if (statusTextEl) statusTextEl.textContent = "Downloading official NSE equity master list (Large, Mid, Small & IPOs)...";

    try {
      await persistRadarCheckpoint("running", { results: scanResults }); // v178: saved scan beech me saaf nahi
      const [, niftyBars] = await Promise.all([
        ensureNseUniverse(),
        ensureNiftyBars()
      ]);
      ensureCapBenchmarkBars().then(() => {
        if (state.analysis) renderCharts(state.analysis);
        syncBullopediaIntelligence();
      });

      const targets = getFilteredRadarUniverse();
      state.radarScanUniverse = radarUniverseSelect?.value || state.radarScanUniverse;
      state.radarTargetTotal = targets.length;
      renderRadarTable();

      const isStatic = await detectBackendMode();
      // Overlay official candle on every stock before scanning: market
      // hours mein live bar (breakout intraday pakde), band market/
      // weekend mein aakhri NSE close candle — shard ki aadhi candle
      // (sirf open price) par Stage 2/RS/TT/pivot galat banta tha.
      let liveQuotes = new Map();
      try {
        const symbols = targets.map((t) => t.symbol);
        await fetchNseLive({ skipTvFallback: true });
        nseLiveQuotes(symbols).forEach((q, sym) => liveQuotes.set(sym, q));
        const nseCount = liveQuotes.size;
        if (getIstClock().regularHours) {
          const missing = symbols.filter((s) => !liveQuotes.has(s));
          for (let i = 0; i < missing.length; i += 500) {
            const batch = await fetchTradingViewQuotes(missing.slice(i, i + 500));
            batch.forEach((q, sym) => liveQuotes.set(sym, q));
          }
        }
        if (statusTextEl && liveQuotes.size) {
          statusTextEl.textContent = getIstClock().regularHours
            ? (nseCount
              ? `Live market scan · ${liveQuotes.size} stocks ka fresh price (${nseCount} NSE official fresh · ${nseLiveWhenText()})`
              : `Live market scan · ${liveQuotes.size} stocks ka fresh price TradingView se (NSE official purana · ${nseLiveWhenText()})`)
            : `Close scan · ${nseCount} stocks par NSE official close candle · ${nseLiveWhenText()}`;
        }
      } catch {}
      if (isStatic) {
        const sMap = await ensureShardMap();
        const shardGroups = new Map();
        const unsharded = [];
        for (const item of targets) {
          const sn = sMap[item.symbol];
          if (sn) {
            if (!shardGroups.has(sn)) shardGroups.set(sn, []);
            shardGroups.get(sn).push(item);
          } else {
            unsharded.push(item);
          }
        }

        const shardNames = Array.from(shardGroups.keys());
        const shardParallel = (window.innerWidth < 700 || (navigator.hardwareConcurrency || 8) <= 4) ? 1 : 2; // v178: phone par ek shard, UI makhan
        for (let i = 0; i < shardNames.length; i += shardParallel) {
          if (state.radarAbort) break;
          const batchShards = shardNames.slice(i, i + shardParallel);
          await Promise.allSettled(
            batchShards.map(async (sn) => {
              const items = shardGroups.get(sn) || [];
              let shard;
              try { shard = await fetchShard(sn); }
              catch { state.radarScannedCount += items.length; return; } // v196: ek shard fail = scan paused loop nahi
              let sliceStart = performance.now();
              for (const item of items) {
                // v151: 10ms kaam, phir saans — tap/scroll kabhi atke nahi.
                if (performance.now() - sliceStart > 6) {
                  // v155: user scroll/tap kar raha ho toh scan ruk kar saans le —
                  // hang ki asli wajah yahi thi, UI ko pehle raasta do.
                  while (Date.now() - (state.lastUserScrollAt || 0) < 400) {
                    await new Promise((r) => setTimeout(r, 120));
                  }
                  await new Promise((r) => setTimeout(r, 16));
                  sliceStart = performance.now();
                }
                state.radarScannedCount++;
                const rawArr = shard[item.symbol];
                if (!Array.isArray(rawArr) || rawArr.length < 25) continue;
                try {
                  const parsed = compactBarsToParsed(item.symbol, rawArr);
                  const live = liveQuotes.get(item.symbol);
                  if (live?.bars?.[0]) {
                    const liveBar = live.bars[0];
                    const lastIdx = parsed.bars.length - 1;
                    if (parsed.bars[lastIdx]?.time === liveBar.time) parsed.bars[lastIdx] = liveBar;
                    else if ((!parsed.bars[lastIdx] || liveBar.time > parsed.bars[lastIdx].time)
                      && !sameCandle(parsed.bars[lastIdx], liveBar)) parsed.bars.push(liveBar);
                  }
                  const analysis = window.MinerviniEngine.analyzeMinervini(parsed.bars, niftyBars, {
                    symbol: item.symbol,
                    shortName: item.symbol,
                    longName: item.name,
                    sector: item.sector
                  });
                  analysis.patterns = window.MinerviniEngine.detectChartPatterns(parsed.bars, null);
                  analysis.metaExtra = item;
                  analysis._bars = parsed.bars;
                  scanResults.push(analysis);
                } catch {}
              }
            })
          );
          if (!state._lastCheckpointAt || Date.now() - state._lastCheckpointAt > 15000) {
            state._lastCheckpointAt = Date.now();
            await persistRadarCheckpoint("running", { results: scanResults });
          }
          await new Promise((r) => setTimeout(r, 0));
          if (document.body.classList.contains("bp-ready") && (!state._lastScanSync || Date.now() - state._lastScanSync > 20000)) {
            state._lastScanSync = Date.now();
            renderRadarTable();
            syncBullopediaIntelligence();
          }
        }
        // Extra IPO stocks (v162): naye IPO shard mein nahi hote aur
        // pehle scan se chhoot jaate the. Unka daily history bahar se
        // laakar analysis mein jodo taaki IPO Base filter mein aayein.
        const extraIpos = unsharded
          .filter((item) => item.isIpo)
          .sort((a, b) => String(b.listingDate || "").localeCompare(String(a.listingDate || "")))
          .slice(0, 120);
        for (let i = 0; i < extraIpos.length; i += 4) {
          if (state.radarAbort) break;
          await Promise.allSettled(extraIpos.slice(i, i + 4).map(async (item) => {
            const cleanSym = String(item.symbol || "").replace(/\.NS$/, "");
            if (!cleanSym) return;
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 7000);
            try {
              const toD = new Date().toISOString().slice(0, 10);
              const fromD = new Date(Date.now() - 550 * 864e5).toISOString().slice(0, 10);
              const tRes = await fetch(`https://api.tejhq.dev/v1/ohlcv/nse/${encodeURIComponent(cleanSym)}?from=${fromD}&to=${toD}`, { signal: ctrl.signal });
              if (!tRes.ok) return;
              const tJson = await tRes.json();
              const bars = (tJson?.data || []).map((r) => ({
                time: r.date, open: Number(r.open), high: Number(r.high),
                low: Number(r.low), close: Number(r.close), volume: Number(r.volume || 0)
              })).filter((r) => r.time && isFinite(r.close) && r.close > 0);
              if (bars.length < 2) return; // v170: listing ke pehle hafte se hi chart/scan me aaye
              const live = liveQuotes.get(item.symbol);
              if (live?.bars?.[0]) {
                const liveBar = live.bars[0];
                const lastIdx = bars.length - 1;
                if (bars[lastIdx]?.time === liveBar.time) bars[lastIdx] = liveBar;
                else if (liveBar.time > bars[lastIdx].time && !sameCandle(bars[lastIdx], liveBar)) bars.push(liveBar);
              }
              const analysis = window.MinerviniEngine.analyzeMinervini(bars, niftyBars, {
                symbol: item.symbol, shortName: item.symbol, longName: item.name, sector: item.sector
              });
              analysis.patterns = window.MinerviniEngine.detectChartPatterns(bars, null);
              analysis.metaExtra = item;
              analysis._bars = bars;
              if (!scanResults.some((r) => r.symbol === item.symbol)) {
                scanResults.push(analysis);
              }
            } catch {} finally { clearTimeout(timer); }
          }));
        }
        state.radarScannedCount += unsharded.length;
      } else {
        const batchSize = 40;
        for (let i = 0; i < targets.length; i += batchSize) {
          if (state.radarAbort) break;
          const chunk = targets.slice(i, i + batchSize);
          try {
            const res = await fetch("/api/batch-charts", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ symbols: chunk.map((c) => c.symbol), range: "2y", interval: "1d" })
            });
            const payload = await res.json();
            const map = payload?.results || {};

            for (const item of chunk) {
              state.radarScannedCount++;
              const raw = map[item.symbol];
              if (!raw || raw.error || !raw.chart?.result?.[0]) continue;
              try {
                const parsed = window.MinerviniEngine.parseYahooChart(raw);
                if (!parsed.bars || parsed.bars.length < 25) continue;
                const analysis = window.MinerviniEngine.analyzeMinervini(parsed.bars, niftyBars, {
                  symbol: item.symbol,
                  shortName: item.symbol,
                  longName: item.name,
                  sector: item.sector
                });
                analysis.patterns = window.MinerviniEngine.detectChartPatterns(parsed.bars, null);
                analysis.metaExtra = item;
                analysis._bars = parsed.bars;
                scanResults.push(analysis);
              } catch {}
            }
          } catch {
            state.radarScannedCount += chunk.length;
          }
          await persistRadarCheckpoint("running", { results: scanResults });
          renderRadarTable();
          syncBullopediaIntelligence();
        }
      }
    } finally {
      state.radarScanStatus = state.radarAbort || !state.radarTargetTotal || state.radarScannedCount < state.radarTargetTotal * 0.98
        ? "paused"
        : "complete";
      if (state.radarScanStatus === "complete") markScanDone(); // v196: save se pehle flag pakka
      state.radarScanning = false;
      // v178: nayi list taiyaar ho tabhi purani se badlo — beech me khali nahi.
      if (scanResults.length >= 1000 || !state.radarResults?.length) state.radarResults = scanResults;
      if (scanRadarBtn) {
        scanRadarBtn.disabled = false;
        scanRadarBtn.textContent = "Scan All NSE";
      }
      stopRadarBtn?.classList.add("hidden");
      renderRadarTable();
      syncBullopediaIntelligence();
      renderQuickChips();
      // v178: scan pura hote hi Stage 2 list bhi taaza scan se bane
      // (pehle saved purani list hi dikhti rehti thi).
      // Save peeche, screen pehle — save ka bojh tap ko na roke.
      persistRadarCheckpoint(state.radarScanStatus, { clear: state.radarScanStatus === "complete", results: state.radarResults });
      if (state.radarScanStatus === "complete") bpSplashDone("Scanning complete · 100%");
      else bpSplashFinish(state.radarTargetTotal ? (state.radarScannedCount / state.radarTargetTotal) * 100 : 0, "Saved data dikh raha hai");
      if (state.radarScanStatus === "complete") {
        const go = () => computeStage2FromRadar().catch(() => {});
        if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 4000 }); else setTimeout(go, 800);
      }
    }
  }

  function scanIsStale() {
    // v196: aaj ka scan ho gaya = din bhar dusri baar scan kabhi nahi,
    // meta adhoora/paused ho tab bhi nahi. Live price alag auto chalega.
    if (scanDoneToday()) return false;
    const meta = state.radarSaveMeta;
    if (meta?.status === "complete" && meta.savedAt) {
      if ((meta.dataVersion || 0) >= 153 && istDayStr(new Date(meta.savedAt)) === istDayStr()) return false;
      // Naya din + market khula: us din ka ek scan. Market band: saved
      // list hi chalegi, raat/weekend me dobara scan bilkul nahi.
      return getIstClock().regularHours;
    }
    // Saved scan adhoora hai: market band ho toh dobara scan nahi
    // (raat me dusri baar scan wali dikkat yahi thi), market khule par ek baar.
    if (meta) return getIstClock().regularHours;
    return true; // pehli baar, saved kuch nahi
  }

  function maybeAutoScan() {
    if (!state.radarScanning && scanIsStale()) runMinerviniRadar({ auto: true });
  }

  scanRadarBtn?.addEventListener("click", () => runMinerviniRadar());
  stopRadarBtn?.addEventListener("click", () => { state.radarAbort = true; });
  viewSavedScanBtn?.addEventListener("click", () => {
    radarSection?.classList.remove("hidden");
    renderRadarTable();
  });
  radarQualifiedOnly?.addEventListener("change", renderRadarTable);
  radarPatternFilter?.addEventListener("change", renderRadarTable);
  radarSignalFilter?.addEventListener("change", renderRadarTable);
  closeRadarBtn?.addEventListener("click", () => radarSection?.classList.add("hidden"));

  const fullscreenBtn = document.getElementById("fullscreenChartBtn");
  const chartCardEl = document.querySelector(".chart-card");

  function resizeChartsToContainer() {
    if (state.mainChart) {
      const mc = document.getElementById("mainChart");
      if (mc && mc.clientWidth > 0) {
        state.mainChart.applyOptions({
          width: mc.clientWidth,
          height: mc.clientHeight || undefined
        });
      }
      if (state.redrawOverlay) requestAnimationFrame(state.redrawOverlay);
    }
    if (state.rsChart) {
      const rc = document.getElementById("rsChart");
      if (rc && rc.clientWidth > 0) {
        state.rsChart.applyOptions({
          width: rc.clientWidth,
          height: rc.clientHeight || undefined
        });
      }
    }
  }

  function setChartFullscreen(enable) {
    if (!chartCardEl || !fullscreenBtn) return;
    chartCardEl.classList.toggle("is-fullscreen", enable);
    document.body.style.overflow = enable ? "hidden" : "";
    fullscreenBtn.textContent = enable ? "✕ Exit Full Screen" : "⛶ Full Screen";
    setTimeout(resizeChartsToContainer, 60);
  }

  if (fullscreenBtn && chartCardEl) {
    fullscreenBtn.addEventListener("click", () => {
      const next = !chartCardEl.classList.contains("is-fullscreen");
      setChartFullscreen(next);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && chartCardEl.classList.contains("is-fullscreen")) {
        setChartFullscreen(false);
      }
    });
  }

  let resizeTimer = null;
  let lastResizeWidth = window.innerWidth;
  window.addEventListener("resize", () => {
    if (Math.abs(window.innerWidth - lastResizeWidth) < 2 && !chartCardEl?.classList.contains("is-fullscreen")) return;
    lastResizeWidth = window.innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resizeChartsToContainer, 150);
  });

  window.addEventListener("bullopedia:selectStock", (e) => {
    const sym = e.detail?.symbol;
    if (!sym) return;
    const match = (window.NSE_STOCKS || []).find((s) => s.symbol === sym);
    selectStock(match || { symbol: sym, name: sym.replace(".NS", ""), sector: "NSE Equity" });
  });

  const shareBtn = document.getElementById("shareLinkBtn");
  if (shareBtn) {
    shareBtn.addEventListener("click", async () => {
      const shareUrl = new URL(window.location.href);
      shareUrl.searchParams.set("symbol", state.symbol.replace(".NS", ""));
      const urlStr = shareUrl.toString();
      if (navigator.share) {
        try {
          await navigator.share({ title: `${state.symbol.replace(".NS", "")} — NSE Minervini Scanner`, url: urlStr });
          return;
        } catch {}
      }
      try {
        await navigator.clipboard.writeText(urlStr);
        const orig = shareBtn.textContent;
        shareBtn.textContent = "✅ Copied!";
        setTimeout(() => { shareBtn.textContent = orig; }, 1800);
      } catch {
        prompt("Copy this shareable link:", urlStr);
      }
    });
  }

  refreshDataBtn?.addEventListener("click", () => {
    loadAndAnalyze(state.symbol, { refresh: true });
  });

  // Near-live polling is scheduled by scheduleNearLivePolling() after each
  // stock load. When the tab comes back to the foreground during market
  // hours, refresh straight away instead of waiting for the next poll.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && getIstClock().regularHours && state.analysis && !state.refreshing) {
      refreshNearLive(state.symbol);
    }
  });

  const savedPrefs = loadCurrentViewPrefs();
  if (savedPrefs?.timeframe && ["D", "W", "M", "Y"].includes(savedPrefs.timeframe)) {
    state.timeframe = savedPrefs.timeframe;
  }
  if (typeof savedPrefs?.visibleDays === "number" && savedPrefs.visibleDays > 0) {
    // Migrate old 3M/6M/1Y saves to Daily/Yearly; keep Weekly/Monthly as-is.
    if (state.timeframe === "W") {
      state.visibleDays = 300; // ~60 weekly candles
    } else if (state.timeframe === "M" || state.timeframe === "Y") {
      state.visibleDays = 9999; // fit all monthly/yearly candles
    } else {
      state.visibleDays = 100; // phone-sane daily window
    }
  }
  syncTimeframeButtons();
  if (savedPrefs?.toggles) {
    Object.entries(savedPrefs.toggles).forEach(([id, on]) => {
      const el = document.getElementById(id);
      if (el) el.checked = Boolean(on);
    });
  }
  // v133 one-time restore: pehle wala sab-dikhne wala chart wapas.
  // Uske baad Haresh jo toggle band kare, wahi save rahega.
  if (!savedPrefs?.v133Restore) {
    ["togVcpLines", "togBaseBox", "togStageMarkers"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.checked = true;
    });
    state.bullopediaTech = true;
    document.getElementById("bullopediaTechBtn")?.classList.add("bp-tech-on");
    document.getElementById("bullopediaTechBtn")?.setAttribute("aria-pressed", "true");
    document.body.classList.remove("clean-tv");
    try {
      const raw = loadCurrentViewPrefs() || {};
      raw.v133Restore = true;
      raw.bullopediaTech = true;
      raw.cleanTv = false;
      raw.toggles = { ...(raw.toggles || {}), togVcpLines: true, togBaseBox: true, togStageMarkers: true };
      localStorage.setItem(STORAGE_VIEW_KEY, JSON.stringify(raw));
    } catch {}
  }
  if (savedPrefs?.v133Restore && typeof savedPrefs?.bullopediaTech === "boolean") {
    state.bullopediaTech = savedPrefs.bullopediaTech;
    document.getElementById("bullopediaTechBtn")?.classList.toggle("bp-tech-on", state.bullopediaTech);
    document.getElementById("bullopediaTechBtn")?.setAttribute("aria-pressed", String(state.bullopediaTech));
  }
  if (savedPrefs?.minerviniTech) {
    state.minerviniTech = true;
    document.body.classList.add("minervini-tech-on");
    // v156: pehle wale toggle wapas lao taaki OFF par restore ho sake.
    if (savedPrefs.preMinTechToggles && typeof savedPrefs.preMinTechToggles === "object") {
      state._preMinTechToggles = savedPrefs.preMinTechToggles;
    }
  }
  syncTechButtonStates();
  if (savedPrefs?.drawColor) {
    const colorEl = document.getElementById("drawColorInput");
    if (colorEl) colorEl.value = savedPrefs.drawColor;
  }
  if (savedPrefs?.drawWidth) {
    const widthEl = document.getElementById("drawWidthSelect");
    if (widthEl) widthEl.value = savedPrefs.drawWidth;
  }

  if (typeof savedPrefs?.chartHudHidden === "boolean") chartHudHidden = savedPrefs.chartHudHidden;
  if (savedPrefs?.toolsOpen) {
    document.body.classList.add("chart-tools-open");
    const toggleEl = document.getElementById("chartToolsToggle");
    if (toggleEl) {
      toggleEl.setAttribute("aria-expanded", "true");
      toggleEl.textContent = "Hide tools";
    }
  }
  // Auto-save chart layout whenever the page is left or hidden.
  window.addEventListener("pagehide", saveCurrentViewPrefs);
  window.addEventListener("beforeunload", saveCurrentViewPrefs);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) saveCurrentViewPrefs();
  });

  if (savedPrefs?.v133Restore && savedPrefs?.cleanTv) document.body.classList.add("clean-tv");
  syncTechButtonStates();
  document.getElementById("cleanTvBtn")?.addEventListener("click", () => {
    document.body.classList.toggle("clean-tv");
    syncTechButtonStates();
    saveCurrentViewPrefs();
    // Drawing turant hate/wapas aaye — sirf resize se overlay nahi badalta.
    if (state.analysis) renderCharts(state.analysis);
    setTimeout(() => window.dispatchEvent(new Event("resize")), 60);
  });

  const chartToolsToggle = document.getElementById("chartToolsToggle");
  if (chartToolsToggle) {
    chartToolsToggle.addEventListener("click", () => {
      const open = document.body.classList.toggle("chart-tools-open");
      chartToolsToggle.setAttribute("aria-expanded", String(open));
      chartToolsToggle.textContent = open ? "Hide tools" : "Indicators & tools";
      saveCurrentViewPrefs();
    });
  }

  const footerYearEl = document.getElementById("footerYear");
  if (footerYearEl) footerYearEl.textContent = String(new Date().getFullYear());

  const initParams = new URLSearchParams(window.location.search);
  const savedSym = String(instantSnap?.symbol || "").replace(/\.NS$/, "");
  const urlSym = (initParams.get("symbol") || savedSym || "TRENT").trim().toUpperCase();
  if (instantSnap?.stage2Filter) state.stage2Filter = instantSnap.stage2Filter;
  if (initParams.get("symbol")) document.body.classList.add("stock-mode");
  const bootSym = urlSym.endsWith(".NS") ? urlSym : `${urlSym}.NS`;
  state.symbol = bootSym;
  /* v204: boot symbol default Trent se alag ho toh naam bhi turant badlo,
     warna AGL.NS ke neeche Trent Ltd + purani price dikhti hai. */
  if (state.stockMeta.symbol !== bootSym) {
    state.stockMeta = { symbol: bootSym, name: bootSym.replace(/\.NS$/, ""), sector: "NSE Equity" };
    const hs = document.getElementById("heroSymbol");
    const hn = document.getElementById("heroName");
    const hp = document.getElementById("heroPrice");
    const hsec = document.getElementById("heroSector");
    if (hs) hs.textContent = bootSym;
    if (hn) hn.textContent = bootSym.replace(/\.NS$/, "");
    if (hp) hp.textContent = "--";
    if (hsec) hsec.textContent = "NSE Equity";
  }
  renderQuickChips();
  if (searchInput) searchInput.value = "";
  initializeWatchlistEvents();
  try {
    const savedStrip = JSON.parse(localStorage.getItem("bullopediaNiftyStrip") || "null");
    if (savedStrip) {
      const v = document.getElementById("indexStripValue");
      const c = document.getElementById("indexStripChange");
      const r = document.getElementById("indexStripRegime");
      if (v && savedStrip.v) v.textContent = savedStrip.v;
      if (c && savedStrip.c) c.textContent = savedStrip.c;
      if (r && savedStrip.r) r.textContent = savedStrip.r;
    }
    const savedStage2 = JSON.parse(localStorage.getItem("bullopediaStage2Cache") || "null");
    const instantStage2 = instantSnap?.stage2?.length ? instantSnap.stage2 : savedStage2?.stocks;
    if (instantStage2?.length) {
      const when = instantSnap?.savedAt ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(instantSnap.savedAt)) : "";
      paintStage2(instantStage2, (instantSnap?.stage2Label || savedStage2?.label || "") + (when ? " · saved " + when + " IST, fresh peeche aa raha hai" : ""), { restore: true });
    }
    // Gate / Breadth / Heatmap saved wala turant, fresh peeche se badlega.
    if (instantSnap?.gateHtml) {
      const gate = document.getElementById("marketGate");
      if (gate) { gate.className = instantSnap.gateClass || "market-gate"; gate.innerHTML = instantSnap.gateHtml; gate.hidden = false; }
    }
    if (instantSnap?.breadth) {
      const b = instantSnap.breadth, el = document.getElementById("marketBreadth");
      const set = (id, v) => { const n = document.getElementById(id); if (n && v) n.textContent = v; };
      const bar = (id, v) => { const n = document.getElementById(id); if (n && v) n.style.width = v; };
      set("breadthAdv", b.adv); set("breadthDec", b.dec); set("breadthUnch", b.unch); set("breadthAD", b.ad);
      set("breadthSource", (b.source || "") + " · saved, fresh aa raha hai");
      bar("breadthAdvBar", b.advW); bar("breadthUnchBar", b.unchW); bar("breadthDecBar", b.decW);
      if (el) el.hidden = false;
    }
    if (instantSnap?.heatmapHtml) {
      const grid = document.getElementById("heatmapGrid");
      const wrap = document.getElementById("sectorHeatmap");
      if (grid && wrap) {
        grid.innerHTML = instantSnap.heatmapHtml; wrap.hidden = false;
        const hs = document.getElementById("heatmapSource"); if (hs && instantSnap.heatmapSource) hs.textContent = instantSnap.heatmapSource + " · saved";
        grid.querySelectorAll("[data-heat-sector]").forEach((tile) => {
          tile.addEventListener("click", () => {
            window.dispatchEvent(new CustomEvent("bullopedia:openSector", { detail: { sector: tile.dataset.heatSector } }));
            document.getElementById("bullopediaIntelligencePanel")?.scrollIntoView({ behavior: "smooth", block: "start" });
          });
        });
      }
    }
  } catch {}
  const whenIdle = (fn, timeout) => {
    if ("requestIdleCallback" in window) requestIdleCallback(fn, { timeout });
    else setTimeout(fn, Math.min(timeout, 4000));
  };
  // Speed: saved Stage 2/radar pehle dikhe, bhari shard scan idle mein chale.
  // Hidden tab / data-saver / bahut slow net par auto-scan roko (manual scan hamesha chalega).
  const autoScanBlocked = () => {
    const c = navigator.connection || {};
    return document.hidden || c.saveData || /(^|-)2g$/.test(c.effectiveType || "");
  };
  const scheduleAutoScan = () => whenIdle(() => {
    if (autoScanBlocked()) {
      document.addEventListener("visibilitychange", function retry() {
        if (!document.hidden) { document.removeEventListener("visibilitychange", retry); scheduleAutoScan(); }
      });
      return;
    }
    maybeAutoScan();
  }, 9000);
  // v181: logo tab tak jab tak scanning 100% na ho. Market band / scan
  // fresh ho toh saved data load hote hi 100% karke app khul jaye.
  // v195: saved complete scan = opening 100% turant, dusri baar scan gate
  // nahi. Naya scan sirf naye din market me, woh bhi peeche — saved list
  // pehle dikhegi. Pehli baar (saved nahi) hi scanning 100% tak rukega.
  let savedScanGate = false;
  restoreSavedRadar((meta) => {
    if (meta?.status === "complete") {
      savedScanGate = true;
      bpSplashDone("Saved scan taiyaar · 100%");
    }
  }).then(() => {
    if (savedScanGate) {
      if (scanIsStale()) setTimeout(scheduleAutoScan, 7000);
    } else if (scanIsStale() && !autoScanBlocked()) {
      bpSplashSet(1, "Scanning NSE…");
      runMinerviniRadar({ auto: true });
    } else {
      bpSplashDone(getIstClock().regularHours ? "Data taiyaar hai" : "Market band · saved data taiyaar hai");
      setTimeout(scheduleAutoScan, 7000);
    }
  }).catch(() => { bpSplashFinish(0, "Saved data dikh raha hai"); setTimeout(scheduleAutoScan, 7000); });
  // Stale-check har 5 min: scan 15 min purana hote hi turant naya scan,
  // agle 15-min tick ka intezaar nahi (data late lagne ki ek wajah yahi thi).
  let scrollSaveAt = 0;
  window.addEventListener("scroll", () => {
    state.lastUserScrollAt = Date.now();
    if (Date.now() - scrollSaveAt > 4000) { scrollSaveAt = Date.now(); scheduleInstantSave({ scrollY: Math.round(window.scrollY || 0), symbol: state.symbol }); }
  }, { passive: true });
  window.addEventListener("pagehide", saveInstantNow);
  document.addEventListener("visibilitychange", () => { if (document.hidden) saveInstantNow(); });
  setInterval(maybeAutoScan, 2 * 60 * 1000);
  fetchNseLive({ force: true });
  setInterval(() => { if (getIstClock().regularHours && !document.hidden && !navigator.connection?.saveData) fetchNseLive(); }, 2 * 60 * 1000);
  // Tab/app wapas khulte hi fresh NSE snapshot, 5-min tick ka wait nahi.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && getIstClock().regularHours) { fetchNseLive(); maybeAutoScan(); }
  });
  window.addEventListener("focus", () => {
    if (getIstClock().regularHours) fetchNseLive();
  });
  // Net wapas aaye ya page cache se khule toh sab khud fresh ho jaye.
  const autoRefreshAll = () => {
    if (document.hidden || !getIstClock().regularHours) return;
    fetchNseLive();
    refreshNearLive(state.symbol);
    maybeAutoScan();
  };
  window.addEventListener("online", autoRefreshAll);
  window.addEventListener("pageshow", (e) => { if (e.persisted) autoRefreshAll(); });
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" })
        .then((reg) => reg.update().catch(() => {})).catch(() => {});
      // v196: naya code aate hi ek baar khud refresh — purana cached
      // version dusri baar scan na chalaye. Session me sirf ek baar.
      const hadController = Boolean(navigator.serviceWorker.controller);
      let swReloaded = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (swReloaded || !hadController) return;
        try {
          if (sessionStorage.getItem("bp-sw-reloaded")) return;
          sessionStorage.setItem("bp-sw-reloaded", "1");
        } catch {}
        swReloaded = true;
        location.reload();
      });
    });
  }
  whenIdle(() => ensureNseUniverse(), 6000);
  // v194: chart library page khulne ke baad idle me taiyaar rakho,
  // opening/scan ke saath ladai nahi, chart tap par turant milega.
  whenIdle(() => { if (document.body.classList.contains("bp-ready")) ensureChartLib(); }, 12000);
  // App-smooth v146: kamzor phone / data-saver / slow net par halka mode —
  // infinite animation + blur band, tap/scroll makhan. Data/live waisa hi.
  try {
    const conn = navigator.connection || {};
    if (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || "") || (navigator.hardwareConcurrency || 8) <= 4) {
      document.body.classList.add("bp-lite");
    }
  } catch {}
  // Idle mein Study page prefetch — tap par turant khule, load se takraye nahi.
  whenIdle(() => {
    if (navigator.connection?.saveData) return;
    const l = document.createElement("link");
    l.rel = "prefetch"; l.href = "learn.html"; document.head.appendChild(l);
  }, 12000);
  // v180 animation 2: card/section scroll par smooth upar aaye, ek baar.
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches && "IntersectionObserver" in window) {
    const revealEls = document.querySelectorAll(".app-shell .card, .app-shell .bullopedia-panel, .app-shell .hero, .app-shell .market-gate, .app-shell .index-strip, .app-shell .market-breadth, .app-shell .sector-heatmap");
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en, i) => {
        if (!en.isIntersecting) return;
        en.target.style.transitionDelay = Math.min(i * 45, 180) + "ms";
        en.target.classList.add("bp-revealed");
        io.unobserve(en.target);
      });
    }, { threshold: 0.06, rootMargin: "0px 0px -4% 0px" });
    revealEls.forEach((el) => { el.classList.add("bp-reveal"); io.observe(el); });
    // Safety: koi card chhupa na reh jaye.
    setTimeout(() => revealEls.forEach((el) => el.classList.add("bp-revealed")), 6000);
  }
  // Saved selected chart turant paint, fresh data peeche silently.
  let instantChartShown = false;
  try {
    const ch = instantSnap?.chart;
    if (ch?.symbol === bootSym && ch.bars?.length > 60) {
      state.stockMeta = (ch.meta && ch.meta.symbol === bootSym) ? ch.meta : state.stockMeta;
      state.fullDailyBars = expandBars(ch.bars);
      if (ch.nifty?.length > 60) state.niftyDailyBars = expandBars(ch.nifty);
      state.studyIndex = state.fullDailyBars.length - 1;
      runStudySlice();
      instantChartShown = Boolean(state.analysis);
      if (instantChartShown) setLoading(false);
    }
  } catch {}
  loadAndAnalyze(bootSym, { silent: instantChartShown });
  if (instantSnap?.scrollY > 40 && Date.now() - (instantSnap.savedAt || 0) < 12 * 60 * 60 * 1000) {
    requestAnimationFrame(() => setTimeout(() => window.scrollTo(0, instantSnap.scrollY), 60));
  }

  // v155 Pull-to-Refresh: upar se kheecho, data fresh — app jaisa.
  // Chart gesture/scroll se takraye nahi: sirf page ke sabse upar, neeche kheechne par.
  try {
    const ptrEl = document.createElement("div");
    ptrEl.className = "bp-ptr"; ptrEl.textContent = "↓ Kheecho, fresh data aayega";
    document.body.appendChild(ptrEl);
    let ptrY = null, ptrDist = 0, ptrBusy = false;
    document.addEventListener("touchstart", (e) => {
      ptrY = (window.scrollY <= 0 && e.touches.length === 1) ? e.touches[0].clientY : null;
      ptrDist = 0;
    }, { passive: true });
    document.addEventListener("touchmove", (e) => {
      if (ptrY === null || ptrBusy) return;
      ptrDist = e.touches[0].clientY - ptrY;
      if (ptrDist > 10 && window.scrollY <= 0) {
        ptrEl.style.transform = `translate(-50%, ${Math.min(ptrDist * 0.55, 64)}px)`;
        ptrEl.style.opacity = "1";
        ptrEl.textContent = ptrDist > 80 ? "↻ Chhodo, fresh ho jayega" : "↓ Kheecho, fresh data aayega";
      }
    }, { passive: true });
    document.addEventListener("touchend", async () => {
      const go = ptrY !== null && ptrDist > 80 && !ptrBusy;
      ptrY = null; ptrDist = 0;
      if (!go) { ptrEl.style.transform = "translate(-50%,-60px)"; ptrEl.style.opacity = "0"; return; }
      ptrBusy = true;
      ptrEl.textContent = "↻ Fresh data aa raha hai…";
      try { navigator.vibrate?.(15); } catch {}
      try {
        await fetchNseLive({ force: true });
        refreshNearLive(state.symbol);
        maybeAutoScan();
        ptrEl.textContent = "✓ Fresh ho gaya";
      } catch { ptrEl.textContent = "Net slow hai, phir kheecho"; }
      setTimeout(() => { ptrEl.style.transform = "translate(-50%,-60px)"; ptrEl.style.opacity = "0"; ptrBusy = false; }, 900);
    }, { passive: true });
  } catch {}
})();
