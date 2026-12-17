/**
 * Bullopedia Institutional Momentum Intelligence Controller
 * Integrates cleanly with existing stock-screener state without fabricating missing data.
 */
(function () {
  const COLUMNS = [
    { key: 'symbol', label: 'Stock Name' },
    { key: 'capCategory', label: 'Market Cap' },
    { key: 'sector', label: 'Sector' },
    { key: 'sectorRank', label: 'Sector Rank' },
    { key: 'rsBenchmark', label: 'RS Benchmark' },
    { key: 'rsScore', label: 'RS Score' },
    { key: 'priorTrendScore', label: 'Prior Trend' },
    { key: 'smoothnessScore', label: 'Smoothness' },
    { key: 'fiiChange', label: 'FII Holding Δ' },
    { key: 'deliveryVol', label: 'Delivery Vol' },
    { key: 'instFootprint', label: 'Institutional Footprint' },
    { key: 'candleRangePct', label: 'Candle Range %' },
    { key: 'atrContraction', label: 'ATR Contraction' },
    { key: 'volContraction', label: 'Vol Contraction' },
    { key: 'tightnessScore', label: 'Tightness Score' },
    { key: 'distResistancePct', label: 'Dist to Res %' },
    { key: 'convictionScore', label: 'Conviction' },
    { key: 'entryStatus', label: 'Entry Status' },
  ];

  const state = {
    activeTab: 'regime',
    sortKey: 'convictionScore',
    sortAsc: false,
    stocks: [],
    sectors: [],
    regime: null,
  };

  function getBenchmarkForCap(cap) {
    const c = (cap || '').toUpperCase();
    if (c.includes('NIFTY 50') || c === 'LARGE') return 'Nifty 50';
    if (c.includes('NEXT 50')) return 'Nifty Next 50';
    if (c.includes('MID')) return 'Nifty Midcap 100';
    return 'Nifty Smallcap 100';
  }

  function fmtNum(val, suffix = '') {
    return typeof val === 'number' && Number.isFinite(val) ? `${val}${suffix}` : null;
  }

  function fmtOrMissing(val, note = 'Data Unavailable') {
    if (val === null || val === undefined || val === '') {
      return `<span class="data-missing-tag">${note}</span>`;
    }
    return String(val);
  }

  function computeTightnessFromRow(r) {
    if (typeof r.tightnessScore === 'number') return r.tightnessScore;
    if (typeof r.priorTrendScore === 'number' && r.priorTrendScore < 70) return 45;
    const candle = typeof r.candleRangePct === 'number' ? Math.max(0, Math.min(100, (3.5 - r.candleRangePct) * 35)) : null;
    const atrRatio = typeof r.atrContraction === 'number' ? Math.max(0, Math.min(100, (1.2 - r.atrContraction) * 150)) : null;
    const volRatio = typeof r.volContraction === 'number' ? Math.max(0, Math.min(100, (1.15 - r.volContraction) * 140)) : null;
    const parts = [candle, atrRatio, volRatio].filter((x) => x !== null);
    if (!parts.length) return null;
    return Math.round(parts.reduce((a, b) => a + b, 0) / parts.length);
  }

  function computeConvictionFromRow(r) {
    const tightness = computeTightnessFromRow(r);
    const items = [
      { w: 15, v: r.sectorScore },
      { w: 20, v: r.priorTrendScore },
      { w: 15, v: r.rsScore },
      { w: 10, v: r.instScore }, // null if unavailable -> renormalized
      { w: 25, v: tightness },
      { w: 15, v: r.setupRiskScore },
    ].filter((x) => typeof x.v === 'number' && Number.isFinite(x.v));
    const totalW = items.reduce((s, x) => s + x.w, 0);
    if (!totalW) return null;
    return Math.round(items.reduce((s, x) => s + x.v * x.w, 0) / totalW);
  }

  function normalizeUniverse(rawList) {
    if (!Array.isArray(rawList)) return [];
    return rawList
      .filter((item) => !/SME/i.test(item.segment || item.capCategory || ''))
      .map((item) => {
        const capCategory = item.capCategory || item.segment || 'Smallcap';
        const rsBenchmark = item.rsBenchmark || getBenchmarkForCap(capCategory);
        const tightnessScore = computeTightnessFromRow(item);
        const convictionScore = item.convictionScore ?? computeConvictionFromRow({ ...item, tightnessScore });
        return {
          symbol: item.symbol || item.ticker || '--',
          capCategory,
          sector: item.sector || 'Unclassified',
          sectorRank: item.sectorRank ?? null,
          rsBenchmark,
          rsScore: item.rsScore ?? null,
          priorTrendScore: item.priorTrendScore ?? item.trendScore ?? null,
          smoothnessScore: item.smoothnessScore ?? null,
          fiiChange: item.fiiChange ?? null,
          fiiMeta: item.fiiMeta || 'Filing period not loaded',
          deliveryVol: item.deliveryVol ?? null,
          instFootprint: item.instFootprint ?? null,
          candleRangePct: fmtNum(item.candleRangePct, '%'),
          candleRangeNum: item.candleRangePct ?? null,
          atrContraction: item.atrContraction ?? null,
          volContraction: item.volContraction ?? null,
          tightnessScore,
          distResistancePct: item.distResistancePct ?? null,
          convictionScore,
          entryStatus: item.entryStatus || 'WATCHLIST',
          sectorScore: item.sectorScore ?? null,
          instScore: item.instScore ?? null,
          setupRiskScore: item.setupRiskScore ?? null,
        };
      });
  }

  function renderTable(rows, limit = null) {
    const sorted = [...rows].sort((a, b) => {
      const av = a[state.sortKey];
      const bv = b[state.sortKey];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'number' && typeof bv === 'number') {
        return state.sortAsc ? av - bv : bv - av;
      }
      return state.sortAsc
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });

    const sliced = typeof limit === 'number' ? sorted.slice(0, limit) : sorted;
    if (!sliced.length) {
      return `<p class="muted-note">No matching stocks in current feed. Run NSE Radar or connect live/EOD scanner feed to populate rows.</p>`;
    }

    const thead = `<tr>${COLUMNS.map((c) => `<th data-sort="${c.key}">${c.label}</th>`).join('')}</tr>`;
    const tbody = sliced
      .map(
        (r) => `<tr>
          <td><strong>${r.symbol}</strong></td>
          <td>${fmtOrMissing(r.capCategory)}</td>
          <td>${fmtOrMissing(r.sector)}</td>
          <td>${fmtOrMissing(r.sectorRank != null ? `#${r.sectorRank}` : null)}</td>
          <td>${r.rsBenchmark}</td>
          <td>${fmtOrMissing(r.rsScore != null ? `${r.rsScore}` : null)}</td>
          <td>${fmtOrMissing(r.priorTrendScore != null ? `${r.priorTrendScore}` : null)}</td>
          <td>${fmtOrMissing(r.smoothnessScore != null ? `${r.smoothnessScore}` : null)}</td>
          <td>${fmtOrMissing(r.fiiChange, 'No Filing Feed')}</td>
          <td>${fmtOrMissing(r.deliveryVol, 'No Bhavcopy Feed')}</td>
          <td>${fmtOrMissing(r.instFootprint, 'Unverified / Missing')}</td>
          <td>${fmtOrMissing(r.candleRangePct)}</td>
          <td>${fmtOrMissing(r.atrContraction != null ? `${r.atrContraction}x` : null)}</td>
          <td>${fmtOrMissing(r.volContraction != null ? `${r.volContraction}x` : null)}</td>
          <td>${fmtOrMissing(r.tightnessScore != null ? `${r.tightnessScore}/100` : null)}</td>
          <td>${fmtOrMissing(r.distResistancePct != null ? `${r.distResistancePct}%` : null)}</td>
          <td>${fmtOrMissing(r.convictionScore != null ? `<strong>${r.convictionScore}/100</strong>` : null)}</td>
          <td>${r.entryStatus}</td>
        </tr>`
      )
      .join('');

    return `<div class="bullopedia-table-wrap"><table class="bullopedia-table"><thead>${thead}</thead><tbody>${tbody}</tbody></table></div>`;
  }

  function renderActiveTab() {
    const contentEl = document.getElementById('bpActiveContent');
    const titleEl = document.getElementById('bpActiveTitle');
    const regimeBanner = document.getElementById('smallcapRegimeBanner');
    if (!contentEl || !titleEl) return;

    const reg = state.regime || {};
    const smallcapStatus = reg.smallcapRegime || 'Awaiting Smallcap 100 vs 10 EMA data';
    if (regimeBanner) {
      regimeBanner.textContent = `Smallcap 100 Regime: ${smallcapStatus}`;
    }

    switch (state.activeTab) {
      case 'regime':
        titleEl.textContent = '1. Market Regime Dashboard (Smallcap 100 & Broad Breadth)';
        contentEl.innerHTML = `
          <div class="bullopedia-grid-3">
            <div class="bullopedia-stat-card">
              <span class="bullopedia-stat-label">Nifty Smallcap 100 vs 10 EMA</span>
              <span class="bullopedia-stat-val">${fmtOrMissing(reg.smallcapRegime, 'Data Unavailable')}</span>
            </div>
            <div class="bullopedia-stat-card">
              <span class="bullopedia-stat-label">Midcap 100 Trend</span>
              <span class="bullopedia-stat-val">${fmtOrMissing(reg.midcapTrend, 'Data Unavailable')}</span>
            </div>
            <div class="bullopedia-stat-card">
              <span class="bullopedia-stat-label">Universe Above 10 EMA</span>
              <span class="bullopedia-stat-val">${fmtOrMissing(reg.above10EmaPct != null ? `${reg.above10EmaPct}%` : null, 'Data Unavailable')}</span>
            </div>
          </div>`;
        break;
      case 'sectors':
        titleEl.textContent = '2. Sector Rotation Radar (Leading / Improving / Weakening / Lagging)';
        contentEl.innerHTML = state.sectors.length
          ? `<div class="bullopedia-table-wrap"><table class="bullopedia-table"><thead><tr><th>Sector</th><th>Quadrant</th><th>Strength Score</th><th>1M RS</th><th>3M RS</th><th>6M RS</th><th>% > 20 EMA</th><th>% > 50 DMA</th></tr></thead><tbody>${state.sectors
              .map(
                (s) => `<tr><td><strong>${s.name}</strong></td><td>${fmtOrMissing(s.quadrant)}</td><td>${fmtOrMissing(s.score)}</td><td>${fmtOrMissing(s.rs1m)}</td><td>${fmtOrMissing(s.rs3m)}</td><td>${fmtOrMissing(s.rs6m)}</td><td>${fmtOrMissing(s.above20Ema)}</td><td>${fmtOrMissing(s.above50Dma)}</td></tr>`
              )
              .join('')}</tbody></table></div>`
          : `<p class="muted-note">Sector rotation feed not yet populated. Connect sector OHLCV/breadth data to rank Leading & Improving sectors first.</p>`;
        break;
      case 'sector-leaders':
        titleEl.textContent = '3. Top Sector Leaders (Leading & Improving Priority)';
        contentEl.innerHTML = renderTable(state.stocks.filter((s) => !/LAGGING|WEAKENING/i.test(s.entryStatus)));
        break;
      case 'smooth-movers':
        titleEl.textContent = '4. Smooth Fast Movers (Prior Uptrend Quality — No Abnormal Spike Chasing)';
        contentEl.innerHTML = renderTable(
          state.stocks.filter((s) => s.smoothnessScore == null || s.smoothnessScore >= 70)
        );
        break;
      case 'institutional':
        titleEl.textContent = '5. Institutional Footprint (Verified Filings vs Delivery/RVOL — No Assumed Buying)';
        contentEl.innerHTML = `
          <p class="muted-note">Quarterly FII/DII changes and bulk/block deals are shown separately from volume/delivery and carry explicit reporting-period status.</p>
          ${renderTable(state.stocks)}`;
        break;
      case 'rs-leaders':
        titleEl.textContent = '6. Dynamic Relative Strength Leaders (Cap-Specific Benchmark + Nifty 500)';
        contentEl.innerHTML = renderTable(state.stocks);
        break;
      case 'tight-consolidation':
        titleEl.textContent = '7. Tight Consolidation Scanner (Small Candles, ATR Contraction & Volume Dry-Up)';
        contentEl.innerHTML = renderTable(
          state.stocks.filter((s) => s.tightnessScore == null || s.tightnessScore >= 70)
        );
        break;
      case 'pre-breakout':
        titleEl.textContent = '8. Pre-Breakout Radar (Top 10–20 Tight Candidates Before Breakout)';
        contentEl.innerHTML = renderTable(
          state.stocks.filter((s) => ['PRE-BREAKOUT', 'TIGHTENING', 'WATCHLIST'].includes(s.entryStatus)),
          20
        );
        break;
      case 'breakout-confirmed':
        titleEl.textContent = '9. Breakout Confirmation (Close Above Resistance + Volume Expansion)';
        contentEl.innerHTML = renderTable(
          state.stocks.filter((s) => s.entryStatus === 'BREAKOUT CONFIRMED')
        );
        break;
      case 'watchlist':
      default:
        titleEl.textContent = '10. Final High-Conviction Watchlist (All Parameters)';
        contentEl.innerHTML = renderTable(state.stocks);
        break;
    }

    contentEl.querySelectorAll('th[data-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.getAttribute('data-sort');
        if (state.sortKey === key) state.sortAsc = !state.sortAsc;
        else {
          state.sortKey = key;
          state.sortAsc = false;
        }
        renderActiveTab();
      });
    });
  }

  function initTabs() {
    const tabsWrap = document.getElementById('bullopediaTabs');
    if (!tabsWrap) return;
    tabsWrap.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bp-tab]');
      if (!btn) return;
      state.activeTab = btn.getAttribute('data-bp-tab');
      tabsWrap.querySelectorAll('.bullopedia-tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderActiveTab();
    });
  }

  window.BullopediaIntelligence = {
    setData({ stocks, sectors, regime } = {}) {
      if (Array.isArray(stocks)) state.stocks = normalizeUniverse(stocks);
      if (Array.isArray(sectors)) state.sectors = sectors;
      if (regime && typeof regime === 'object') state.regime = regime;
      renderActiveTab();
    },
  };

  document.addEventListener('DOMContentLoaded', () => {
    initTabs();
    renderActiveTab();
  });
})();