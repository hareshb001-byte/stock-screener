/**
 * Bullopedia Institutional Momentum Intelligence Controller
 * Clean columns + tab sorting + Clickable Minervini Buy Cards + Hide/Show Toggle.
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
    { key: 'candleRangePct', label: 'Candle Range %' },
    { key: 'atrContraction', label: 'ATR Contraction' },
    { key: 'volContraction', label: 'Vol Contraction' },
    { key: 'tightnessScore', label: 'Tightness Score' },
    { key: 'distResistancePct', label: 'Dist to Res %' },
    { key: 'convictionScore', label: 'Conviction' },
    { key: 'entryStatus', label: 'Entry Status' },
  ];

  const DEFAULT_SORT = {
    'sector-leaders': { key: 'sectorRank', asc: true },
    'smooth-movers': { key: 'smoothnessScore', asc: false },
    'rs-leaders': { key: 'rsScore', asc: false },
    'tight-consolidation': { key: 'tightnessScore', asc: false },
    'pre-breakout': { key: 'convictionScore', asc: false },
    'breakout-confirmed': { key: 'convictionScore', asc: false },
    'institutional': { key: 'convictionScore', asc: false },
    'watchlist': { key: 'convictionScore', asc: false },
  };

  const state = {
    activeTab: 'regime',
    sortKey: 'convictionScore',
    sortAsc: false,
    stocks: [],
    sectors: [],
    regime: null,
    buyCandidates: [],
  };

  function escapeText(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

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

  function fmtCell(val, fallback = '—') {
    if (val === null || val === undefined || val === '') {
      return `<span class="muted-note">${escapeText(fallback)}</span>`;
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
      { w: 10, v: r.instScore },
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
          candleRangePct: fmtNum(item.candleRangePct, '%'),
          candleRangeNum: typeof item.candleRangePct === 'number' ? item.candleRangePct : null,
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

  function renderMinerviniBuyCards() {
    const gridEl = document.getElementById('mmBuyCardsGrid');
    const badgeEl = document.getElementById('mmBuyCountBadge');
    if (!gridEl) return;

    const list = Array.isArray(state.buyCandidates) && state.buyCandidates.length
      ? state.buyCandidates.slice(0, 6)
      : [...state.stocks]
          .sort((a, b) => (b.convictionScore ?? -1) - (a.convictionScore ?? -1))
          .slice(0, 6)
          .map((s) => ({
            symbol: s.symbol,
            sector: s.sector,
            sectorRank: s.sectorRank,
            sectorQuadrant: 'NSE SCAN',
            rsBenchmark: s.rsBenchmark,
            rsScore: s.rsScore,
            tightnessScore: s.tightnessScore,
            riskPct: null,
            buyZoneText: 'Near Pivot (0% to +4%)',
            stopText: 'Tight Contraction Low',
            buyAction: s.entryStatus || 'STALK PIVOT',
            whyReason: `${s.sectorRank ? `Sec #${s.sectorRank}` : 'Top Conviction'} · ${s.rsBenchmark} RS ${s.rsScore ?? '—'}`,
          }));

    if (badgeEl) {
      badgeEl.textContent = `${list.length} / 6 Elite Buy Slots`;
    }

    if (!list.length) {
      gridEl.innerHTML = `<p class="muted-note">Run "Scan All NSE" to select the limited Minervini buy setups (top sector rank + strong cap-matched RS + tight risk).</p>`;
      return;
    }

    gridEl.innerHTML = list
      .map((item) => {
        const riskText = typeof item.riskPct === 'number' ? `${item.riskPct.toFixed(1)}%` : 'Tight Stop';
        const buyZoneText = escapeText(item.buyZoneText || 'Pivot to +4%');
        const stopText = escapeText(item.stopText || 'Contraction Low');
        const verdict = escapeText(item.buyAction || 'STALK PIVOT');
        const secRankText = item.sectorRank != null ? `Sec #${escapeText(item.sectorRank)}` : 'Sec —';
        const rsLine = item.rsScore != null
          ? `${escapeText(item.rsScore)} (${escapeText(item.rsBenchmark || 'Cap')})`
          : escapeText(item.rsBenchmark || '—');

        return `
          <div class="bullopedia-stat-card" data-buy-sym="${escapeText(item.symbol)}" style="cursor:pointer;" title="Click to open ${escapeText(item.symbol)} chart &amp; full data">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <strong style="font-size:15px;">${escapeText(item.symbol)}</strong>
              <span class="tag-pill">${verdict}</span>
            </div>
            <div class="muted-note" style="margin-top:4px;">${escapeText(item.sector || 'NSE')} · <strong>${secRankText}</strong> (${escapeText(item.sectorQuadrant || '—')})</div>
            <div style="margin-top:8px;font-size:12px;line-height:1.55;">
              <div><strong>Cap RS:</strong> ${rsLine}</div>
              <div><strong>Buy Zone:</strong> ${buyZoneText}</div>
              <div><strong>Hard Stop:</strong> ${stopText} (Risk: <strong>${escapeText(riskText)}</strong>)</div>
              <div><strong>Selection Edge:</strong> ${escapeText(item.whyReason || 'Top sector & tight consolidation')}</div>
            </div>
            <div style="margin-top:6px;font-size:11px;color:#34d399;font-weight:600;">Tap to open chart &amp; full data ↓</div>
          </div>
        `;
      })
      .join('');

    gridEl.querySelectorAll('[data-buy-sym]').forEach((card) => {
      card.addEventListener('click', () => {
        const sym = card.getAttribute('data-buy-sym');
        if (!sym) return;
        const fullSym = sym.endsWith('.NS') ? sym : `${sym}.NS`;
        window.dispatchEvent(new CustomEvent('bullopedia:selectStock', { detail: { symbol: fullSym } }));
        const targetEl = document.getElementById('heroStrip') || document.getElementById('chartStageWrap');
        if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  function initMinerviniBuyToggle() {
    const btn = document.getElementById('toggleMinerviniBuyBtn');
    const gridEl = document.getElementById('mmBuyCardsGrid');
    if (!btn || !gridEl) return;

    btn.onclick = () => {
      const collapsed = gridEl.classList.toggle('is-collapsed');
      btn.textContent = collapsed ? 'Show' : 'Hide';
    };
  }

  function renderTable(rows, limit = null) {
    const key = state.sortKey === 'candleRangePct' ? 'candleRangeNum' : state.sortKey;
    const sorted = [...rows].sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'number' && typeof bv === 'number') {
        if (av !== bv) return state.sortAsc ? av - bv : bv - av;
        return (b.convictionScore ?? -1) - (a.convictionScore ?? -1);
      }
      return state.sortAsc
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });

    const sliced = typeof limit === 'number' ? sorted.slice(0, limit) : sorted;
    if (!sliced.length) {
      return `<p class="muted-note">No matching stocks in current feed. Run NSE Radar to populate rows.</p>`;
    }

    const thead = `<tr>${COLUMNS.map((c) => {
      const arrow = state.sortKey === c.key ? (state.sortAsc ? ' ▲' : ' ▼') : '';
      return `<th data-sort="${c.key}">${escapeText(c.label)}${arrow}</th>`;
    }).join('')}</tr>`;

    const tbody = sliced
      .map(
        (r) => `<tr>
          <td><strong>${escapeText(r.symbol)}</strong></td>
          <td>${fmtCell(escapeText(r.capCategory))}</td>
          <td>${fmtCell(escapeText(r.sector))}</td>
          <td>${fmtCell(r.sectorRank != null ? `#${escapeText(r.sectorRank)}` : null)}</td>
          <td>${escapeText(r.rsBenchmark)}</td>
          <td>${fmtCell(r.rsScore != null ? escapeText(r.rsScore) : null)}</td>
          <td>${fmtCell(r.priorTrendScore != null ? escapeText(r.priorTrendScore) : null)}</td>
          <td>${fmtCell(r.smoothnessScore != null ? escapeText(r.smoothnessScore) : null)}</td>
          <td>${fmtCell(r.candleRangePct != null ? escapeText(r.candleRangePct) : null)}</td>
          <td>${fmtCell(r.atrContraction != null ? `${escapeText(r.atrContraction)}x` : null)}</td>
          <td>${fmtCell(r.volContraction != null ? `${escapeText(r.volContraction)}x` : null)}</td>
          <td>${fmtCell(r.tightnessScore != null ? `${escapeText(r.tightnessScore)}/100` : null)}</td>
          <td>${fmtCell(r.distResistancePct != null ? `${escapeText(r.distResistancePct)}%` : null)}</td>
          <td>${fmtCell(r.convictionScore != null ? `<strong>${escapeText(r.convictionScore)}/100</strong>` : null)}</td>
          <td>${escapeText(r.entryStatus)}</td>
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
              <span class="bullopedia-stat-val">${fmtCell(escapeText(reg.smallcapRegime))}</span>
            </div>
            <div class="bullopedia-stat-card">
              <span class="bullopedia-stat-label">Midcap 100 Trend</span>
              <span class="bullopedia-stat-val">${fmtCell(escapeText(reg.midcapTrend))}</span>
            </div>
            <div class="bullopedia-stat-card">
              <span class="bullopedia-stat-label">Universe Above 10 EMA</span>
              <span class="bullopedia-stat-val">${fmtCell(reg.above10EmaPct != null ? `${escapeText(reg.above10EmaPct)}%` : null)}</span>
            </div>
          </div>`;
        break;
      case 'sectors':
        titleEl.textContent = '2. Sector Rotation Radar (Leading / Improving / Weakening / Lagging)';
        const sortedSectors = [...state.sectors].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
        contentEl.innerHTML = sortedSectors.length
          ? `<div class="bullopedia-table-wrap"><table class="bullopedia-table"><thead><tr><th>Rank</th><th>Sector</th><th>Quadrant</th><th>Strength Score</th><th>1M RS</th><th>3M RS</th><th>6M RS</th><th>% > 20 EMA</th><th>% > 50 DMA</th></tr></thead><tbody>${sortedSectors
              .map(
                (s) => `<tr><td><strong>#${escapeText(s.rank ?? '—')}</strong></td><td><strong>${escapeText(s.name)}</strong></td><td>${fmtCell(escapeText(s.quadrant))}</td><td>${fmtCell(escapeText(s.score))}</td><td>${fmtCell(escapeText(s.rs1m))}</td><td>${fmtCell(escapeText(s.rs3m))}</td><td>${fmtCell(escapeText(s.rs6m))}</td><td>${fmtCell(escapeText(s.above20Ema))}</td><td>${fmtCell(escapeText(s.above50Dma))}</td></tr>`
              )
              .join('')}</tbody></table></div>`
          : `<p class="muted-note">Run NSE Radar to rank sectors.</p>`;
        break;
      case 'sector-leaders':
        titleEl.textContent = '3. Top Sector Leaders (Rank #1 First)';
        contentEl.innerHTML = renderTable(state.stocks.filter((s) => !/LAGGING|WEAKENING/i.test(s.entryStatus)));
        break;
      case 'smooth-movers':
        titleEl.textContent = '4. Smooth Fast Movers (Highest Smoothness First)';
        contentEl.innerHTML = renderTable(
          state.stocks.filter((s) => s.smoothnessScore == null || s.smoothnessScore >= 70)
        );
        break;
      case 'institutional':
        titleEl.textContent = '5. Institutional Footprint (Price & Volume Contraction Signals)';
        contentEl.innerHTML = renderTable(state.stocks);
        break;
      case 'rs-leaders':
        titleEl.textContent = '6. Dynamic Relative Strength Leaders (Highest RS First)';
        contentEl.innerHTML = renderTable(state.stocks);
        break;
      case 'tight-consolidation':
        titleEl.textContent = '7. Tight Consolidation Scanner (Tightest First)';
        contentEl.innerHTML = renderTable(
          state.stocks.filter((s) => s.tightnessScore == null || s.tightnessScore >= 70)
        );
        break;
      case 'pre-breakout':
        titleEl.textContent = '8. Pre-Breakout Radar (Top 10–20 Tight Candidates)';
        contentEl.innerHTML = renderTable(
          state.stocks.filter((s) => ['PRE-BREAKOUT', 'TIGHTENING', 'WATCHLIST'].includes(s.entryStatus)),
          20
        );
        break;
      case 'breakout-confirmed':
        titleEl.textContent = '9. Breakout Confirmation';
        contentEl.innerHTML = renderTable(
          state.stocks.filter((s) => s.entryStatus === 'BREAKOUT CONFIRMED')
        );
        break;
      case 'watchlist':
      default:
        titleEl.textContent = '10. Final High-Conviction Watchlist';
        contentEl.innerHTML = renderTable(state.stocks);
        break;
    }

    contentEl.querySelectorAll('th[data-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.getAttribute('data-sort');
        if (state.sortKey === key) state.sortAsc = !state.sortAsc;
        else {
          state.sortKey = key;
          state.sortAsc = key === 'sectorRank';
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
      const def = DEFAULT_SORT[state.activeTab];
      if (def) {
        state.sortKey = def.key;
        state.sortAsc = def.asc;
      }
      tabsWrap.querySelectorAll('.bullopedia-tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      renderActiveTab();
    });
  }

  window.BullopediaIntelligence = {
    setData({ stocks, sectors, regime, buyCandidates } = {}) {
      if (Array.isArray(stocks)) state.stocks = normalizeUniverse(stocks);
      if (Array.isArray(sectors)) state.sectors = sectors;
      if (regime && typeof regime === 'object') state.regime = regime;
      if (Array.isArray(buyCandidates)) state.buyCandidates = buyCandidates;
      renderActiveTab();
      renderMinerviniBuyCards();
    },
  };

  document.addEventListener('DOMContentLoaded', () => {
    initTabs();
    initMinerviniBuyToggle();
    renderActiveTab();
    renderMinerviniBuyCards();
  });
})(); 