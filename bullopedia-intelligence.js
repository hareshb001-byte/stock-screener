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
      badgeEl.textContent = `${list.length} picks`;
    }

    if (!list.length) {
      gridEl.innerHTML = `<p class="muted-note">Scan chal raha hai — top Bullopedia setups yahan khud aa jayenge.</p>`;
      return;
    }

    gridEl.innerHTML = list
      .map((item, idx) => {
        const riskText = typeof item.riskPct === 'number' ? `${item.riskPct.toFixed(1)}%` : 'Tight';
        const verdict = escapeText(item.buyAction || 'STALK PIVOT');
        const rsText = item.rsScore != null ? `RS ${escapeText(item.rsScore)}` : 'RS —';
        return `
          <div class="elite-row" data-buy-sym="${escapeText(item.symbol)}" title="Open ${escapeText(item.symbol)} chart">
            <span class="elite-rank">${idx + 1}</span>
            <span class="elite-main">
              <span class="elite-sym">${escapeText(item.symbol)}</span>
              <span class="elite-sub">${escapeText(item.sector || 'NSE')} · Buy ${escapeText(item.buyZoneText || 'Pivot to +4%')} · Stop ${escapeText(item.stopText || 'Contraction Low')} (${escapeText(riskText)})</span>
            </span>
            <span class="elite-rs">${rsText}</span>
            <span class="elite-verdict">${verdict}</span>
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
        titleEl.textContent = 'Market Regime';
        const regimeCard = (label, raw) => {
          const text = String(raw || '—');
          const pct = text.match(/([\d.]+)%/);
          const tone = /FAVOURABLE|ABOVE RISING/i.test(text) ? 'good'
            : /CAUTIOUS|WEAK|BELOW/i.test(text) ? 'bad' : 'mid';
          const word = /FAVOURABLE/i.test(text) ? 'Favourable'
            : /CAUTIOUS/i.test(text) ? 'Cautious'
            : /MIXED/i.test(text) ? 'Mixed' : text;
          return `<div class="bullopedia-stat-card">
              <span class="bullopedia-stat-label">${label}</span>
              <span class="bullopedia-stat-val tone-${tone}"><i class="regime-dot"></i>${escapeText(word)}</span>
              ${pct ? `<span class="bullopedia-stat-sub">${pct[1]}% stocks above 10 EMA</span>` : ''}
            </div>`;
        };
        contentEl.innerHTML = `
          <div class="bullopedia-grid-3">
            ${regimeCard('Smallcap 100 Breadth', reg.smallcapRegime)}
            ${regimeCard('Midcap Breadth', reg.midcapTrend)}
            <div class="bullopedia-stat-card">
              <span class="bullopedia-stat-label">Universe Above 10 EMA</span>
              <span class="bullopedia-stat-val">${fmtCell(reg.above10EmaPct != null ? `${escapeText(reg.above10EmaPct)}%` : null)}</span>
              <span class="bullopedia-stat-sub">of all NSE stocks scanned</span>
            </div>
          </div>`;
        break;
      case 'sectors':
        titleEl.textContent = 'Sector Rotation';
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
        titleEl.textContent = 'Sector Leaders';
        contentEl.innerHTML = renderTable(state.stocks.filter((s) => !/LAGGING|WEAKENING/i.test(s.entryStatus)));
        break;
      case 'smooth-movers':
        titleEl.textContent = 'Smooth Movers';
        contentEl.innerHTML = renderTable(
          state.stocks.filter((s) => s.smoothnessScore == null || s.smoothnessScore >= 70)
        );
        break;
      case 'institutional':
        titleEl.textContent = 'Institutional Footprint';
        contentEl.innerHTML = renderTable(state.stocks);
        break;
      case 'rs-leaders':
        titleEl.textContent = 'RS Leaders';
        contentEl.innerHTML = renderTable(state.stocks);
        break;
      case 'tight-consolidation':
        titleEl.textContent = 'Tight Consolidation';
        contentEl.innerHTML = renderTable(
          state.stocks.filter((s) => s.tightnessScore == null || s.tightnessScore >= 70)
        );
        break;
      case 'pre-breakout':
        titleEl.textContent = 'Pre-Breakout Radar';
        contentEl.innerHTML = renderTable(
          state.stocks.filter((s) => ['PRE-BREAKOUT', 'TIGHTENING', 'WATCHLIST'].includes(s.entryStatus)),
          20
        );
        break;
      case 'breakout-confirmed':
        titleEl.textContent = 'Breakout Confirmation';
        contentEl.innerHTML = renderTable(
          state.stocks.filter((s) => s.entryStatus === 'BREAKOUT CONFIRMED')
        );
        break;
      case 'watchlist':
      default:
        titleEl.textContent = 'High-Conviction Watchlist';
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