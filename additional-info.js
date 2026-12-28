// Bullopedia v167: Additional Important Information (FII/DII + Main Catalyst)
// Data: data/additional-info.json (scripts/fetch-additional-info.py se banta hai).
// Jo data file me nahi hai woh honestly Data unavailable / N/A dikhta hai —
// yahan koi number invent nahi hota.
(function (global) {
  "use strict";
  var DATA_URL = "./data/additional-info.json";
  var cache = null;      // parsed json
  var loading = null;    // in-flight promise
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

  function pct(v) {
    return v == null || isNaN(Number(v)) ? "--" : Number(v).toFixed(2) + "%";
  }
  function changeHtml(latest, prev) {
    if (latest == null || prev == null || isNaN(Number(latest)) || isNaN(Number(prev))) {
      return '<span class="addinfo-change addinfo-flat">change --</span>';
    }
    var d = Math.round((Number(latest) - Number(prev)) * 100) / 100;
    if (d > 0) return '<span class="addinfo-change addinfo-up">▲ +' + d.toFixed(2) + ' pts</span>';
    if (d < 0) return '<span class="addinfo-change addinfo-down">▼ ' + d.toFixed(2) + ' pts</span>';
    return '<span class="addinfo-change addinfo-flat">■ 0.00 pts</span>';
  }
  function holdingRow(label, h) {
    if (!h || h.latest == null) {
      return '<div class="addinfo-line"><span class="addinfo-label">' + label + '</span>' +
        '<span class="addinfo-na">Data unavailable</span></div>';
    }
    return '<div class="addinfo-line"><span class="addinfo-label">' + label + '</span>' +
      '<span class="addinfo-val">' + pct(h.latest) +
      ' <span class="addinfo-prev">(' + esc(h.latestQ || "latest") + ')</span></span>' +
      '<span class="addinfo-prev">pehle ' + pct(h.prev) + ' (' + esc(h.prevQ || "prev") + ')</span>' +
      changeHtml(h.latest, h.prev) + '</div>';
  }

  function panelBodyHtml(symbol, data) {
    var sym = cleanSymbol(symbol);
    var entry = data && data.stocks ? data.stocks[sym] : null;
    var updated = data && data.updated ? data.updated : null;
    var html = "";
    // 1) FII / DII Position
    html += '<div class="addinfo-block"><div class="addinfo-head">FII / DII Position' +
      '<span class="addinfo-src">quarterly shareholding</span></div>';
    if (entry && (entry.fii || entry.dii)) {
      html += holdingRow("FII", entry.fii) + holdingRow("DII", entry.dii);
      html += '<div class="addinfo-note">Source: ' + esc(entry.holdingSource || "exchange shareholding filing") +
        (entry.holdingAsOf ? " · " + esc(entry.holdingAsOf) : "") + '</div>';
    } else {
      html += '<div class="addinfo-na">Data unavailable — is stock ka FII/DII abhi coverage me nahi hai.</div>';
    }
    html += "</div>";
    // 2) Main Catalyst
    html += '<div class="addinfo-block"><div class="addinfo-head">Main Catalyst' +
      '<span class="addinfo-src">last 90 din</span></div>';
    var c = entry && entry.catalyst ? entry.catalyst : null;
    if (c && c.title) {
      var tagCls = /negative/i.test(c.tag || "") ? "addinfo-tag-neg" : /neutral/i.test(c.tag || "") ? "addinfo-tag-neu" : "addinfo-tag-pos";
      html += '<div class="addinfo-catalyst"><span class="addinfo-tag ' + tagCls + '">' +
        esc(c.tag || "Positive") + "</span>" +
        (c.type ? '<span class="addinfo-type">' + esc(c.type) + "</span>" : "") +
        '<div class="addinfo-title">' + esc(c.title) + "</div>" +
        '<div class="addinfo-note">' + esc(c.date || "") +
        (c.source ? " · " + esc(c.source) : "") +
        (c.url ? ' · <a href="' + esc(c.url) + '" target="_blank" rel="noopener">source kholo →</a>' : "") +
        "</div></div>";
    } else if (entry && entry.catalystChecked) {
      html += '<div class="addinfo-na">N/A — last 90 din me koi bada catalyst (order / results / deal / expansion) nahi mila. Check: ' +
        esc(entry.catalystChecked) + "</div>";
    } else {
      html += '<div class="addinfo-na">N/A — catalyst abhi check nahi hua hai is stock ke liye.</div>';
    }
    html += "</div>";
    if (updated) html += '<div class="addinfo-note addinfo-updated">Additional info updated: ' + esc(updated) + "</div>";
    return html;
  }

  // Har stock row/card ke neeche lagne wala expandable section.
  function sectionHtml(symbol) {
    var sym = cleanSymbol(symbol);
    return '<div class="addinfo-wrap" data-addinfo-wrap="' + esc(sym) + '">' +
      '<button type="button" class="addinfo-toggle" data-addinfo-toggle="' + esc(sym) +
      '" aria-expanded="false">Additional Important Information <span class="addinfo-arrow">▾</span></button>' +
      '<div class="addinfo-panel" data-addinfo-panel="' + esc(sym) + '" hidden>' +
      '<div class="addinfo-na">Load ho raha hai…</div></div></div>';
  }

  function fillPanel(panel, symbol) {
    load().then(function (data) {
      panel.innerHTML = panelBodyHtml(symbol, data);
      panel.dataset.filled = "1";
    });
  }

  // Ek hi document-level delegation: Stage 2, Elite Picks, Radar lists sab cover.
  // Toggle tap chart-open wale row tap ko kabhi trigger nahi karta.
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
    if (open && !panel.dataset.filled) fillPanel(panel, btn.dataset.addinfoToggle);
  }, true);

  // Stock detail card (Verdict ke neeche wala section)
  function setDetailSymbol(symbol) {
    detailSymbol = cleanSymbol(symbol);
    var panel = document.getElementById("addInfoDetailPanel");
    if (!panel) return;
    panel.dataset.filled = "";
    panel.innerHTML = '<div class="addinfo-na">Load ho raha hai…</div>';
    if (!panel.hidden) fillPanel(panel, detailSymbol);
    var toggle = document.getElementById("addInfoDetailToggle");
    if (toggle) toggle.dataset.addinfoToggle = detailSymbol;
    var wrap = document.getElementById("addInfoDetailWrap");
    if (wrap) wrap.dataset.addinfoWrap = detailSymbol;
  }

  global.BullopediaAddInfo = {
    sectionHtml: sectionHtml,
    setDetailSymbol: setDetailSymbol,
    _panelBodyHtml: panelBodyHtml,
    _cleanSymbol: cleanSymbol
  };
})(window);
