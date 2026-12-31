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
    { key: 'rsScore', label: 'RS Rank (vs Nifty)' },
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
          stageCode: item.stageCode ?? null,
          tt: item.tt ?? null,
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
          // v174 Minervini Elite SEPA gate: sirf Stage 2 + TT 7+ + RS 70+
          .filter((s) => s.stageCode === 2 && (s.tt ?? 0) >= 7 && (s.rsScore ?? 0) >= 70)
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
            whyReason: `${s.sectorRank ? `Sec #${s.sectorRank}` : 'Top Conviction'} · RS Rank ${s.rsScore ?? '—'}`,
          }));

    if (badgeEl) {
      badgeEl.textContent = `${list.length} elite`;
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
        // v178 Minervini Elite: bada saaf card, ek stock ek line,
        // rank 1 sabse numaya, setup + ek line wajah saath.
        return `
          <div class="bp-stock-wrap">
          <div class="me-row${idx === 0 ? ' me-top' : ''}" data-buy-sym="${escapeText(item.symbol)}" title="Open ${escapeText(item.symbol)} chart">
            <span class="me-rank">${idx + 1}</span>
            <span class="me-main">
              <span class="me-head"><span class="me-sym">${escapeText(item.symbol)}</span><span class="me-setup">${escapeText(item.setupName || 'Stage 2 Setup')}</span></span>
              <span class="me-why">${escapeText(item.whyReason || item.sector || 'NSE')}</span>
              <span class="me-plan">Buy ${escapeText(item.buyZoneText || 'Pivot to +4%')} · Stop ${escapeText(item.stopText || 'Contraction Low')} (${escapeText(riskText)})</span>
            </span>
            <span class="me-right">
              <span class="me-rs">${rsText}</span>
              <span class="me-verdict">${verdict}</span>
            </span>
          </div>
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

    const statusPill = (status) => {
      const tone = /BREAKOUT CONFIRMED|PRE-BREAKOUT/i.test(status || '') ? 'good'
        : /TIGHTENING/i.test(status || '') ? 'mid' : 'plain';
      return `<span class="bp-status bp-status-${tone}">${escapeText(status || 'WATCHLIST')}</span>`;
    };
    return `<div class="bp-stock-list">${sliced.map((r, i) => `
      <div class="bp-stock-wrap">
      <button type="button" class="bp-stock-row" data-open-sym="${escapeText(r.symbol)}">
        <span class="elite-rank">${i + 1}</span>
        <span class="elite-main">
          <span class="elite-sym">${escapeText(r.symbol)}</span>
          <span class="elite-sub">${escapeText(r.sector || '')} · RS ${r.rsScore ?? '--'} · Smooth ${r.smoothnessScore ?? '--'} · Tight ${r.tightnessScore ?? '--'}</span>
        </span>
        <span class="bp-row-right">
          <span class="bp-conviction">${r.convictionScore ?? '--'}</span>
          ${statusPill(r.entryStatus)}
        </span>
      </button>
      </div>`).join('')}</div>`;
  }

  function bindStockRows(contentEl) {
    contentEl.querySelectorAll('[data-open-sym]').forEach((row) => {
      row.addEventListener('click', () => {
        const sym = row.getAttribute('data-open-sym');
        if (!sym) return;
        const fullSym = sym.endsWith('.NS') ? sym : `${sym}.NS`;
        window.dispatchEvent(new CustomEvent('bullopedia:selectStock', { detail: { symbol: fullSym } }));
        const targetEl = document.getElementById('heroStrip');
        if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  function renderActiveTab() {
    const contentEl = document.getElementById('bpActiveContent');
    const titleEl = document.getElementById('bpActiveTitle');
    const regimeBanner = document.getElementById('smallcapRegimeBanner');
    if (!contentEl || !titleEl) return;

    const reg = state.regime || {};
    const subtitleEl = document.getElementById('bpActiveSubtitle');
    const subtitles = {
      regime: 'Smallcap / Midcap breadth · kitne stocks 10 EMA ke upar hain.' + (reg.sourceText ? ' · ' + reg.sourceText : ''),
      sectors: 'Sector rotation map · dot ya row tap karo, stocks khulenge.',
      'sector-leaders': 'Strong sector ke leader stocks · tap = chart.',
    };
    if (subtitleEl && subtitles[state.activeTab]) subtitleEl.textContent = subtitles[state.activeTab];
    const smallcapStatus = reg.smallcapRegime || 'Awaiting Smallcap 100 vs 10 EMA data';
    if (regimeBanner) {
      regimeBanner.textContent = `Smallcap 100 Regime: ${smallcapStatus}` + (reg.sourceText ? ` · ${reg.sourceText}` : '');
    }

    switch (state.activeTab) {
      case 'regime': {
        titleEl.textContent = 'Market';
        // Animated dashboard (v101): bars/count-up/ring only — data aur
        // Gate logic bilkul same, sirf dikhawa animated hai.
        const breadthTone = (num, text) => {
          if (num != null && Number.isFinite(num)) return num > 50 ? 'good' : num >= 35 ? 'mid' : 'bad';
          return /FAVOURABLE|ABOVE RISING/i.test(text) ? 'good'
            : /CAUTIOUS|WEAK|BELOW/i.test(text) ? 'bad' : 'mid';
        };
        const regimeCard = (label, raw, delay) => {
          const text = String(raw || '—');
          const pct = text.match(/([\d.]+)%/);
          const num = pct ? Math.max(0, Math.min(100, parseFloat(pct[1]))) : null;
          const tone = breadthTone(num, text);
          const word = /FAVOURABLE/i.test(text) ? 'Favourable'
            : /CAUTIOUS/i.test(text) ? 'Cautious'
            : /MIXED/i.test(text) ? 'Mixed' : text;
          return `<div class="bullopedia-stat-card bp-dash-card" style="animation-delay:${delay}ms">
              <span class="bullopedia-stat-label">${label}</span>
              <span class="bp-dash-row">
                <span class="bullopedia-stat-val tone-${tone}"><i class="regime-dot bp-pulse-dot"></i>${escapeText(word)}</span>
                ${num != null ? `<span class="bp-dash-pct tone-${tone}" data-bp-count="${num}">0.0%</span>` : ''}
              </span>
              ${num != null ? `<span class="bp-breadth-bar" aria-hidden="true"><span class="bp-breadth-fill fill-${tone}" style="width:${num}%"></span><i class="bp-breadth-tick" style="left:35%"></i><i class="bp-breadth-tick" style="left:50%"></i></span>
              <span class="bullopedia-stat-sub">${pct[1]}% stocks above 10 EMA</span>` : ''}
            </div>`;
        };
        const uniNum = reg.above10EmaPct != null && Number.isFinite(Number(reg.above10EmaPct))
          ? Math.max(0, Math.min(100, Number(reg.above10EmaPct))) : null;
        const uniTone = breadthTone(uniNum, '');
        const ringC = 213.6; // 2πr, r=34
        const ringOff = uniNum != null ? (ringC * (1 - uniNum / 100)).toFixed(1) : ringC;
        contentEl.innerHTML = `
          <div class="bullopedia-grid-3">
            ${regimeCard('Smallcap 100 Breadth', reg.smallcapRegime, 0)}
            ${regimeCard('Midcap Breadth', reg.midcapTrend, 90)}
            <div class="bullopedia-stat-card bp-dash-card bp-universe-card" style="animation-delay:180ms">
              ${uniNum != null ? `<span class="bp-ring-wrap" aria-hidden="true">
                <svg class="bp-ring" viewBox="0 0 84 84">
                  <circle class="bp-ring-track" cx="42" cy="42" r="34"></circle>
                  <circle class="bp-ring-fill ring-${uniTone}" cx="42" cy="42" r="34"
                    stroke-dasharray="${ringC}" stroke-dashoffset="${ringOff}"
                    style="--bp-ring-from:${ringC};--bp-ring-to:${ringOff}"></circle>
                </svg>
                <span class="bp-ring-pct tone-${uniTone}" data-bp-count="${uniNum}">0.0%</span>
              </span>` : ''}
              <span class="bp-universe-text">
                <span class="bullopedia-stat-label">Universe Above 10 EMA</span>
                ${uniNum == null ? `<span class="bullopedia-stat-val">${fmtCell(null)}</span>` : ''}
                <span class="bullopedia-stat-sub">of all NSE stocks scanned</span>
              </span>
            </div>
          </div>${reg.sourceText ? `<p class="bp-regime-source">${escapeText(reg.sourceText)}</p>` : ''}`;
        // Count-up % numbers (halka, ek baar; reduced-motion par seedha final)
        const countEls = contentEl.querySelectorAll('[data-bp-count]');
        const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        countEls.forEach((el) => {
          const target = parseFloat(el.getAttribute('data-bp-count'));
          if (!Number.isFinite(target)) return;
          if (reduceMotion) { el.textContent = `${target.toFixed(1)}%`; return; }
          const t0 = performance.now();
          const tick = (now) => {
            const p = Math.min(1, (now - t0) / 850);
            const eased = 1 - Math.pow(1 - p, 3);
            el.textContent = `${(target * eased).toFixed(1)}%`;
            if (p < 1) requestAnimationFrame(tick);
            else el.textContent = `${target.toFixed(1)}%`;
          };
          requestAnimationFrame(tick);
        });
        break;
      }
      case 'sectors': {
        if (state.selectedSector) {
          const want = state.selectedSector.toLowerCase();
          const sectorStocks = state.stocks.filter((r) => {
            const sec = String(r.sector || '').toLowerCase();
            return !!sec && (sec === want || sec.includes(want) || want.includes(sec));
          });
          titleEl.textContent = `${state.selectedSector} · ${sectorStocks.length} stocks`;
          contentEl.innerHTML = `<button type="button" class="chip-btn bp-back" id="bpSectorBack">← All sectors</button>`
            + (sectorStocks.length ? renderTable(sectorStocks) : `<p class="muted-note">Is sector ke stocks scan mein nahi mile.</p>`);
          document.getElementById('bpSectorBack')?.addEventListener('click', () => {
            state.selectedSector = null;
            renderActiveTab();
          });
          break;
        }
        titleEl.textContent = 'Sectors';
        const sortedSectors = [...state.sectors].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
        // v173: wahi layout jo Strong Sectors map me hai — scale asli
        // range se, chhote bubble, overlap hata hua, naam pura.
        const quadShort = (name) => {
          const map = { "Fast Moving Consumer Goods": "FMCG", "Information Technology": "IT", "Automobile and Auto Components": "Auto", "Consumer Services": "Cons Svc", "Consumer Durables": "Cons Dur", "Oil Gas & Consumable Fuels": "Oil & Gas", "Media Entertainment & Publication": "Media", "Financial Services": "Finance", "Capital Goods": "Cap Goods", "Construction Materials": "Constr Mat", "Construction": "Constr", "Telecommunication": "Telecom", "Metals & Mining": "Metals", "Healthcare": "Health", "Textiles": "Textiles", "Realty": "Realty", "Defence": "Defence", "Pharma": "Pharma", "Hospitals & Diagnostics": "Hospitals", "Chemicals & Process": "Chem-Process", "Manufacturing": "Manufacturing", "Electronics": "Electronics", "Railways": "Railways", "PSU Banks": "PSU Banks", "Power": "Power", "Chemicals": "Chemicals", "Services": "Services", "Utilities": "Utilities" };
          return map[name] || String(name || "").split(/\s+/).slice(0, 2).join(" ").slice(0, 11);
        };
        const quadAll = sortedSectors.filter((sec) => (sec._count ?? 99) >= 8 && sec._rs3mNum != null);
        const quadList = quadAll.slice(0, 12);
        for (const sec of quadAll) if (sec.quadrant === 'LEADING' && !quadList.includes(sec)) quadList.push(sec);
        const maxNeg = Math.max(4, ...quadList.map((sec) => Math.max(0, -sec._rs3mNum)));
        const maxPos = Math.max(2, ...quadList.map((sec) => Math.max(0, sec._rs3mNum)));
        const maxUp = Math.max(3, ...quadList.map((sec) => Math.max(0, sec._accel || 0)));
        const maxDown = Math.max(2, ...quadList.map((sec) => Math.max(0, -(sec._accel || 0))));
        const pts = quadList.map((sec) => ({
          sec,
          label: quadShort(sec._baseName || sec.name || ''),
          x0: sec._rs3mNum >= 0 ? 50 + (sec._rs3mNum / maxPos) * 40 : 50 - (-sec._rs3mNum / maxNeg) * 40,
          y0: (sec._accel || 0) >= 0 ? 50 - ((sec._accel || 0) / maxUp) * 38 : 50 + (-(sec._accel || 0) / maxDown) * 38,
        }));
        pts.forEach((pt) => { pt.x = pt.x0; pt.y = pt.y0; });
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
          for (const pt of pts) {
            const half = pt.label.length * 0.85 + 1.5;
            pt.x = Math.max(half, Math.min(100 - half, pt.x));
            pt.y = Math.max(6, Math.min(94, pt.y));
            if (pt.sec._rs3mNum < 0) pt.x = Math.min(pt.x, 49);
            if (pt.sec._rs3mNum > 0) pt.x = Math.max(pt.x, 51);
            if ((pt.sec._accel || 0) > 0) pt.y = Math.min(pt.y, 48);
            if ((pt.sec._accel || 0) < 0) pt.y = Math.max(pt.y, 52);
            pt.x += (pt.x0 - pt.x) * 0.02;
            pt.y += (pt.y0 - pt.y) * 0.02;
          }
        }
        const quadDot = (pt) => {
          const sec = pt.sec;
          const color = sec.quadrant === 'LEADING' ? '#34d399' : sec.quadrant === 'IMPROVING' ? '#38bdf8' : sec.quadrant === 'WEAKENING' ? '#fb923c' : '#f87171';
          return `<button type="button" class="quad-dot" data-sector="${escapeText(sec._baseName || sec.name)}" title="${escapeText(sec._baseName || sec.name)} · ${escapeText(sec.quadrant || '')}" style="left:${pt.x.toFixed(1)}%;top:${pt.y.toFixed(1)}%;background:${color};">${pt.label}</button>`;
        };
        const asOfText = quadList[0]?._asOf
          ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(quadList[0]._asOf + 'T00:00:00Z'))
          : '';
        const quadHtml = sortedSectors.length ? `
          <div class="sector-quad">
            <span class="quad-label quad-tl">IMPROVING</span>
            <span class="quad-label quad-tr">LEADING</span>
            <span class="quad-label quad-bl">LAGGING</span>
            <span class="quad-label quad-br">WEAKENING</span>
            ${pts.map(quadDot).join('')}
          </div>
          <p class="muted-note" style="margin:6px 0 4px;">Map par top sector hain, baki neeche list me. Dot tap karo — stocks khulenge. Right = Nifty se strong, upar = momentum badh raha.${asOfText ? ` Sector data · ${asOfText} tak.` : ''}</p>` : '';
        contentEl.innerHTML = sortedSectors.length
          ? quadHtml + `<div class="bp-stock-list">${sortedSectors.map((sec) => `
              <button type="button" class="bp-stock-row" data-sector="${escapeText(sec._baseName || sec.name)}">
                <span class="elite-rank">${escapeText(sec.rank ?? '—')}</span>
                <span class="elite-main">
                  <span class="elite-sym">${escapeText(sec._baseName || sec.name)}</span>
                  <span class="elite-sub">${escapeText(sec.quadrant || '')} · Sector RS 3M vs Nifty ${escapeText(sec.rs3m || '--')} · ${escapeText(sec.above20Ema || '--')} above 20 EMA · tap for stocks</span>
                </span>
                <span class="bp-conviction">${escapeText(sec.score ?? '--')}</span>
              </button>`).join('')}</div>`
          : `<p class="muted-note">Scan chal raha hai — sectors yahan khud aa jayenge.</p>`;
        contentEl.querySelectorAll('[data-sector]').forEach((row) => {
          row.addEventListener('click', () => {
            state.selectedSector = row.getAttribute('data-sector');
            renderActiveTab();
          });
        });
        break;
      }
      case 'sector-leaders':
      case 'rs-leaders':
      case 'watchlist':
        // v193: Leaders / RS Leaders / High Conviction ek hi list thi — ab ek naam.
        titleEl.textContent = 'Leaders';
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
      default:
        titleEl.textContent = 'Leaders';
        contentEl.innerHTML = renderTable(state.stocks);
        break;
    }

    bindStockRows(contentEl);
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

  window.addEventListener('bullopedia:openSector', (e) => {
    state.activeTab = 'sectors';
    state.selectedSector = e.detail?.sector || null;
    document.body.classList.add('tab-focus');
    document.querySelectorAll('.bullopedia-tab-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.bpTab === 'sectors'));
    document.body.classList.remove('stock-mode');
    const panel = document.getElementById('bullopediaIntelligencePanel');
    if (panel) {
      [...panel.children].forEach((child) => { child.style.display = ''; });
      const hideBtn = panel.querySelector('[data-hide-toggle]');
      if (hideBtn) hideBtn.textContent = 'Hide';
      try { localStorage.setItem('bullopediaHide_bullopediaIntelligencePanel', '0'); } catch {}
    }
    renderActiveTab();
    setTimeout(() => panel?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  });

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
      state.selectedSector = null;
      document.body.classList.add('tab-focus');
      renderActiveTab();
      document.getElementById('bullopediaIntelligencePanel')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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