/* Bullopedia Latest News page (v206) — alag page news.html, Study/learn.html jaisa.
   Google News RSS, free, no key. Google Finance ka direct data nahi milta;
   wahi market khabar Google News RSS se aati hai. Rasta: rss2json pehle,
   fail ho toh AllOrigins/Codetabs se raw RSS XML parse.
   Khabar me stock ka naam/symbol pakka mile toh neeche chip lagega —
   chip tap = Bullopedia chart (./?symbol=TICKER), headline tap = khabar.
   Galat chip kabhi nahi: aam shabd (Power, India) par chip nahi, ek naam
   do stock ka ho toh woh naam hi hata diya jata hai. Fake khabar kabhi nahi. */
(function () {
  "use strict";
  var QUERIES = [
    "Indian stock market Nifty Sensex when:1d",
    "NSE BSE shares stock market India when:1d",
    "IPO earnings results India stocks when:1d"
  ];
  var PAGE = 12;
  var items = [];
  var shown = PAGE;
  var loading = false;
  var loadedAt = 0;
  var liveNote = ""; /* refresh fail note, professional English */
  var aliasMap = null; /* normalized alias -> {ticker, name} */
  var tickerSet = {};

  /* Aam shabd — in par akela chip kabhi nahi. */
  var GENERIC = {};
  ("india indian power energy bank banks finance financial industries industry " +
   "limited ltd private company corporation corp services service technologies " +
   "technology systems solutions holdings group international global national " +
   "general first united new modern royal prime capital markets market securities " +
   "investments investment pharmaceuticals pharma healthcare health life care " +
   "eternal future premier supreme classic electronics electrical engineering " +
   "motors motor auto automobiles steel cement chemicals chemical foods food " +
   "textiles textile garments infra infrastructure constructions construction " +
   "projects project ventures enterprise enterprises associates brothers sons " +
   "state central northern southern eastern western metro city urban rural " +
   "sun moon star golden silver diamond crystal imperial crown and of the for").split(" ")
    .forEach(function (w) { GENERIC[w] = true; });

  /* Mashhoor chhota naam jo company name se seedha nahi banta.
     Sirf tab lagega jab ticker universe me sach me ho. */
  var CURATED = {
    "SBIN": ["sbi", "state bank"],
    "LT": ["l&t", "larsen and toubro", "larsen"],
    "HINDUNILVR": ["hul", "hindustan unilever"],
    "M&M": ["m&m", "mahindra and mahindra"],
    "KOTAKBANK": ["kotak bank", "kotak mahindra"],
    "ETERNAL": ["zomato"],
    "BHARTIARTL": ["airtel", "bharti airtel"],
    "MARUTI": ["maruti suzuki", "maruti"],
    "IOC": ["indian oil"],
    "ULTRACEMCO": ["ultratech cement", "ultratech"],
    "ASIANPAINT": ["asian paints"],
    "NESTLEIND": ["nestle india", "nestle"],
    "SUNPHARMA": ["sun pharma"],
    "DRREDDY": ["dr reddy", "dr reddys", "reddy labs"],
    "DIVISLAB": ["divis labs", "divi labs"],
    "APOLLOHOSP": ["apollo hospitals", "apollo hospital"],
    "MAXHEALTH": ["max healthcare"],
    "TRENT": ["trent"],
    "TITAN": ["titan company"],
    "SBILIFE": ["sbi life"],
    "HDFCLIFE": ["hdfc life"],
    "ICICIPRULI": ["icici prudential life", "icici pru life"],
    "ICICIGI": ["icici lombard"],
    "HDFCBANK": ["hdfc bank"],
    "ICICIBANK": ["icici bank"],
    "AXISBANK": ["axis bank"],
    "BAJFINANCE": ["bajaj finance"],
    "BAJAJFINSV": ["bajaj finserv"]
  };
  /* Exchange ke naam par chip kabhi nahi — "BSE Sensex / NSE-BSE" wali
     khabar BSE company ki khabar nahi hoti (v206 fix). */
  var NO_CHIP = { "BSE": true, "NSE": true };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function normText(s) {
    return " " + String(s || "").toLowerCase()
      .replace(/&/g, " and ").replace(/['’]/g, "")
      .replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim() + " ";
  }
  function coreName(name) {
    var words = normText(name).trim().split(" ").filter(Boolean);
    if (words[0] === "the") words.shift();
    var suffix = { limited: 1, ltd: 1, private: 1, pvt: 1, company: 1, co: 1, corporation: 1, corp: 1 };
    while (words.length > 1 && suffix[words[words.length - 1]]) words.pop();
    if (words.length > 2 && words[words.length - 2] === "and") words.splice(words.length - 2, 2);
    /* "Polycab India" -> polycab, par "Coal India" -> coal india hi rahe
       (akela "coal" aam shabd hai, galat chip lagega). */
    if (words.length > 1 && words[words.length - 1] === "india") {
      var rest = words.slice(0, -1);
      if (rest.length >= 2 || (rest[0].length >= 5 && !GENERIC[rest[0]])) words = rest;
    }
    return words;
  }
  function aliasValid(words) {
    if (!words.length) return false;
    if (words.length === 1) return words[0].length >= 5 && !GENERIC[words[0]];
    /* "sbi life" jaisa naam bhi pakka hai: pehla shabd chhota par
       khaas (sbi/hdfc/icici) aur dusra aam ho tab bhi alias bane,
       warna "SBI Life" par galat SBIN chip lagta tha (v206). */
    return words.some(function (w) { return !GENERIC[w] && w.length >= 3; });
  }
  function buildAliases(stocks) {
    var map = {}; /* alias -> {ticker: {ticker,name}} ambiguity pakadne ke liye */
    function add(alias, stock) {
      alias = alias.trim();
      if (!alias) return;
      if (!map[alias]) map[alias] = {};
      map[alias][stock.ticker] = stock;
    }
    stocks.forEach(function (st) {
      if (!st || !st.ticker || !st.name) return;
      tickerSet[st.ticker] = st;
      var core = coreName(st.name);
      if (aliasValid(core)) add(core.join(" "), st);
      if (core.length >= 3) {
        var first2 = core.slice(0, 2);
        if (aliasValid(first2)) add(first2.join(" "), st);
      }
      var initials = 0;
      while (initials < core.length && core[initials].length === 1) initials++;
      if (initials >= 2 && core.length > initials) {
        add(core.slice(0, initials).join("") + " " + core.slice(initials).join(" "), st);
      }
    });
    Object.keys(CURATED).forEach(function (ticker) {
      var st = tickerSet[ticker];
      if (!st) return;
      CURATED[ticker].forEach(function (a) { add(normText(a).trim(), st); });
    });
    aliasMap = {};
    Object.keys(map).forEach(function (alias) {
      var tickers = Object.keys(map[alias]);
      if (tickers.length === 1) aliasMap[alias] = map[alias][tickers[0]];
      /* ek naam, do stock = pakka nahi, chip nahi */
    });
    return aliasMap;
  }
  function matchStocks(title) {
    if (!aliasMap) return [];
    var hay = normText(title);
    var found = []; /* {st, pos} — chip headline ke order me */
    var claimed = [];
    var aliases = Object.keys(aliasMap).sort(function (a, b) { return b.length - a.length; });
    for (var i = 0; i < aliases.length; i++) {
      var alias = aliases[i];
      var at = hay.indexOf(" " + alias + " ");
      if (at < 0) continue;
      var start = at + 1, end = start + alias.length;
      if (claimed.some(function (c) { return start < c[1] && end > c[0]; })) continue;
      var st = aliasMap[alias];
      if (found.some(function (f) { return f.st.ticker === st.ticker; })) continue;
      claimed.push([start, end]);
      found.push({ st: st, pos: start });
    }
    /* Symbol wala rasta: headline me BADA akshar me ticker (TCS, KEI, SBIN).
       Aam shabd wala ticker nahi, chhota ticker nahi. */
    var tokens = String(title || "").split(/[^A-Za-z0-9&-]+/).filter(Boolean);
    tokens.forEach(function (tok) {
      if (tok.length < 3 || tok !== tok.toUpperCase()) return;
      var st = tickerSet[tok];
      if (!st || NO_CHIP[tok] || GENERIC[tok.toLowerCase()]) return;
      if (found.some(function (f) { return f.st.ticker === st.ticker; })) return;
      found.push({ st: st, pos: hay.indexOf(" " + tok.toLowerCase() + " ") });
    });
    found.sort(function (a, b) { return a.pos - b.pos; });
    return found.slice(0, 3).map(function (f) { return f.st; });
  }
  function shortName(st) {
    var core = coreName(st.name);
    return core.map(function (w) {
      return w.length <= 3 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1);
    }).join(" ");
  }

  function rssUrl(q) {
    /* Cache-bust: har refresh par nayi request, proxy purani khabar na de. */
    return "https://news.google.com/rss/search?q=" + encodeURIComponent(q) +
      "&hl=en-IN&gl=IN&ceid=IN:en&_=" + Date.now();
  }
  function fetchTimeout(url, ms) {
    var ctrl = ("AbortController" in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms) : null;
    return fetch(url, Object.assign({ cache: "no-store" }, ctrl ? { signal: ctrl.signal } : {})).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r;
    }, function (e) { if (timer) clearTimeout(timer); throw e; });
  }
  function cleanTitle(title, source) {
    var t = String(title || "").trim();
    if (source && t.toLowerCase().endsWith(" - " + source.toLowerCase())) {
      t = t.slice(0, t.length - source.length - 3).trim();
    }
    return t;
  }
  /* Faltu SEO khabar asli khabar nahi — list se bahar (v206). */
  function isSeoTitle(title) {
    return /share price today|stock price today|share price target|stock price target/i.test(String(title || ""));
  }
  function norm(title, link, pubDate, source) {
    var time = Date.parse(pubDate || "");
    if (!title || !link || isNaN(time) || isSeoTitle(title)) return null;
    return { title: cleanTitle(title, source), link: link, time: time, source: source || "Google News" };
  }
  function viaRss2json(q) {
    var url = "https://api.rss2json.com/v1/api.json?rss_url=" + encodeURIComponent(rssUrl(q));
    return fetchTimeout(url, 9000).then(function (r) { return r.json(); }).then(function (data) {
      if (!data || data.status !== "ok" || !Array.isArray(data.items)) throw new Error("rss2json empty");
      return data.items.map(function (it) {
        var source = "";
        var m = / - ([^-]+)$/.exec(String(it.title || ""));
        if (m) source = m[1].trim();
        return norm(it.title, it.link, it.pubDate, source);
      }).filter(Boolean);
    });
  }
  function parseRssXml(text) {
    var doc = new DOMParser().parseFromString(text, "text/xml");
    var nodes = doc.querySelectorAll("item");
    var out = [];
    nodes.forEach(function (node) {
      function txt(tag) { var el = node.querySelector(tag); return el ? el.textContent : ""; }
      var item = norm(txt("title"), txt("link"), txt("pubDate"), txt("source"));
      if (item) out.push(item);
    });
    if (!out.length) throw new Error("rss empty");
    return out;
  }
  function viaProxy(q) {
    var target = encodeURIComponent(rssUrl(q));
    var proxies = [
      "https://api.allorigins.win/raw?url=" + target,
      "https://api.codetabs.com/v1/proxy?quest=" + target
    ];
    var chain = Promise.reject(new Error("start"));
    proxies.forEach(function (p) {
      chain = chain.catch(function () {
        return fetchTimeout(p, 9000).then(function (r) { return r.text(); }).then(parseRssXml);
      });
    });
    return chain;
  }
  function fetchQuery(q) {
    return viaRss2json(q).catch(function () { return viaProxy(q); });
  }
  function timeAgo(time) {
    var mins = Math.max(0, Math.round((Date.now() - time) / 60000));
    if (mins < 1) return "just now";
    if (mins < 60) return mins + " min ago";
    var hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + (hrs === 1 ? " hour ago" : " hours ago");
    var days = Math.floor(hrs / 24);
    return days + (days === 1 ? " day ago" : " days ago");
  }
  function chipsHtml(title) {
    var stocks = matchStocks(title);
    if (!stocks.length) return "";
    return '<span class="bp-news-chips">' + stocks.map(function (st) {
      return '<a class="bp-news-chip" href="./?symbol=' + encodeURIComponent(st.ticker) +
        '&v=206" aria-label="View ' + esc(st.ticker) + ' chart">📈 ' + esc(st.ticker) +
        ' · ' + esc(shortName(st)) + "</a>";
    }).join("") + "</span>";
  }
  function render() {
    var list = $("bpNewsList");
    var more = $("bpNewsMoreBtn");
    var status = $("bpNewsStatus");
    if (!list) return;
    if (!items.length) {
      list.innerHTML = '<p class="bp-news-empty">News is unavailable right now. Please check your connection and tap Refresh.</p>';
      if (more) more.hidden = true;
      return;
    }
    list.innerHTML = items.slice(0, shown).map(function (it) {
      return '<div class="bp-news-item">' +
        '<span class="bp-news-time"><i></i>' + esc(timeAgo(it.time)) + "</span>" +
        '<span class="bp-news-body"><span class="bp-news-source">' + esc(it.source) + "</span>" +
        '<a class="bp-news-headline" href="' + esc(it.link) + '" target="_blank" rel="noopener">' +
        esc(it.title) + "</a>" + chipsHtml(it.title) + "</span></div>";
    }).join("");
    if (more) more.hidden = shown >= items.length;
    if (status && loadedAt) {
      var d = new Date(loadedAt);
      status.textContent = items.length + " stories · Updated " +
        d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) + " IST" +
        (liveNote ? " · " + liveNote : "");
    }
  }
  function applyItems(merged, updatedMs) {
    if (!merged.length) return false;
    merged.sort(function (a, b) { return b.time - a.time; });
    items = merged;
    shown = PAGE;
    loadedAt = updatedMs || Date.now();
    render();
    return true;
  }
  function loadSaved() {
    /* Same-origin data/news.json, refreshed hourly by GitHub Actions.
       This is the reliable path; browser CORS proxies are only a bonus. */
    return fetchTimeout("data/news.json?t=" + Date.now(), 12000)
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var list = (data && data.items) || [];
        var merged = list.map(function (it) {
          return norm(it.title, it.link, new Date(it.time).toISOString(), it.source);
        }).filter(Boolean);
        var updatedMs = data && data.updatedAt ? Date.parse(data.updatedAt) : 0;
        return applyItems(merged, updatedMs || Date.now());
      })
      .catch(function () { return false; });
  }
  function loadLive() {
    return Promise.allSettled(QUERIES.map(fetchQuery)).then(function (results) {
      var seen = {};
      var merged = [];
      var anyLive = false;
      results.forEach(function (r) {
        if (r.status !== "fulfilled" || !r.value.length) return;
        anyLive = true;
        r.value.forEach(function (it) {
          var key = it.title.toLowerCase().slice(0, 80);
          if (seen[key]) return;
          seen[key] = true;
          merged.push(it);
        });
      });
      if (!anyLive || !merged.length) return false;
      /* Live khabar purani list ke saath jod do — nayi upar, purani gayab nahi. */
      items.forEach(function (it) {
        var key = it.title.toLowerCase().slice(0, 80);
        if (seen[key]) return;
        seen[key] = true;
        merged.push(it);
      });
      merged.sort(function (a, b) { return b.time - a.time; });
      liveNote = "";
      applyItems(merged.slice(0, 80), Date.now());
      return true;
    });
  }
  function setRefreshing(on) {
    var btn = $("bpNewsRefreshBtn");
    var status = $("bpNewsStatus");
    if (btn) {
      btn.disabled = on;
      btn.textContent = on ? "Refreshing…" : "↻ Refresh";
      btn.classList.toggle("bp-refreshing", on);
    }
    if (status && on) status.textContent = "Refreshing latest news…";
  }
  function load(force) {
    if (loading) return;
    if (!force && items.length && Date.now() - loadedAt < 5 * 60 * 1000) { render(); return; }
    loading = true;
    setRefreshing(true);
    /* Pehle saved khabar turant (makhan), fir peeche live fresh try. */
    var first = items.length ? Promise.resolve(true) : loadSaved();
    first.then(function () { return loadLive(); }).then(function (liveOk) {
      loading = false;
      setRefreshing(false);
      if (!liveOk && items.length) {
        liveNote = "Latest update unavailable — showing last saved news";
      }
      render();
    }, function () {
      loading = false;
      setRefreshing(false);
      if (items.length) liveNote = "Latest update unavailable — showing last saved news";
      render();
    });
  }
  function loadUniverse() {
    return fetchTimeout("nse-universe.json", 12000)
      .then(function (r) { return r.json(); })
      .then(function (data) { buildAliases((data && data.stocks) || []); })
      .catch(function () { aliasMap = {}; });
  }
  function init() {
    if (!$("bpNewsList")) return;
    $("bpNewsMoreBtn")?.addEventListener("click", function () { shown += PAGE; render(); });
    $("bpNewsRefreshBtn")?.addEventListener("click", function () { load(true); });
    loadUniverse().then(function () { if (items.length) render(); });
    load(false);
    setInterval(function () { load(false); }, 5 * 60 * 1000);
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { buildAliases: buildAliases, matchStocks: matchStocks, coreName: coreName, isSeoTitle: isSeoTitle };
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }
})();
