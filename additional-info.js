// Bullopedia v168: Additional Important Information (FII/DII + Main Catalyst)
// Jagah: stock open hone par chart ke seedha neeche wala card.
// Rule (Haresh, 2026-12-28): data hai toh dikhao, nahi hai toh woh hissa
// ya poora card hi mat dikhao. "Data unavailable" / "N/A" kabhi nahi.
// Data: data/additional-info.json — yahan koi number invent nahi hota.
(function (global) {
  "use strict";
  var DATA_URL = "./data/additional-info.json";
  var cache = null;
  var loading = null;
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
  function panelBodyHtml(symbol, data) {
    var sym = cleanSymbol(symbol);
    var entry = data && data.stocks ? data.stocks[sym] : null;
    if (!entry) return "";
    var blocks = [];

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
    if (c && c.title) {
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
    load().then(function (data) {
      if (wanted !== detailSymbol) return; // stock badal gaya, purana jawab chhodo
      var body = panelBodyHtml(wanted, data);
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

  global.BullopediaAddInfo = {
    setDetailSymbol: setDetailSymbol,
    _panelBodyHtml: panelBodyHtml,
    _cleanSymbol: cleanSymbol
  };
})(window);
