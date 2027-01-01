/* Bullopedia Latest News tab (v201) — Google News RSS, free, no key.
   Google Finance ka direct data nahi milta; wahi market khabar Google News
   RSS se aati hai. Rasta: rss2json (CORS-free JSON) pehle, fail ho toh
   AllOrigins/Codetabs se raw RSS XML parse. Kuch na mile toh sach message,
   fake khabar kabhi nahi. */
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
  var savedVisibility = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function rssUrl(q) {
    return "https://news.google.com/rss/search?q=" + encodeURIComponent(q) +
      "&hl=en-IN&gl=IN&ceid=IN:en";
  }
  function fetchTimeout(url, ms) {
    var ctrl = ("AbortController" in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, ms) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal } : undefined).then(function (r) {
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
  function norm(title, link, pubDate, source) {
    var time = Date.parse(pubDate || "");
    if (!title || !link || isNaN(time)) return null;
    return { title: cleanTitle(title, source), link: link, time: time, source: source || "Google News" };
  }
  function viaRss2json(q) {
    var url = "https://api.rss2json.com/v1/api.json?rss_url=" + encodeURIComponent(rssUrl(q));
    return fetchTimeout(url, 12000).then(function (r) { return r.json(); }).then(function (data) {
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
        return fetchTimeout(p, 12000).then(function (r) { return r.text(); }).then(parseRssXml);
      });
    });
    return chain;
  }
  function fetchQuery(q) {
    return viaRss2json(q).catch(function () { return viaProxy(q); });
  }
  function timeAgo(time) {
    var mins = Math.max(0, Math.round((Date.now() - time) / 60000));
    if (mins < 1) return "abhi";
    if (mins < 60) return mins + " min ago";
    var hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + (hrs === 1 ? " hour ago" : " hours ago");
    var days = Math.floor(hrs / 24);
    return days + (days === 1 ? " day ago" : " days ago");
  }
  function render() {
    var list = $("bpNewsList");
    var more = $("bpNewsMoreBtn");
    var status = $("bpNewsStatus");
    if (!list) return;
    if (!items.length) {
      list.innerHTML = '<p class="bp-news-empty">Abhi khabar nahi aa rahi bhai. Internet check karke Refresh dabao — fake khabar nahi dikhayenge.</p>';
      if (more) more.hidden = true;
      return;
    }
    list.innerHTML = items.slice(0, shown).map(function (it) {
      return '<a class="bp-news-item" href="' + esc(it.link) + '" target="_blank" rel="noopener">' +
        '<span class="bp-news-time"><i></i>' + esc(timeAgo(it.time)) + "</span>" +
        '<span class="bp-news-body"><span class="bp-news-source">' + esc(it.source) + "</span>" +
        '<span class="bp-news-headline">' + esc(it.title) + "</span></span></a>";
    }).join("");
    if (more) more.hidden = shown >= items.length;
    if (status && loadedAt) {
      var d = new Date(loadedAt);
      status.textContent = items.length + " khabar · fresh " +
        d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) + " IST";
    }
  }
  function load(force) {
    if (loading) return;
    if (!force && items.length && Date.now() - loadedAt < 5 * 60 * 1000) { render(); return; }
    loading = true;
    var status = $("bpNewsStatus");
    if (status) status.textContent = "Khabar aa rahi hai…";
    Promise.allSettled(QUERIES.map(fetchQuery)).then(function (results) {
      loading = false;
      var seen = {};
      var merged = [];
      results.forEach(function (r) {
        if (r.status !== "fulfilled") return;
        r.value.forEach(function (it) {
          var key = it.title.toLowerCase().slice(0, 80);
          if (seen[key]) return;
          seen[key] = true;
          merged.push(it);
        });
      });
      merged.sort(function (a, b) { return b.time - a.time; });
      if (merged.length) {
        items = merged;
        shown = PAGE;
        loadedAt = Date.now();
      }
      render();
    });
  }
  function viewNodes() {
    return [
      $("minerviniBuySection"), $("bullopediaIntelligencePanel"),
      document.querySelector(".quick-bar"), $("radarSection"),
      $("alertBanner"), $("heroStrip"), document.querySelector(".workspace"),
      $("personalWatchlistPanel")
    ].filter(Boolean);
  }
  function openNews() {
    var panel = $("bpNewsPanel");
    var tab = $("bpNewsTab");
    if (!panel || !panel.classList.contains("hidden")) { load(false); return; }
    var nodes = viewNodes();
    savedVisibility = nodes.map(function (n) { return [n, n.classList.contains("hidden")]; });
    nodes.forEach(function (n) { n.classList.add("hidden"); });
    document.querySelectorAll(".bullopedia-tab-btn").forEach(function (b) {
      b.classList.toggle("active", b === tab);
    });
    panel.classList.remove("hidden");
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
    load(false);
  }
  function closeNews() {
    var panel = $("bpNewsPanel");
    if (!panel || panel.classList.contains("hidden")) return;
    panel.classList.add("hidden");
    $("bpNewsTab")?.classList.remove("active");
    if (savedVisibility) {
      savedVisibility.forEach(function (pair) { pair[0].classList.toggle("hidden", pair[1]); });
      savedVisibility = null;
    }
  }
  function init() {
    var tab = $("bpNewsTab");
    if (!tab) return;
    tab.addEventListener("click", openNews);
    $("bpNewsMoreBtn")?.addEventListener("click", function () { shown += PAGE; render(); });
    $("bpNewsRefreshBtn")?.addEventListener("click", function () { load(true); });
    document.getElementById("bullopediaTabs")?.addEventListener("click", function (event) {
      if (event.target.closest("[data-bp-tab]") || event.target.closest("#personalWatchlistTab")) closeNews();
    });
    document.querySelector(".bottom-tab-bar")?.addEventListener("click", function (event) {
      if (event.target.closest("#bpNewsBottomBtn")) return;
      closeNews();
    });
    $("bpNewsBottomBtn")?.addEventListener("click", openNews);
    setInterval(function () {
      var panel = $("bpNewsPanel");
      if (panel && !panel.classList.contains("hidden")) load(false);
    }, 5 * 60 * 1000);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
