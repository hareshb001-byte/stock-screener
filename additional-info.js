// Bullopedia v168: Additional Important Information (FII/DII + Main Catalyst)
// Jagah: stock open hone par chart ke seedha neeche wala card.
// Rule (Haresh, 2026-12-28): data hai toh dikhao, nahi hai toh woh hissa
// ya poora card hi mat dikhao. "Data unavailable" / "N/A" kabhi nahi.
// Data: data/additional-info.json — yahan koi number invent nahi hota.
// v179: Result wala nishan — result 5 din ke andar ho toh chart ke neeche
// chetaavni aur list row me chhota badge. Data: data/result-dates.json
// (NSE board meeting intimation). Pakki date na ho toh nishan hi nahi.
(function (global) {
  "use strict";
  var DATA_URL = "./data/additional-info.json";
  var RESULT_URL = "./data/result-dates.json";
  var NEWS_URL = "./data/stock-news.json"; // v200: Breakout Global sheet STOCK NEWS
  var cache = null;
  var loading = null;
  var resultCache = null;
  var resultLoading = null;
  var newsCache = null;
  var newsLoading = null;
  var detailSymbol = null;

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function cleanSymbol(sym) {
    return String(sym || "").trim().toUpperCase().replace(/\.NS$/, "").replace(/\.BO$/, "");
  }
  function load() {
    if (cache) return Promise.resolve(cache);
    if (loading) return loading;
    loading = fetch(DATA_URL, { cache: "no-cache" })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) { cache = j || {}; return cache; })
      .catch(function () { cache = { stocks: {} }; return cache; });
    return loading;
  }

  function loadResults() {
    if (resultCache) return Promise.resolve(resultCache);
    if (resultLoading) return resultLoading;
    resultLoading = fetch(RESULT_URL, { cache: "no-cache" })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) { resultCache = j || { results: {} }; return resultCache; })
      .catch(function () { resultCache = { results: {} }; return resultCache; });
    return resultLoading;
  }

  function loadNews() {
    if (newsCache) return Promise.resolve(newsCache);
    if (newsLoading) return newsLoading;
    newsLoading = fetch(NEWS_URL, { cache: "no-cache" })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) { newsCache = j || { stocks: {} }; return newsCache; })
      .catch(function () { newsCache = { stocks: {} }; return newsCache; });
    return newsLoading;
  }

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // Result 5 din ke andar ho tabhi info milti hai, warna null (nishan nahi).
  function resultInfo(symbol, data, now) {
    var entry = data && data.results ? data.results[cleanSymbol(symbol)] : null;
    if (!entry || !entry.date) return null;
    var p = String(entry.date).split("-");
    if (p.length !== 3) return null;
    var when = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    var t = now || new Date();
    var today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
    var days = Math.round((when.getTime() - today) / 86400000);
    if (days < 0 || days > 5) return null;
    return {
      date: entry.date, days: days,
      label: (+p[2]) + " " + (MONTHS[+p[1] - 1] || ""),
      dinText: days === 0 ? "aaj" : days === 1 ? "kal" : days + " din me"
    };
  }

  function resultBlockHtml(symbol, data) {
    var info = resultInfo(symbol, data);
    if (!info) return "";
    var cls = info.days <= 1 ? "addinfo-result-red" : "addinfo-result-yellow";
    return '<div class="addinfo-block"><div class="addinfo-result ' + cls + '">' +
      "⚠ Result paas hai · " + esc(info.label) + " · " + esc(info.dinText) +
      " — naya trade savdhani</div>" +
      '<div class="addinfo-note">Board meeting date, exchange intimation se' +
      (data && data.updated ? " · updated " + esc(data.updated) : "") +
      "</div></div>";
  }

  // List rows (Daily Top 20 / Minervini Elite / Stage 2) me chhota badge.
  function decorateRows() {
    if (!resultCache) return;
    var rows = document.querySelectorAll("[data-stage2-symbol], [data-open-sym]");
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (row.querySelector(".result-badge")) continue;
      var sym = row.getAttribute("data-stage2-symbol") ||
                row.getAttribute("data-open-sym");
      var info = resultInfo(sym, resultCache);
      if (!info) continue;
      var host = row.querySelector(".elite-sym") || row;
      var badge = document.createElement("span");
      badge.className = "result-badge " +
        (info.days <= 1 ? "result-badge-red" : "result-badge-yellow");
      badge.textContent = "Result " + info.label;
      host.appendChild(badge);
    }
  }

  var decorateTimer = null;
  function queueDecorate() {
    if (decorateTimer) return;
    decorateTimer = setTimeout(function () {
      decorateTimer = null;
      decorateRows();
    }, 250);
  }

  function hasNum(v) { return v != null && !isNaN(Number(v)); }
  function pct(v) { return Number(v).toFixed(2) + "%"; }
  function changeHtml(latest, prev) {
    var d = Math.round((Number(latest) - Number(prev)) * 100) / 100;
    if (d > 0) return '<span class="addinfo-change addinfo-up">▲ +' + d.toFixed(2) + ' pts</span>';
    if (d < 0) return '<span class="addinfo-change addinfo-down">▼ ' + d.toFixed(2) + ' pts</span>';
    return '<span class="addinfo-change addinfo-flat">■ 0.00 pts</span>';
  }
  // Sirf asli holding ho tabhi row banti hai.
  function holdingRow(label, h) {
    if (!h || !hasNum(h.latest)) return "";
    var html = '<div class="addinfo-line"><span class="addinfo-label">' + label + '</span>' +
      '<span class="addinfo-val">' + pct(h.latest) +
      (h.latestQ ? ' <span class="addinfo-prev">(' + esc(h.latestQ) + ')</span>' : "") + '</span>';
    if (hasNum(h.prev)) {
      html += '<span class="addinfo-prev">pehle ' + pct(h.prev) +
        (h.prevQ ? ' (' + esc(h.prevQ) + ')' : "") + '</span>' +
        changeHtml(h.latest, h.prev);
    }
    return html + "</div>";
  }

  // Jo hissa asli data ke saath hai sirf wahi banta hai; kuch na ho toh "".
  function panelBodyHtml(symbol, data, resultData, newsData) {
    var sym = cleanSymbol(symbol);
    var entry = data && data.stocks ? data.stocks[sym] : null;
    var blocks = [];
    var resultBlock = resultBlockHtml(sym, resultData);
    if (resultBlock) blocks.push(resultBlock);
    entry = entry || {};

    var fii = holdingRow("FII", entry.fii);
    var dii = holdingRow("DII", entry.dii);
    if (fii || dii) {
      var hold = '<div class="addinfo-block"><div class="addinfo-head">FII / DII Position' +
        '<span class="addinfo-src">quarterly shareholding</span></div>' + fii + dii;
      if (entry.holdingSource || entry.holdingAsOf) {
        hold += '<div class="addinfo-note">Source: ' +
          esc(entry.holdingSource || "exchange shareholding filing") +
          (entry.holdingAsOf ? " · " + esc(entry.holdingAsOf) : "") + "</div>";
      }
      blocks.push(hold + "</div>");
    }

    var c = entry.catalyst;
    if (c && c.title && c.type !== "Results") { // v193 aam result filing catalyst nahi
      var tagCls = /negative/i.test(c.tag || "") ? "addinfo-tag-neg"
        : /neutral/i.test(c.tag || "") ? "addinfo-tag-neu" : "addinfo-tag-pos";
      var cat = '<div class="addinfo-block"><div class="addinfo-head">Main Catalyst' +
        '<span class="addinfo-src">last 90 din</span></div>' +
        '<div class="addinfo-catalyst"><span class="addinfo-tag ' + tagCls + '">' +
        esc(c.tag || "Positive") + "</span>" +
        (c.type ? '<span class="addinfo-type">' + esc(c.type) + "</span>" : "") +
        '<div class="addinfo-title">' + esc(c.title) + "</div>";
      var meta = [c.date, c.source].filter(Boolean).map(esc).join(" · ");
      if (meta || c.url) {
        cat += '<div class="addinfo-note">' + meta +
          (c.url ? (meta ? " · " : "") + '<a href="' + esc(c.url) +
            '" target="_blank" rel="noopener">source kholo →</a>' : "") + "</div>";
      }
      blocks.push(cat + "</div></div>");
    }

    // v200: stock news + broker target (Breakout Global sheet se).
    var ne = newsData && newsData.stocks ? newsData.stocks[sym] : null;
    if (ne && ne.news && ne.news.headline) {
      var n = ne.news;
      var nCls = /negative/i.test(n.impact || "") ? "addinfo-tag-neg"
        : /neutral/i.test(n.impact || "") ? "addinfo-tag-neu" : "addinfo-tag-pos";
      var nb = '<div class="addinfo-block"><div class="addinfo-head">Stock News' +
        '<span class="addinfo-src">' + esc(n.date || "") + '</span></div>' +
        '<div class="addinfo-catalyst"><span class="addinfo-tag ' + nCls + '">' +
        esc(n.impact || "Neutral") + '</span>' +
        '<div class="addinfo-title">' + esc(n.headline) + '</div>';
      var nmeta = [n.source].filter(Boolean).map(esc).join(" \u00b7 ");
      if (nmeta || n.url) {
        nb += '<div class="addinfo-note">' + nmeta +
          (n.url ? (nmeta ? " \u00b7 " : "") + '<a href="' + esc(n.url) +
            '" target="_blank" rel="noopener">khabar kholo \u2192</a>' : "") + '</div>';
      }
      blocks.push(nb + '</div></div>');
    }
    if (ne && ne.broker && hasNum(ne.broker.target)) {
      var b = ne.broker;
      var up = hasNum(b.upside)
        ? ' <span class="addinfo-change ' + (Number(b.upside) >= 0 ? 'addinfo-up' : 'addinfo-down') + '">' +
          (Number(b.upside) >= 0 ? '\u25b2 +' : '\u25bc ') + Number(b.upside).toFixed(1) + '%</span>' : '';
      var bb = '<div class="addinfo-block"><div class="addinfo-head">Broker Target' +
        '<span class="addinfo-src">' + esc(b.reportDate || "") + '</span></div>' +
        '<div class="addinfo-line"><span class="addinfo-val">\u20b9' +
        Number(b.target).toLocaleString('en-IN') + '</span>' + up +
        (b.rating ? '<span class="addinfo-type">' + esc(b.rating) + '</span>' : '') + '</div>' +
        '<div class="addinfo-note">' + esc(b.house || '') + '</div></div>';
      blocks.push(bb);
    }

    if (!blocks.length) return "";
    var html = blocks.join("");
    if (data.updated) {
      html += '<div class="addinfo-note addinfo-updated">Additional info updated: ' +
        esc(data.updated) + "</div>";
    }
    return html;
  }

  // Chart ke neeche wala card: data ho toh khula dikhe, na ho toh card hi nahi.
  function setDetailSymbol(symbol) {
    detailSymbol = cleanSymbol(symbol);
    var card = document.getElementById("addInfoDetailCard");
    var panel = document.getElementById("addInfoDetailPanel");
    var toggle = document.getElementById("addInfoDetailToggle");
    var wrap = document.getElementById("addInfoDetailWrap");
    if (!card || !panel) return;
    if (toggle) toggle.dataset.addinfoToggle = detailSymbol;
    if (wrap) wrap.dataset.addinfoWrap = detailSymbol;
    card.hidden = true;
    panel.innerHTML = "";
    var wanted = detailSymbol;
    Promise.all([load(), loadResults(), loadNews()]).then(function (both) {
      if (wanted !== detailSymbol) return; // stock badal gaya, purana jawab chhodo
      var body = panelBodyHtml(wanted, both[0], both[1], both[2]);
      if (!body) { card.hidden = true; panel.innerHTML = ""; return; }
      panel.innerHTML = body;
      panel.hidden = false;
      if (toggle) {
        toggle.setAttribute("aria-expanded", "true");
        var arrow = toggle.querySelector(".addinfo-arrow");
        if (arrow) arrow.textContent = "▴";
      }
      card.hidden = false;
    });
  }

  // Card ke toggle par tap: khule/band ho, chart wala tap kabhi trigger nahi.
  document.addEventListener("click", function (e) {
    var btn = e.target.closest ? e.target.closest("[data-addinfo-toggle]") : null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    var wrap = btn.closest("[data-addinfo-wrap]");
    var panel = wrap ? wrap.querySelector("[data-addinfo-panel]") : null;
    if (!panel) return;
    var open = panel.hidden;
    panel.hidden = !open;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    var arrow = btn.querySelector(".addinfo-arrow");
    if (arrow) arrow.textContent = open ? "▴" : "▾";
  }, true);

  // Result badge: data aate hi rows par, list dobara bane toh fir se.
  loadResults().then(function () {
    decorateRows();
    if (global.MutationObserver && document.body) {
      new MutationObserver(queueDecorate)
        .observe(document.body, { childList: true, subtree: true });
    }
  });

  global.BullopediaAddInfo = {
    setDetailSymbol: setDetailSymbol,
    _panelBodyHtml: panelBodyHtml,
    _cleanSymbol: cleanSymbol,
    _resultInfo: resultInfo,
    _resultBlockHtml: resultBlockHtml,
    _decorateRows: decorateRows
  };
})(window);
