// Minervini SEPA, 8-Point Trend Template, Stage Analysis, VCP Detector & Rule-Based Mentor Engine

(function (global) {
  function sma(values, period) {
    const out = new Array(values.length).fill(null);
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += values[i];
      if (i >= period) sum -= values[i - period];
      if (i >= period - 1) out[i] = sum / period;
    }
    return out;
  }

  function ema(values, period) {
    const out = new Array(values.length).fill(null);
    if (values.length < period) return out;
    const k = 2 / (period + 1);
    let sum = 0;
    for (let i = 0; i < period; i++) sum += values[i];
    let prev = sum / period;
    out[period - 1] = prev;
    for (let i = period; i < values.length; i++) {
      prev = values[i] * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  }

  function parseYahooChart(raw) {
    const result = raw?.chart?.result?.[0];
    if (!result || !result.timestamp || !result.indicators?.quote?.[0]) {
      throw new Error(raw?.chart?.error?.description || "No chart data returned for this NSE symbol.");
    }
    const ts = result.timestamp;
    const q = result.indicators.quote[0];
    const adj = result.indicators.adjclose?.[0]?.adjclose;
    const meta = result.meta || {};
    const bars = [];

    for (let i = 0; i < ts.length; i++) {
      const o = q.open?.[i];
      const h = q.high?.[i];
      const l = q.low?.[i];
      const c = q.close?.[i];
      const v = q.volume?.[i];
      if (o == null || h == null || l == null || c == null || !isFinite(c) || c <= 0) continue;

      const d = new Date(ts[i] * 1000);
      // Format YYYY-MM-DD in IST (+05:30)
      const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
      const yyyy = ist.getUTCFullYear();
      const mm = String(ist.getUTCMonth() + 1).padStart(2, "0");
      const dd = String(ist.getUTCDate()).padStart(2, "0");
      const dateStr = `${yyyy}-${mm}-${dd}`;

      bars.push({
        time: dateStr,
        ts: ts[i],
        open: Number(o),
        high: Number(h),
        low: Number(l),
        close: Number(c),
        adjClose: adj?.[i] != null ? Number(adj[i]) : Number(c),
        volume: Number(v || 0)
      });
    }

    // Deduplicate same date if Yahoo emits intraday + daily duplicate
    const dedup = [];
    const seen = new Map();
    for (const b of bars) {
      if (seen.has(b.time)) {
        dedup[seen.get(b.time)] = b;
      } else {
        seen.set(b.time, dedup.length);
        dedup.push(b);
      }
    }

    return { meta, bars: dedup };
  }

  function toWeeklyBars(dailyBars) {
    const weeks = [];
    let current = null;
    let currentWeekKey = null;

    for (const b of dailyBars) {
      const d = new Date(b.time + "T00:00:00Z");
      const day = d.getUTCDay(); // 0=Sun..6=Sat
      const diffToMon = (day + 6) % 7;
      const mon = new Date(d.getTime() - diffToMon * 86400000);
      const key = mon.toISOString().slice(0, 10);

      if (key !== currentWeekKey) {
        if (current) weeks.push(current);
        currentWeekKey = key;
        current = {
          time: b.time,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume
        };
      } else {
        current.high = Math.max(current.high, b.high);
        current.low = Math.min(current.low, b.low);
        current.close = b.close;
        current.volume += b.volume;
        current.time = b.time;
      }
    }
    if (current) weeks.push(current);
    return weeks;
  }

  function computeRelativeStrength(bars, niftyBars) {
    if (!niftyBars || niftyBars.length < 30 || bars.length < 30) {
      return { rsScore: null, rsLine: [], rsNewHigh: false, rs3MNewHigh: false, excess12M: null };
    }
    const niftyMap = new Map();
    for (const nb of niftyBars) niftyMap.set(nb.time, nb.close);

    const aligned = [];
    let lastNifty = null;
    for (const b of bars) {
      if (niftyMap.has(b.time)) lastNifty = niftyMap.get(b.time);
      if (lastNifty != null && lastNifty > 0) {
        aligned.push({ time: b.time, ratio: b.close / lastNifty, stockClose: b.close, niftyClose: lastNifty });
      }
    }
    if (aligned.length < 30) {
      return { rsScore: null, rsLine: [], rsNewHigh: false, rs3MNewHigh: false, excess12M: null };
    }

    const baseRatio = aligned[Math.max(0, aligned.length - 252)].ratio;
    const rsLine = aligned.map((a) => ({ time: a.time, value: (a.ratio / baseRatio) * 100 }));

    const lastIdx = aligned.length - 1;
    const lookback252 = aligned.slice(Math.max(0, aligned.length - 252));
    const maxRs252 = Math.max(...lookback252.map((x) => x.ratio));
    const minRs252 = Math.min(...lookback252.map((x) => x.ratio));
    const lookback63 = aligned.slice(Math.max(0, aligned.length - 63));
    const maxRs63 = Math.max(...lookback63.map((x) => x.ratio));

    const curRatio = aligned[lastIdx].ratio;
    const rsNewHigh = curRatio >= maxRs252 * 0.99;
    const rs3MNewHigh = curRatio >= maxRs63 * 0.99;

    function ret(days) {
      const idx = Math.max(0, lastIdx - days);
      const sRet = (aligned[lastIdx].stockClose / aligned[idx].stockClose) - 1;
      const nRet = (aligned[lastIdx].niftyClose / aligned[idx].niftyClose) - 1;
      return { sRet, nRet, excess: (sRet - nRet) * 100 };
    }

    const r3 = ret(63);
    const r6 = ret(126);
    const r9 = ret(189);
    const r12 = ret(252);

    // Short history (naya IPO): jo horizon sach mein hai wahi ginno,
    // 3 mahine ke return ko 6/9/12 mahine bol kar dohrao mat.
    const horizons = [[0.4, r3, 63], [0.2, r6, 126], [0.2, r9, 189], [0.2, r12, 252]]
      .filter(([, , days]) => lastIdx >= days);
    const weightedExcess = horizons.length
      ? horizons.reduce((sum, [w, r]) => sum + w * r.excess, 0) / horizons.reduce((sum, [w]) => sum + w, 0)
      : ret(lastIdx).excess;
    // v193: asli RS Rank = percentile. rsRaw wahi weighted return hai jo
    // shaam wala script (make-stage2.py / make-study-examples.py) use karta
    // hai: 0.4*3M + 0.2*6M + 0.2*9M + 0.2*12M. Phone scan saare stock
    // ki tulna karke rsScore ko 1-99 percentile bana deta hai; akela stock
    // khule toh ye formula sirf fallback hai.
    const rsRaw = 0.4 * r3.sRet + 0.2 * r6.sRet + 0.2 * r9.sRet + 0.2 * r12.sRet;
    let rsScore = Math.round(55 + weightedExcess * 0.85);
    rsScore = Math.max(1, Math.min(99, rsScore));

    return {
      rsScore,
      rsRaw,
      rsLine,
      rsNewHigh,
      rs3MNewHigh,
      rsPositionPct: maxRs252 > minRs252 ? ((curRatio - minRs252) / (maxRs252 - minRs252)) * 100 : 50,
      excess3M: r3.excess,
      excess6M: r6.excess,
      excess12M: lastIdx >= 252 ? r12.excess : null,
      stockReturn12M: lastIdx >= 252 ? r12.sRet * 100 : null,
      niftyReturn12M: lastIdx >= 252 ? r12.nRet * 100 : null
    };
  }

  function detectVCP(bars, sma50, volSma50) {
    const n = bars.length;
    if (n < 25) {
      return {
        detected: false,
        quality: "Insufficient Data",
        contractions: [],
        pivotPrice: null,
        stopLoss: null,
        riskPct: null,
        notes: ["Need at least 25 daily bars to analyze base structure."]
      };
    }

    // Look back up to 130 trading days (~6 months) for the start of the current base
    const lookbackStart = Math.max(0, n - 130);
    let baseHighIdx = lookbackStart;
    for (let i = lookbackStart; i < n; i++) {
      if (bars[i].high > bars[baseHighIdx].high) baseHighIdx = i;
    }

    // If baseHigh occurred in the last 5 bars (recent breakout), check the prior base (up to n - 8)
    let breakoutMode = false;
    if (n - 1 - baseHighIdx < 6) {
      let priorHighIdx = lookbackStart;
      for (let i = lookbackStart; i < n - 7; i++) {
        if (bars[i].high > bars[priorHighIdx].high) priorHighIdx = i;
      }
      // If prior base high is within 12% of current high and preceded by a pullback, use prior base
      if (bars[priorHighIdx].high >= bars[baseHighIdx].high * 0.86 && n - 1 - priorHighIdx >= 15) {
        baseHighIdx = priorHighIdx;
        breakoutMode = true;
      }
    }

    const baseBars = bars.slice(baseHighIdx);
    const baseLen = baseBars.length;
    const baseHigh = bars[baseHighIdx].high;
    const baseLow = Math.min(...baseBars.map((b) => b.low));
    const baseDepthPct = ((baseHigh - baseLow) / baseHigh) * 100;

    // Extract alternating swing peaks & troughs inside the base using percentage ZigZag (~2.2% threshold)
    const threshold = Math.max(0.018, Math.min(0.045, (baseDepthPct / 100) * 0.16));
    const legs = [];

    let curPeakIdx = 0;
    let curPeak = baseBars[0].high;
    let curTroughIdx = 0;
    let curTrough = baseBars[0].low;
    let state = "SEEK_TROUGH"; // start from baseHighIdx seeking first trough

    for (let i = 1; i < baseLen; i++) {
      const b = baseBars[i];
      if (state === "SEEK_TROUGH") {
        if (b.low < curTrough) {
          curTrough = b.low;
          curTroughIdx = i;
        }
        // Reversal up from trough by threshold (or near end of array)
        const bounce = (b.high - curTrough) / curTrough;
        if (bounce >= threshold && i > curTroughIdx) {
          const depth = ((curPeak - curTrough) / curPeak) * 100;
          if (depth >= 1.8) {
            const slice = baseBars.slice(curPeakIdx, curTroughIdx + 1);
            const avgVol = slice.reduce((s, x) => s + x.volume, 0) / Math.max(1, slice.length);
            const refVol = volSma50[baseHighIdx + curTroughIdx] || avgVol || 1;
            legs.push({
              peakPrice: curPeak,
              peakTime: baseBars[curPeakIdx].time,
              peakIdx: baseHighIdx + curPeakIdx,
              troughPrice: curTrough,
              troughTime: baseBars[curTroughIdx].time,
              troughIdx: baseHighIdx + curTroughIdx,
              depthPct: depth,
              days: Math.max(1, curTroughIdx - curPeakIdx + 1),
              avgVol,
              volVs50Pct: (avgVol / refVol) * 100
            });
          }
          curPeak = b.high;
          curPeakIdx = i;
          state = "SEEK_PEAK";
        }
      } else {
        if (b.high > curPeak) {
          curPeak = b.high;
          curPeakIdx = i;
        }
        const drop = (curPeak - b.low) / curPeak;
        if (drop >= threshold && i > curPeakIdx) {
          curTrough = b.low;
          curTroughIdx = i;
          state = "SEEK_TROUGH";
        }
      }
    }

    // Capture an open ongoing right-side contraction if we're currently in SEEK_TROUGH near the right edge
    if (state === "SEEK_TROUGH" && curTroughIdx > curPeakIdx) {
      const depth = ((curPeak - curTrough) / curPeak) * 100;
      if (depth >= 1.2) {
        const slice = baseBars.slice(curPeakIdx, curTroughIdx + 1);
        const avgVol = slice.reduce((s, x) => s + x.volume, 0) / Math.max(1, slice.length);
        const refVol = volSma50[baseHighIdx + curTroughIdx] || avgVol || 1;
        legs.push({
          peakPrice: curPeak,
          peakTime: baseBars[curPeakIdx].time,
          peakIdx: baseHighIdx + curPeakIdx,
          troughPrice: curTrough,
          troughTime: baseBars[curTroughIdx].time,
          troughIdx: baseHighIdx + curTroughIdx,
          depthPct: depth,
          days: Math.max(1, curTroughIdx - curPeakIdx + 1),
          avgVol,
          volVs50Pct: (avgVol / refVol) * 100
        });
      }
    }

    // Also measure recent 5-day and 10-day tightness + volume dry-up
    const last5 = bars.slice(-5);
    const last10 = bars.slice(-10);
    const last5High = Math.max(...last5.map((b) => b.high));
    const last5Low = Math.min(...last5.map((b) => b.low));
    const last5RangePct = ((last5High - last5Low) / last5High) * 100;
    const last10AvgVol = last10.reduce((s, b) => s + b.volume, 0) / last10.length;
    const last5AvgVol = last5.reduce((s, b) => s + b.volume, 0) / last5.length;
    const curVol50 = volSma50[n - 1] || 1;
    const dryUpPct = (Math.min(last5AvgVol, last10AvgVol) / curVol50) * 100;

    // Evaluate progressive contraction from left to right
    let contractions = legs.slice(-5); // up to last 5 legs
    let progressiveCount = 0;
    for (let i = 1; i < contractions.length; i++) {
      if (contractions[i].depthPct < contractions[i - 1].depthPct * 0.92) {
        progressiveCount++;
      }
    }

    const firstDepth = contractions[0]?.depthPct ?? baseDepthPct;
    const lastLeg = contractions[contractions.length - 1];
    const lastDepth = lastLeg ? lastLeg.depthPct : last5RangePct;

    const isNarrowing = contractions.length >= 2 && lastDepth < firstDepth * 0.72 && progressiveCount >= 1;
    const isRightTight = lastDepth <= 11 || last5RangePct <= 7.5;
    const isBaseHealthy = baseDepthPct <= 36 && baseLen >= 12;
    const isDryUp = dryUpPct <= 82;

    // Pivot calculation:
    // If right-side contraction peak is well-formed (at least 3 bars old and within 12% of baseHigh), use it; else baseHigh
    let pivotPrice = baseHigh;
    let pivotType = "Primary Base Pivot";
    if (lastLeg && lastLeg.peakPrice < baseHigh * 0.99 && lastLeg.peakPrice >= baseHigh * 0.86) {
      // Check if it's a Cheat / Handle pivot
      pivotPrice = lastLeg.peakPrice;
      pivotType = lastLeg.peakPrice >= baseHigh * 0.93 ? "Handle / Right-Side Pivot" : "Cheat Entry Pivot";
    } else if (!breakoutMode && last5High < baseHigh * 0.99 && last5RangePct <= 6.5) {
      pivotPrice = last5High;
      pivotType = "Tight Shelf Pivot";
    }

    // Stop loss: just under the tightest right-side low (or last 5-10 day low), with 0.5% cushion
    const tightSupport = lastLeg ? Math.min(lastLeg.troughPrice, last5Low) : last5Low;
    // Pivot stop ke neeche kabhi nahi (negative risk wali gadbad):
    // aisa ho toh pivot recent high par le jao, risk sach wala dikhega.
    if (tightSupport * 0.995 >= pivotPrice) {
      pivotPrice = Math.max(last5High, tightSupport * 1.01);
      pivotType = "Recent High Pivot";
    }
    const rawStop = tightSupport * 0.995;
    const technicalRiskPct = ((pivotPrice - rawStop) / pivotPrice) * 100;
    // v165: Hard stop har jagah ek — chart, Trade Plan, Verdict, list.
    // Minervini 8% cap: loose base ka technical low entry se 8% se
    // zyada neeche ho toh stop entry ke 8% neeche rukega.
    // Technical risk alag rakha hai taaki VCP Tight filter loose
    // base ko galti se tight na maan le.
    const stopLoss = Math.max(rawStop, pivotPrice * 0.92);
    const riskPct = ((pivotPrice - stopLoss) / pivotPrice) * 100;

    // High Tight Flag check: >= 85% surge inside 45 trading days prior to baseHigh, followed by < 25% pullback
    const preWindowStart = Math.max(0, baseHighIdx - 45);
    const preWindowLow = Math.min(...bars.slice(preWindowStart, baseHighIdx + 1).map((b) => b.low));
    const priorSurgePct = ((baseHigh - preWindowLow) / preWindowLow) * 100;
    const isHighTightFlag = priorSurgePct >= 85 && baseDepthPct <= 25 && baseLen >= 10 && baseLen <= 45;

    let score = 0;
    if (isBaseHealthy) score += 25;
    if (isNarrowing) score += 30;
    if (isRightTight) score += 25;
    if (isDryUp) score += 20;
    if (isHighTightFlag) score = Math.max(score, 85);

    // v174: contraction narrowing zaroori hai — bina sikudti legs ke
    // healthy base + tight right + dry-up milke bhi "Valid VCP" nahi
    // banega. High Tight Flag apna alag setup hai, woh chalta rahega.
    if (!isNarrowing && !isHighTightFlag) score = Math.min(score, 59);

    let quality = "No Clear VCP";
    if (score >= 80) quality = "Textbook VCP";
    else if (score >= 60) quality = "Developing / Valid VCP";
    else if (score >= 40) quality = "Loose / Early Base";

    const vcpDetected = score >= 60 && baseLen >= 12 && (isNarrowing || isHighTightFlag);

    return {
      detected: vcpDetected,
      isHighTightFlag,
      priorSurgePct,
      quality,
      score,
      baseHigh,
      baseHighTime: bars[baseHighIdx].time,
      baseLow,
      baseDepthPct,
      baseDays: baseLen,
      baseWeeks: Number((baseLen / 5).toFixed(1)),
      contractions,
      last5RangePct,
      dryUpPct,
      isNarrowing,
      isRightTight,
      isBaseHealthy,
      isDryUp,
      pivotPrice,
      pivotType,
      stopLoss,
      technicalStop: rawStop,
      riskPct,
      technicalRiskPct,
      buyZoneMax: pivotPrice * 1.05,
      breakoutMode
    };
  }

  function analyzeMinervini(bars, niftyBars, metaInfo = {}) {
    if (!bars || bars.length < 2) {
      throw new Error("Insufficient historical bars returned (need at least 2 trading days).");
    }

    const closes = bars.map((b) => b.close);
    const vols = bars.map((b) => b.volume);

    const sma50 = sma(closes, 50);
    const sma150 = sma(closes, 150);
    const sma200 = sma(closes, 200);
    const ema20 = ema(closes, 20);
    const ema10 = ema(closes, 10);
    const volSma50 = sma(vols, 50);

    const n = bars.length;
    const last = bars[n - 1];
    const prev = bars[n - 2] || last;
    const changePct = ((last.close - prev.close) / prev.close) * 100;

    const c50 = sma50[n - 1];
    const c150 = sma150[n - 1];
    const c200 = sma200[n - 1];
    const cEma20 = ema20[n - 1];
    const cEma10 = ema10[n - 1];
    const cVol50 = volSma50[n - 1] || 1;
    // v174: din ke beech ka partial volume full-day average se seedha
    // compare nahi — market khula ho aur last bar aaj ka ho toh
    // volume ko pure din ke hisaab se pro-rata badha ke dekho.
    let volRatio = last.volume / cVol50;
    try {
      const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
      const todayIst = nowIst.toISOString().slice(0, 10);
      const mins = nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes();
      const openMins = 9 * 60 + 15, closeMins = 15 * 60 + 30;
      if (last.time === todayIst && mins > openMins && mins < closeMins) {
        const elapsed = Math.max(0.08, (mins - openMins) / (closeMins - openMins));
        volRatio = (last.volume / elapsed) / cVol50;
      }
    } catch {}

    // 200-SMA slope checks (1 month = 21 trading days, 4 months = 84 trading days)
    const idx20 = Math.max(0, n - 1 - 21);
    const idx84 = Math.max(0, n - 1 - 84);
    const sma200_1m = sma200[idx20];
    const sma200_4m = sma200[idx84];
    const sma200Up1m = c200 != null && sma200_1m != null && c200 > sma200_1m;
    const sma200Up4m = c200 != null && sma200_4m != null && c200 > sma200_4m;

    // 52-week high/low (up to 252 bars)
    const win52 = bars.slice(Math.max(0, n - 252));
    const high52 = Math.max(...win52.map((b) => b.high));
    const low52 = Math.min(...win52.map((b) => b.low));
    const pctAboveLow52 = ((last.close - low52) / low52) * 100;
    const pctBelowHigh52 = ((high52 - last.close) / high52) * 100;

    // ADR% (20-day average daily range %)
    const last20 = bars.slice(Math.max(0, n - 20));
    const adr20Pct = (last20.reduce((s, b) => s + ((b.high - b.low) / b.low) * 100, 0) / last20.length);

    // Accumulation vs Distribution over last 25 trading days
    let accumDays = 0;
    let distDays = 0;
    let pocketPivots = 0;
    const startAcc = Math.max(1, n - 25);
    for (let i = startAcc; i < n; i++) {
      const b = bars[i];
      const p = bars[i - 1];
      const ret = ((b.close - p.close) / p.close) * 100;
      const vAvg = volSma50[i] || cVol50;
      if (ret >= 0.4 && b.volume > p.volume && b.volume >= vAvg) accumDays++;
      if (ret <= -0.4 && b.volume > p.volume && b.volume >= vAvg) distDays++;
      // Pocket pivot: up day where volume > largest down-day volume of prior 10 days
      if (ret > 0 && i >= 10) {
        let maxDownVol = 0;
        for (let j = Math.max(1, i - 10); j < i; j++) {
          if (bars[j].close < bars[j - 1].close) maxDownVol = Math.max(maxDownVol, bars[j].volume);
        }
        if (maxDownVol > 0 && b.volume > maxDownVol) pocketPivots++;
      }
    }

    // Relative Strength vs Nifty 50
    const rs = computeRelativeStrength(bars, niftyBars);

    // 8-Point Minervini Trend Template
    const trendTemplate = [
      {
        id: 1,
        title: "Price > 150-SMA & 200-SMA",
        pass: c150 != null && c200 != null && last.close > c150 && last.close > c200,
        actual: c150 && c200 ? `₹${last.close.toFixed(2)} vs ₹${c150.toFixed(0)} / ₹${c200.toFixed(0)}` : "Insufficient history (<200d)",
        rule: "Stock must trade above both long-term trendlines."
      },
      {
        id: 2,
        title: "150-SMA > 200-SMA",
        pass: c150 != null && c200 != null && c150 > c200,
        actual: c150 && c200 ? `₹${c150.toFixed(1)} vs ₹${c200.toFixed(1)}` : "Insufficient history (<200d)",
        rule: "Medium-long term trend stacked above long-term average."
      },
      {
        id: 3,
        title: "200-SMA Trending Up (≥ 1M)",
        pass: sma200Up1m,
        actual: c200 && sma200_1m
          ? `${c200 > sma200_1m ? "Rising" : "Falling"} (${(((c200 - sma200_1m) / sma200_1m) * 100).toFixed(2)}% in 1M${sma200Up4m ? ", rising 4M+" : ""})`
          : "Insufficient history",
        rule: "200-day SMA must slope upward for at least 1 month (ideally 4–5M)."
      },
      {
        id: 4,
        title: "50-SMA > 150-SMA & 200-SMA",
        pass: c50 != null && c150 != null && c200 != null && c50 > c150 && c50 > c200,
        actual: c50 && c150 && c200 ? `₹${c50.toFixed(1)} > ₹${c150.toFixed(1)} & ₹${c200.toFixed(1)}` : "Insufficient history",
        rule: "Short-term trend aligned positively above longer moving averages."
      },
      {
        id: 5,
        title: "Price > 50-SMA",
        pass: c50 != null && last.close > c50,
        actual: c50 ? `₹${last.close.toFixed(2)} vs ₹${c50.toFixed(2)} (${(((last.close - c50) / c50) * 100).toFixed(1)}%)` : "Insufficient history",
        rule: "Price should hold above the 50-day institutional support line."
      },
      {
        id: 6,
        title: "Price ≥ 30% Above 52W Low",
        pass: pctAboveLow52 >= 30,
        actual: `+${pctAboveLow52.toFixed(1)}% above ₹${low52.toFixed(2)}`,
        rule: "Confirms major institutional accumulation off the bottom."
      },
      {
        id: 7,
        title: "Price Within 25% of 52W High",
        pass: pctBelowHigh52 <= 25,
        actual: `-${pctBelowHigh52.toFixed(1)}% from ₹${high52.toFixed(2)}`,
        rule: "True market leaders trade near new highs (ideally within 15%)."
      },
      {
        id: 8,
        title: "Relative Strength ≥ 70 (vs Nifty 50)",
        pass: rs.rsScore != null && rs.rsScore >= 70,
        actual: rs.rsScore != null ? `RS ${rs.rsScore}/99 (${rs.rsNewHigh ? "RS at 52W High!" : rs.excess12M == null ? "short history" : rs.excess12M >= 0 ? `+${rs.excess12M.toFixed(1)}% vs Nifty` : `${rs.excess12M.toFixed(1)}% vs Nifty`})` : "Unavailable",
        rule: "Focus only on stocks outperforming the Nifty benchmark (ideally RS 80+)."
      }
    ];

    const passedCount = trendTemplate.filter((t) => t.pass).length;
    const allTrendPass = passedCount === 8;
    const isIpoMode = c200 == null || sma200_1m == null;

    // Stage classification (including Minervini IPO Primary Base mode for < 200-day listings)
    let stage = "Stage 1 — Basing / Neglect";
    let stageCode = 1;
    let stageDesc = "Price is oscillating around a relatively flat 200-SMA. Wait for Stage 2 markup.";

    if (isIpoMode) {
      const ipoTrendOk =
        cEma20 != null &&
        last.close > cEma20 &&
        (c50 == null || (last.close > c50 && cEma20 >= c50 * 0.99)) &&
        pctBelowHigh52 <= 25 &&
        (rs.rsScore == null || rs.rsScore >= 65);

      if (ipoTrendOk) {
        stage = "IPO Stage 2 — Primary Base";
        stageCode = 2;
        stageDesc = `Recent NSE IPO (${n} trading days). Holding above 20-EMA${c50 ? " & 50-SMA" : ""} near post-IPO highs — eligible under Minervini IPO Primary Base rules.`;
      } else if (pctBelowHigh52 > 28 && cEma20 != null && last.close < cEma20) {
        stage = "IPO Stage 4 — Post-Listing Breakdown";
        stageCode = 4;
        stageDesc = `Recent IPO (${n} trading days) trading ${pctBelowHigh52.toFixed(1)}% below post-IPO highs and under 20-EMA. Avoid until a proper primary base forms.`;
      } else {
        stage = "IPO Stage 1 — Building Primary Base";
        stageCode = 1;
        stageDesc = `Recent NSE IPO (${n} trading days) digesting post-listing supply. Wait for reclaim of 20-EMA/50-SMA & tight base.`;
      }
    } else if (allTrendPass) {
      stage = "Stage 2 — Confirmed Advancing Uptrend";
      stageCode = 2;
      stageDesc = "All 8 Minervini Trend Template rules pass. Institutional accumulation is intact.";
    } else if (last.close > c200 && c150 > c200 && sma200Up1m && passedCount >= 6) {
      stage = "Stage 2 — Early / Pulling Back";
      stageCode = 2;
      stageDesc = "Primary uptrend intact above rising 200-SMA, with minor short-term consolidation or pullback.";
    } else if (last.close < c200 && !sma200Up1m && c50 < c150) {
      stage = "Stage 4 — Declining Downtrend";
      stageCode = 4;
      stageDesc = "Below a falling 200-SMA. Minervini Rule: NEVER buy Stage 4 stocks — capital preservation comes first.";
    } else if (last.close < c50 && c50 < c150 && pctBelowHigh52 > 15 && !sma200Up1m) {
      stage = "Stage 3 — Topping / Distribution";
      stageCode = 3;
      stageDesc = "Momentum is rolling over and moving averages are losing alignment. High overhead supply risk.";
    }

    // VCP detection
    const vcp = detectVCP(bars, sma50, volSma50);

    // Base Count (Base #1, #2, #3+ since last Stage 2 entry)
    let baseCount = { number: 1, label: isIpoMode ? "IPO Base #1" : "Base #1 (Early)", stage2Start: null };
    if (!isIpoMode && n >= 230) {
      let s2StartIdx = Math.max(221, n - 500);
      for (let i = n - 1; i >= 221 && i >= n - 550; i--) {
        if (sma200[i] != null && sma200[i - 21] != null && bars[i].close < sma200[i] && bars[i].close < sma150[i]) {
          s2StartIdx = Math.min(n - 1, i + 1);
          break;
        }
      }
      baseCount.stage2Start = bars[s2StartIdx]?.time || null;

      // Count distinct prior bases (>= 7% pullbacks followed by >= +10% expansion) since Stage 2 started
      let completedBases = 0;
      let runHigh = bars[s2StartIdx].high;
      let inPullback = false;
      let pbLow = runHigh;
      for (let i = s2StartIdx + 1; i < n - 12; i++) {
        const b = bars[i];
        if (!inPullback) {
          if (b.high > runHigh) runHigh = b.high;
          if ((runHigh - b.low) / runHigh >= 0.07) {
            inPullback = true;
            pbLow = b.low;
          }
        } else {
          if (b.low < pbLow) pbLow = b.low;
          if (b.close > runHigh * 1.06) {
            completedBases++;
            runHigh = b.high;
            inPullback = false;
          }
        }
      }
      const num = Math.max(1, completedBases + 1);
      const lbl =
        num === 1
          ? "Base #1 (Early Stage 2)"
          : num === 2
          ? "Base #2 (Prime)"
          : num === 3
          ? "Base #3 (Mid-Late)"
          : `Base #${num} (Late Stage)`;
      baseCount = { number: num, label: lbl, stage2Start: bars[s2StartIdx]?.time || null };
    }

    // Minervini Chart Footprints: VDU (Volume Dry-Up) & Shakeout (Undercut & Rally)
    const footprints = { vdu: null, shakeout: null, cheatPivot: null };
    const rightStart = Math.max(0, n - 18);
    let minVolRatio = Infinity;
    for (let i = rightStart; i < n; i++) {
      const refV = volSma50[i] || cVol50 || 1;
      const vr = bars[i].volume / refV;
      const dayRange = ((bars[i].high - bars[i].low) / Math.max(0.01, bars[i].low)) * 100;
      if (vr <= 0.72 && vr < minVolRatio && dayRange <= 6.5) {
        minVolRatio = vr;
        footprints.vdu = {
          time: bars[i].time,
          price: bars[i].low,
          volPct: Math.round(vr * 100)
        };
      }
    }

    if (vcp.contractions && vcp.contractions.length >= 2) {
      for (let i = 1; i < vcp.contractions.length; i++) {
        const prevC = vcp.contractions[i - 1];
        const curC = vcp.contractions[i];
        if (curC.troughPrice < prevC.troughPrice && curC.troughIdx < n - 1) {
          // Check if it snapped back above prevC.troughPrice within 4 bars
          const snapSlice = bars.slice(curC.troughIdx, Math.min(n, curC.troughIdx + 5));
          if (snapSlice.some((b) => b.close > prevC.troughPrice)) {
            footprints.shakeout = {
              time: curC.troughTime,
              price: curC.troughPrice,
              undercutFrom: prevC.troughPrice
            };
          }
        }
      }
      const lastC = vcp.contractions[vcp.contractions.length - 1];
      if (vcp.baseHigh && lastC.peakPrice <= vcp.baseHigh * 0.95 && lastC.peakPrice >= vcp.baseHigh * 0.85) {
        footprints.cheatPivot = lastC.peakPrice;
      }
    }

    // Distance to pivot & extension
    const distFromPivotPct = vcp.pivotPrice ? ((last.close - vcp.pivotPrice) / vcp.pivotPrice) * 100 : null;
    const ext50Pct = c50 ? ((last.close - c50) / c50) * 100 : 0;
    const ext20Pct = cEma20 ? ((last.close - cEma20) / cEma20) * 100 : 0;

    // Determine Minervini Mentor Verdict & Guidance
    let verdict = "AVOID — NOT IN STAGE 2";
    let verdictTone = "danger"; // success | warning | info | danger
    let headline = "";
    const bullets = [];
    const checklistNext = [];

    if (stageCode === 4 || (c200 != null && last.close < c200 && !sma200Up1m)) {
      verdict = "AVOID — STAGE 4 DOWNTREND";
      verdictTone = "danger";
      headline = "Stand aside. This stock is trading below a declining 200-day moving average—fighting overhead supply is how traders get trapped.";
      bullets.push(`**Trend Discipline:** It only passes **${passedCount}/8** Trend Template criteria. I never buy a stock below its 200-SMA hoping it is 'cheap'—cheap stocks in Stage 4 usually get cheaper.`);
      bullets.push(`**Overhead Supply:** Price is **${pctBelowHigh52.toFixed(1)}%** below its 52-week high (₹${high52.toFixed(2)}). Every rally will meet trapped buyers eager to break even.`);
      checklistNext.push("Wait for price to reclaim the 50-SMA, 150-SMA, and 200-SMA.");
      checklistNext.push("Require the 200-SMA to flatten and turn upward for at least 1 month.");
      checklistNext.push("Do not touch until a fresh Stage 2 base forms near highs.");
    } else if (stageCode === 3 || (stageCode === 1 && passedCount < 6)) {
      verdict = "WAIT — NO STAGE 2 ALIGNMENT";
      verdictTone = "danger";
      headline = "Not ready for capital. Trend alignment is broken or stuck in Stage 1/3 chop—keep your powder dry for true market leaders.";
      bullets.push(`**Trend Score:** Passes **${passedCount}/8** criteria. True superperformers line up all moving averages cleanly (50 > 150 > 200) before launching.`);
      if (rs.rsScore != null && rs.rsScore < 70) {
        bullets.push(`**Relative Strength Laggard:** RS vs Nifty 50 is **${rs.rsScore}/99**. We want horses leading the race, not laggards.`);
      }
      if (distDays > accumDays) {
        bullets.push(`**Institutional Selling:** Notice **${distDays} distribution days** vs **${accumDays} accumulation days** in the past 25 sessions.`);
      }
      checklistNext.push("Keep on a secondary watchlist only if it reclaims the 50-SMA on strong volume.");
      checklistNext.push("Require RS score vs Nifty 50 to cross above 70–80.");
    } else if (ext50Pct > 22 || (distFromPivotPct != null && distFromPivotPct > 5)) {
      verdict = "EXTENDED — DO NOT CHASE";
      verdictTone = "warning";
      headline = "Right stock, wrong entry price. Never chase an extended stock—let it pull back or build a tight shelf first.";
      bullets.push(`**Extension Risk:** Price is **+${ext50Pct.toFixed(1)}%** above its 50-SMA${distFromPivotPct != null ? ` and **+${distFromPivotPct.toFixed(1)}%** above the ₹${vcp.pivotPrice.toFixed(2)} pivot` : ""}. Buying more than 5% past a pivot ruins your reward-to-risk.`);
      bullets.push(`**Stage 2 Leader:** Passes **${passedCount}/8** Trend Template checks${rs.rsScore ? ` with RS **${rs.rsScore}/99**` : ""}. If you already own it, trail your stop using the 10-EMA (₹${cEma10?.toFixed(2)}) or 20-EMA (₹${cEma20?.toFixed(2)}).`);
      checklistNext.push("If flat, DO NOT market-buy here. Wait for a 2–4 week tight consolidation or pullback to the 20-EMA / 50-SMA.");
      checklistNext.push("Wait for volume to dry up on the pullback before stalking the next pivot.");
    } else if (distFromPivotPct != null && distFromPivotPct >= 0 && distFromPivotPct <= 5 && vcp.detected) {
      const volConfirmed = volRatio >= 1.35;
      verdict = volConfirmed ? "ACTIONABLE VCP BREAKOUT" : "BREAKOUT ZONE — WATCH VOLUME";
      verdictTone = "success";
      headline = volConfirmed
        ? `Breakout trigger active! Price is clearing the ₹${vcp.pivotPrice.toFixed(2)} pivot on ${volRatio.toFixed(2)}x average volume inside a ${vcp.quality}.`
        : `Price is hovering right at the ₹${vcp.pivotPrice.toFixed(2)} pivot, but volume is only ${volRatio.toFixed(2)}x 50-day avg—confirm strong volume expansion before committing full size.`;
      bullets.push(`**VCP Footprint (${vcp.quality}):** Base depth **${vcp.baseDepthPct.toFixed(1)}%** over **${vcp.baseWeeks} weeks** with contractions narrowing to **${(vcp.contractions[vcp.contractions.length - 1]?.depthPct ?? vcp.last5RangePct).toFixed(1)}%**.`);
      bullets.push(`**Risk Control:** Hard stop-loss at **₹${vcp.stopLoss.toFixed(2)}** keeps risk at **${vcp.riskPct.toFixed(2)}%**${(vcp.technicalRiskPct ?? vcp.riskPct) > 8 ? " (technical low wide tha — Minervini 8% cap lagaya, chart wala hi stop hai)" : "—tight, asymmetric Minervini risk!"}`);
      bullets.push(`**Accumulation:** **${accumDays}** accumulation days vs **${distDays}** distribution days in the last 25 sessions${rs.rsNewHigh ? "; RS Line is hitting 52W highs!" : "."}`);
      checklistNext.push(`Only buy within the 5% buy zone (₹${vcp.pivotPrice.toFixed(2)} – ₹${vcp.buyZoneMax.toFixed(2)}).`);
      checklistNext.push(`Place hard stop at ₹${vcp.stopLoss.toFixed(2)} immediately upon entry—no mental excuses.`);
      checklistNext.push("Move stop to breakeven once the trade moves +1.5R or +10% in your favor.");
    } else if (vcp.detected && distFromPivotPct != null && distFromPivotPct < 0 && distFromPivotPct >= -8) {
      verdict = "STALKING PIVOT — PRIME WATCHLIST";
      verdictTone = "info";
      headline = `Textbook stalking setup! Price is ${Math.abs(distFromPivotPct).toFixed(1)}% below the ₹${vcp.pivotPrice.toFixed(2)} pivot—wait for price to come to you, never anticipate early.`;
      bullets.push(`**Supply Absorption:** ${vcp.contractions.length} contractions detected (${vcp.contractions.map(c => `-${c.depthPct.toFixed(1)}%`).join(" → ")}). Recent volume dry-up is **${vcp.dryUpPct.toFixed(0)}%** of 50-day average.`);
      bullets.push(`**Trend & Leadership:** Passes **${passedCount}/8** Trend Template criteria${rs.rsScore ? ` with RS **${rs.rsScore}/99**` : ""}.`);
      bullets.push(`**Stop Efficiency:** Entering at the ₹${vcp.pivotPrice.toFixed(2)} breakout with stop at ₹${vcp.stopLoss.toFixed(2)} gives a **${vcp.riskPct.toFixed(2)}%** hard stop (Minervini 8% cap).`);
      checklistNext.push(`Set a price alert at ₹${(vcp.pivotPrice * 0.995).toFixed(2)} and buy ONLY when price breaks above ₹${vcp.pivotPrice.toFixed(2)} on ≥ 1.4x 50D avg volume.`);
      checklistNext.push("If it breaks below the hard stop (₹" + vcp.stopLoss.toFixed(2) + ", Minervini 8% cap) first, wait for a new contraction to reset.");
    } else {
      verdict = "STAGE 2 — WAIT FOR TIGHTNESS";
      verdictTone = "warning";
      headline = `Primary Stage 2 trend is healthy (${passedCount}/8 rules passed), but the chart lacks a crisp, tight VCP pivot right now.`;
      bullets.push(`**Base Structure:** Current base depth is **${vcp.baseDepthPct.toFixed(1)}%** over **${vcp.baseWeeks} weeks**. ${!vcp.isNarrowing ? "Contractions are not cleanly narrowing left-to-right yet." : ""} ${!vcp.isRightTight ? "Price swings on the right side are still too loose." : ""} ${!vcp.isDryUp ? "Volume has not dried up enough on the right side." : ""}`);
      bullets.push(`**Patience Pays:** As I always say, *"Big money is made in the waiting, not the trading."* Let volatility contract under 6–8% and volume shrink before risking capital.`);
      checklistNext.push("Wait for a tighter 5–10 day sideways shelf with shrinking volume (< 70% of 50D avg).");
      checklistNext.push(`Watch key support at the 50-SMA (₹${c50?.toFixed(2)}) and 20-EMA (₹${cEma20?.toFixed(2)}).`);
    }

    // Trade plan object (for sizing calculator)
    const entryRef = vcp.pivotPrice || last.close;
    const stopRef = vcp.stopLoss || last.close * 0.93;
    const riskPerShare = Math.max(0.05, entryRef - stopRef);
    const tradePlan = {
      eligible: stageCode === 2 && vcp.pivotPrice != null && (distFromPivotPct == null || distFromPivotPct <= 5),
      pivot: entryRef,
      buyZoneMax: entryRef * 1.05,
      stop: stopRef,
      // Price pivot ke upar ho toh risk aaj ke price se ginno,
      // pivot se ginne par risk jhootha chhota dikhta hai.
      riskPct: ((Math.max(entryRef, last.close) - stopRef) / Math.max(entryRef, last.close)) * 100,
      target1R: entryRef + riskPerShare * 1,
      target2R: entryRef + riskPerShare * 2,
      target3R: entryRef + riskPerShare * 3
    };

    // Strict Minervini-Only Buy / Sell Analyst Section
    const minerviniQualified = isIpoMode ? stageCode === 2 : (stageCode === 2 && passedCount >= 7);
    const capStop = Math.max(stopRef, entryRef * 0.92); // Max 8% Minervini loss rule
    const effectiveRiskPct = ((entryRef - capStop) / entryRef) * 100;
    const breakevenTrigger = Math.max(entryRef * 1.10, entryRef + riskPerShare * 1.5);
    const trimStrengthTarget = entryRef * 1.22;

    let actionSignal = "NO BUY (NON-MINERVINI)";
    let actionTone = "danger";
    let buyStatus = "BLOCKED — FAILS MINERVINI FILTER";
    let buyReason = `Fails strict Minervini Stage 2 qualification (${passedCount}/8 Trend Template rules). Minervini rule: only buy top Stage 2 leaders.`;
    let sellStatus = "EXIT / AVOID";

    if (!minerviniQualified) {
      if (stageCode === 3 || stageCode === 4 || (c50 != null && last.close < c50 && distDays > accumDays)) {
        actionSignal = "SELL / AVOID";
        sellStatus = "SELL SIGNAL ACTIVE — TREND BROKEN";
      } else {
        actionSignal = "NO BUY (WAIT)";
        sellStatus = "DO NOT HOLD LAGGARDS";
      }
    } else if (distFromPivotPct != null && distFromPivotPct >= 0 && distFromPivotPct <= 5 && vcp.detected) {
      if (volRatio >= 1.35) {
        actionSignal = "BUY NOW";
        actionTone = "success";
        buyStatus = "ACTIVE BUY ZONE (VOLUME CONFIRMED)";
        buyReason = `Stage 2 leader (${passedCount}/8) breaking above ₹${entryRef.toFixed(2)} pivot on ${volRatio.toFixed(2)}x avg volume inside ${vcp.quality}.`;
        sellStatus = `HOLD ABOVE ₹${capStop.toFixed(2)} HARD STOP`;
      } else {
        actionSignal = "BUY ON VOLUME";
        actionTone = "info";
        buyStatus = "AT PIVOT — CONFIRM VOLUME >= 1.35x";
        buyReason = `Price is inside the ₹${entryRef.toFixed(2)}–₹${(entryRef * 1.05).toFixed(2)} buy zone, but current volume is ${volRatio.toFixed(2)}x. Enter pilot or wait for volume surge.`;
        sellStatus = `HARD STOP ₹${capStop.toFixed(2)}`;
      }
    } else if (vcp.detected && distFromPivotPct != null && distFromPivotPct < 0 && distFromPivotPct >= -8) {
      actionSignal = "STALK PIVOT";
      actionTone = "info";
      buyStatus = `BUY ONLY ABOVE ₹${entryRef.toFixed(2)}`;
      buyReason = `Qualified Minervini Stage 2 stock (${passedCount}/8) tightening in a ${vcp.quality}. Set alert and buy only on breakout above pivot.`;
      sellStatus = `INVALIDATED BELOW ₹${capStop.toFixed(2)}`;
    } else if (ext50Pct > 18 || (distFromPivotPct != null && distFromPivotPct > 5)) {
      actionSignal = "HOLD / TRAIL";
      actionTone = "warning";
      buyStatus = "DO NOT CHASE — EXTENDED";
      buyReason = `Minervini Stage 2 leader (${passedCount}/8), but price is extended (+${ext50Pct.toFixed(1)}% vs 50-SMA). No fresh buys here; wait for pullback/new base.`;
      sellStatus = `TRAIL STOP AT 20-EMA (₹${cEma20?.toFixed(2) ?? "--"}) / TRIM AT +20%`;
    } else {
      actionSignal = "WATCH (WAIT VCP)";
      actionTone = "warning";
      buyStatus = "WAIT FOR TIGHT VCP PIVOT";
      buyReason = `Passes ${passedCount}/8 Trend Template rules in Stage 2, but right-side contraction/volume dry-up is not tight enough yet.`;
      sellStatus = `PROTECT BELOW 50-SMA (₹${c50?.toFixed(2) ?? "--"})`;
    }

    // v174: Market Gate BAND (Nifty correction, 200-SMA neeche) ho toh
    // BUY NOW / BUY ON VOLUME nahi chalega — Minervini rule #1, pehle
    // market. Gate wahi Stage 2 wala hisaab hai, Breadth se nahi.
    const marketGate = computeNiftyRegime(niftyBars);
    if (marketGate.tone === "danger" && (actionSignal === "BUY NOW" || actionSignal === "BUY ON VOLUME")) {
      actionSignal = "NO BUY (GATE BAND)";
      actionTone = "danger";
      buyStatus = "MARKET GATE BAND — NAYE BUY BAND";
      buyReason = "Setup theek hai par Market Gate band hai (Nifty correction me hai). Minervini: pehle market, phir stock — cash rakho, watchlist banao.";
      sellStatus = `HARD STOP ₹${capStop.toFixed(2)} · GATE KHULNE KA WAIT`;
    }

    const buySell = {
      minerviniQualified,
      marketGateTone: marketGate.tone,
      actionSignal,
      actionTone,
      buy: {
        allowed: minerviniQualified && (actionSignal === "BUY NOW" || actionSignal === "BUY ON VOLUME" || actionSignal === "STALK PIVOT"),
        status: buyStatus,
        triggerPrice: entryRef,
        maxChasePrice: entryRef * 1.05,
        reason: buyReason,
        rules: [
          `Entry Trigger: Buy only when price crosses ₹${entryRef.toFixed(2)} (${vcp.pivotType || "Pivot"}) on >= 1.35x 50D avg volume.`,
          `Max Buy Zone: Never chase beyond ₹${(entryRef * 1.05).toFixed(2)} (+5% above pivot).`,
          `Qualification Gate: Must hold >= 7/8 Trend Template rules & RS >= 70 (currently ${passedCount}/8, RS ${rs.rsScore ?? "N/A"}).`
        ]
      },
      sell: {
        status: sellStatus,
        hardStop: capStop,
        hardStopPct: effectiveRiskPct,
        breakevenTrigger,
        trimStrengthTarget,
        trailEma20: cEma20,
        trailSma50: c50,
        rules: [
          {
            label: "1. Hard Stop-Loss (Cut Loss)",
            price: `₹${capStop.toFixed(2)} (-${effectiveRiskPct.toFixed(1)}%)`,
            note: "Sell 100% immediately if broken. Never let a loss exceed 7–8% or average down."
          },
          {
            label: "2. Failed Breakout / Squat",
            price: `Below ₹${entryRef.toFixed(2)} & 20-EMA`,
            note: "If breakout reverses back under the pivot on heavy volume, cut early before full stop hits."
          },
          {
            label: "3. Move Stop to Breakeven",
            price: `At ₹${breakevenTrigger.toFixed(2)} (+10% / 1.5R)`,
            note: "Once up 10%+ or 1.5R, raise stop to entry cost so a winner never turns into a loser."
          },
          {
            label: "4. Trim Into Strength (50%)",
            price: `Near ₹${trimStrengthTarget.toFixed(2)} (+22%)`,
            note: "Sell half on sharp 1–3 week climax surge (>20% above pivot/50-SMA) to lock gains."
          },
          {
            label: "5. Trailing Trend-Break Exit",
            price: `20-EMA ₹${cEma20?.toFixed(2) ?? "--"} / 50-SMA ₹${c50?.toFixed(2) ?? "--"}`,
            note: "Sell remaining shares on a decisive high-volume close below the 20-EMA (swing) or 50-SMA (core)."
          }
        ]
      }
    };

    return {
      symbol: metaInfo.symbol || metaInfo.shortName || "NSE",
      name: metaInfo.longName || metaInfo.shortName || metaInfo.symbol || "NSE Stock",
      lastBar: last,
      changePct,
      indicators: {
        sma50,
        sma150,
        sma200,
        ema20,
        ema10,
        volSma50,
        current: {
          close: last.close,
          sma50: c50,
          sma150: c150,
          sma200: c200,
          ema20: cEma20,
          ema10: cEma10,
          volRatio,
          adr20Pct,
          high52,
          low52,
          pctAboveLow52,
          pctBelowHigh52,
          ext50Pct,
          ext20Pct,
          accumDays,
          distDays,
          pocketPivots
        }
      },
      rs,
      trendTemplate,
      passedCount,
      allTrendPass,
      isIpoMode,
      barsCount: n,
      stage: { code: stageCode, name: stage, desc: stageDesc },
      baseCount,
      footprints,
      vcp,
      distFromPivotPct,
      buySell,
      mentor: {
        verdict,
        verdictTone,
        headline,
        bullets,
        checklistNext,
        tradePlan
      }
    };
  }

  function computeHistoricalMarkers(bars, sma50, sma150, sma200) {
    const markers = [];
    let stageState = 0; // 2 = Stage 2, 3 = Stage 3 topping, 4 = Stage 4
    let lastSignalIdx = -999;
    // v175: Weekly bars (40W SMA) par bhi chale — pehle 221 daily bar
    // ki shart Weekly par marker kabhi aane hi nahi deti thi.
    const firstSmaIdx = sma200.findIndex((v) => v != null);
    const weeklyScale = firstSmaIdx >= 0 && firstSmaIdx < 100;
    const prevOff = weeklyScale ? 4 : 21;
    const coolLong = weeklyScale ? 4 : 20;
    const coolShort = weeklyScale ? 2 : 10;

    for (let i = Math.max(1, firstSmaIdx); i < bars.length; i++) {
      const c = bars[i].close;
      const s50 = sma50[i];
      const s150 = sma150[i];
      const s200 = sma200[i];
      const s200Prev = sma200[i - prevOff];
      if (s50 == null || s150 == null || s200 == null || s200Prev == null) continue;

      const stage2Now = c > s50 && s50 > s150 && s150 > s200 && s200 > s200Prev;
      // Stage 3: Stage 2 ke baad 150 SMA ke neeche, par 200 SMA ke upar — topping.
      const stage3Now = stageState === 2 && c < s150 && c > s200;
      const stage4Now = c < s200 && s200 < s200Prev && s50 < s150;

      if (stage2Now && stageState !== 2 && i - lastSignalIdx >= coolLong) {
        markers.push({
          time: bars[i].time,
          position: "belowBar",
          color: "#10b981",
          shape: "arrowUp",
          text: "S2",
          size: 0.7
        });
        stageState = 2;
        lastSignalIdx = i;
      } else if (stage3Now && i - lastSignalIdx >= coolShort) {
        markers.push({
          time: bars[i].time,
          position: "aboveBar",
          color: "#fbbf24",
          shape: "arrowDown",
          text: "S3",
          size: 0.7
        });
        stageState = 3;
        lastSignalIdx = i;
      } else if (stage4Now && (stageState === 2 || stageState === 3) && i - lastSignalIdx >= coolLong) {
        markers.push({
          time: bars[i].time,
          position: "aboveBar",
          color: "#f43f5e",
          shape: "arrowDown",
          text: "S4",
          size: 0.7
        });
        stageState = 4;
        lastSignalIdx = i;
      } else if (!stage2Now && !stage3Now && !stage4Now && c < s150 && stageState === 2) {
        // S3/S4 cooldown ke kaaran marker ruka ho toh state mat mitao,
        // warna tez girawat mein S3/S4 marker hamesha ke liye chhoot jata tha.
        stageState = 0;
      }
    }
    return markers;
  }

  function computeStudyOutcome(fullBars, studyIdx) {
    if (!fullBars || studyIdx < 0 || studyIdx >= fullBars.length - 1) return null;
    const baseClose = fullBars[studyIdx].close;
    function forwardRet(offset) {
      const idx = studyIdx + offset;
      if (idx >= fullBars.length) return null;
      return ((fullBars[idx].close - baseClose) / baseClose) * 100;
    }
    const rem = fullBars.slice(studyIdx + 1, Math.min(fullBars.length, studyIdx + 127));
    const maxGain6M = rem.length ? ((Math.max(...rem.map((b) => b.high)) - baseClose) / baseClose) * 100 : null;
    const maxDd6M = rem.length ? ((Math.min(...rem.map((b) => b.low)) - baseClose) / baseClose) * 100 : null;
    return {
      studyDate: fullBars[studyIdx].time,
      studyClose: baseClose,
      ret1M: forwardRet(21),
      ret3M: forwardRet(63),
      ret6M: forwardRet(126),
      ret12M: forwardRet(252),
      maxGain6M,
      maxDd6M
    };
  }

  function detectCleanStudyBox(bars, analysis) {
    const n = bars.length;
    if (n < 30) return null;
    const vcp = analysis.vcp;

    // 1. Check for a completed Big Base breakout in the last ~160 trading days that already ran +18%+
    let bestCompleted = null;
    const searchEnd = n - 12;
    const searchStart = Math.max(35, n - 260);
    for (let boIdx = searchEnd; boIdx >= searchStart; boIdx--) {
      // Look for a 35-to-120-bar consolidation ending at boIdx - 1
      for (const winLen of [90, 60, 40]) {
        const sIdx = boIdx - winLen;
        if (sIdx < 0) continue;
        const win = bars.slice(sIdx, boIdx);
        const boxHigh = Math.max(...win.map((b) => b.high));
        const boxLow = Math.min(...win.map((b) => b.low));
        const depthPct = ((boxHigh - boxLow) / boxHigh) * 100;
        if (depthPct > 27 || depthPct < 4) continue;

        // Breakout confirmation: boIdx closes above boxHigh and post-breakout peak >= +18%
        if (bars[boIdx].close > boxHigh && bars[boIdx - 1].close <= boxHigh * 1.01) {
          const after = bars.slice(boIdx);
          const postPeak = Math.max(...after.map((b) => b.high));
          const gainPct = ((postPeak - boxHigh) / boxHigh) * 100;
          if (gainPct >= 18) {
            const months = Math.max(1, Math.round(after.length / 21));
            const baseMonths = Math.max(1, Math.round(winLen / 21));
            if (!bestCompleted || gainPct > bestCompleted.gainPct) {
              bestCompleted = {
                mode: "POST_BREAKOUT",
                boxLabel: winLen >= 75 ? "BIG BASE" : "BASE",
                startTime: bars[sIdx].time,
                endTime: bars[boIdx - 1].time,
                boxHigh,
                boxLow,
                breakoutTime: bars[boIdx].time,
                breakoutPrice: boxHigh,
                gainPct,
                months,
                baseMonths,
                baseWeeks: Math.round(winLen / 5),
                depthPct
              };
            }
          }
        }
      }
      if (bestCompleted && bestCompleted.gainPct >= 30) break;
    }

    // Prefer post-breakout box if stock is extended or current base is very young (< 18 days)
    const usePostBreakout =
      bestCompleted &&
      (analysis.indicators.current.ext50Pct > 12 || !vcp.detected || vcp.baseDays < 18);

    const activeBox = usePostBreakout
      ? bestCompleted
      : {
          mode: "ACTIVE_BASE",
          boxLabel: vcp.detected ? "VCP BASE" : vcp.baseDays >= 45 ? "BIG BASE" : "CONSOLIDATION",
          startTime: vcp.baseHighTime || bars[Math.max(0, n - 45)].time,
          endTime: bars[n - 1].time,
          boxHigh: vcp.baseHigh || analysis.indicators.current.high52,
          boxLow: vcp.baseLow || Math.min(...bars.slice(Math.max(0, n - 45)).map((b) => b.low)),
          breakoutTime: bars[n - 1].time,
          breakoutPrice: vcp.pivotPrice || analysis.indicators.current.high52,
          gainPct: null,
          months: null,
          baseMonths: Math.max(1, Math.round((vcp.baseDays || 30) / 21)),
          baseWeeks: vcp.baseWeeks || 6,
          depthPct: vcp.baseDepthPct || 12
        };

    // Build clean 5-step Minervini Mentor Chart Breakdown + Key Numbers + Lessons + Takeaway
    const c = analysis.indicators.current;
    const isPost = activeBox.mode === "POST_BREAKOUT";
    const bc = analysis.baseCount?.label || "Base #1";
    const fp = analysis.footprints || {};
    const vduText = fp.vdu
      ? `VDU spotted on ${fp.vdu.time} (${fp.vdu.volPct}% of 50D avg vol)`
      : `10D vol dry-up at ${vcp.dryUpPct.toFixed(0)}% of 50D avg`;
    const shakeText = fp.shakeout ? ` · Shakeout undercut at ₹${fp.shakeout.price.toFixed(0)} (${fp.shakeout.time})` : "";

    const steps = [
      {
        title: "Stage 2 & Base Count",
        text: analysis.stage.code === 2
          ? `${analysis.stage.name} · ${bc}. Passes ${analysis.passedCount}/8 Trend Template rules (RS ${analysis.rs.rsScore ?? "--"}/99).`
          : `${analysis.stage.name} (${analysis.passedCount}/8 rules). Minervini rule: sit in cash until Stage 2 alignment returns.`
      },
      {
        title: isPost ? "Big Base Launchpad" : "VCP / Volatility Contraction",
        text: vcp.contractions.length >= 2
          ? `${activeBox.baseWeeks}W base (${activeBox.depthPct.toFixed(1)}% depth) with contractions ${vcp.contractions.map((x) => `-${x.depthPct.toFixed(1)}%`).join(" → ")}.`
          : `~${activeBox.baseWeeks} weeks (${activeBox.baseMonths}M) of consolidation between ₹${Math.round(activeBox.boxLow).toLocaleString("en-IN")} – ₹${Math.round(activeBox.boxHigh).toLocaleString("en-IN")}.`
      },
      {
        title: "Volume Footprints (VDU & Demand)",
        text: `${vduText}${shakeText}. ${c.accumDays} accumulation vs ${c.distDays} distribution days (25D).`
      },
      {
        title: isPost ? "Breakout Confirmation" : "Line of Least Resistance (Pivot)",
        text: isPost
          ? `Decisive breakout on ${activeBox.breakoutTime} above ₹${activeBox.breakoutPrice.toFixed(2)} launched the expansion.`
          : `Pivot buy at ₹${activeBox.breakoutPrice.toFixed(2)} (max chase ₹${(activeBox.breakoutPrice * 1.05).toFixed(2)} on ≥ 1.35x vol)${fp.cheatPivot ? ` · Cheat level ₹${fp.cheatPivot.toFixed(2)}` : ""}.`
      },
      {
        title: isPost ? "Trend Expansion & Trailing" : "Risk-First Execution",
        text: isPost
          ? `Rallied +${activeBox.gainPct.toFixed(0)}% in ~${activeBox.months} month${activeBox.months > 1 ? "s" : ""}. Trail remaining shares along 20-EMA (₹${c.ema20?.toFixed(0) ?? "--"}) / 50-SMA (₹${c.sma50?.toFixed(0) ?? "--"}).`
          : `Hard stop at ₹${analysis.buySell.sell.hardStop.toFixed(2)} (-${analysis.buySell.sell.hardStopPct.toFixed(1)}%), breakeven at +10%, 2R target ₹${analysis.mentor.tradePlan.target2R.toFixed(2)}.`
      }
    ];

    const keyNumbers = isPost
      ? {
          baseRange: `₹${Math.round(activeBox.boxLow).toLocaleString("en-IN")} – ₹${Math.round(activeBox.boxHigh).toLocaleString("en-IN")}`,
          midLabel: "Breakout Date",
          midValue: activeBox.breakoutTime,
          rightLabel: "Gain",
          rightValue: `+${activeBox.gainPct.toFixed(0)}%`,
          rightSub: `(in ${activeBox.months} Month${activeBox.months > 1 ? "s" : ""})`
        }
      : {
          baseRange: `₹${Math.round(activeBox.boxLow).toLocaleString("en-IN")} – ₹${Math.round(activeBox.boxHigh).toLocaleString("en-IN")}`,
          midLabel: "Pivot Buy",
          midValue: `₹${activeBox.breakoutPrice.toFixed(2)}`,
          rightLabel: "Hard Stop",
          rightValue: `-${analysis.buySell.sell.hardStopPct.toFixed(1)}%`,
          rightSub: `(₹${analysis.buySell.sell.hardStop.toFixed(0)})`
        };

    const lessons = isPost
      ? [
          "Large bases can lead to powerful, high-quality moves.",
          "Focus on supply–demand behavior, not just breakouts.",
          "Patience during consolidation often gets rewarded with the biggest moves."
        ]
      : analysis.buySell.minerviniQualified
      ? [
          "Only trade Stage 2 leaders outperforming Nifty 50 (RS ≥ 70).",
          "Wait for tight right-side contractions and volume dry-up before entry.",
          "Keep risk capped under 5–8% right below the tightest contraction low."
        ]
      : [
          "Never buy stocks below a falling 200-SMA hoping they look cheap.",
          "Wait for moving averages to stack (50 > 150 > 200) in Stage 2.",
          "Preserve capital in cash until a proper base & pivot form."
        ];

    const takeaway = isPost
      ? `Identify, wait and trade high-quality base breakouts in strong stocks to catch +${activeBox.gainPct.toFixed(0)}% trends early.`
      : analysis.buySell.minerviniQualified
      ? `Stalk the ₹${activeBox.breakoutPrice.toFixed(2)} pivot with a strict ₹${analysis.buySell.sell.hardStop.toFixed(2)} stop — let price prove demand first.`
      : `Stay disciplined in cash — wait for ${analysis.symbol.replace(".NS", "")} to reclaim Stage 2 before risking capital.`;

    return {
      ...activeBox,
      bannerStat: isPost
        ? `+${activeBox.gainPct.toFixed(0)}% IN ${activeBox.months} MONTH${activeBox.months > 1 ? "S" : ""}`
        : analysis.buySell.actionSignal,
      steps,
      keyNumbers,
      lessons,
      takeaway
    };
  }

  // v183 Pattern (ek best) correct: pehle Flag 44% stock par chipak jata tha
  // (+22% / 36 din bhi "Bull Flag"), Cup purana wala pakad leta tha, aur
  // Weekly chart par Daily pattern banta tha. Ab har pattern ko score milta
  // hai, sirf sabse saaf + taza ek hi primary banta hai, Daily/Weekly ke
  // hisaab alag hain. Saaf pattern na ho toh kuch nahi dikhega — galat naam
  // se khali behtar hai.
  function detectChartPatterns(bars, studyBox, opts) {
    const n = Array.isArray(bars) ? bars.length : 0;
    const weekly = opts && opts.timeframe === "W";
    const result = {
      cupHandle: null,
      flagPattern: null,
      doubleBottom: null,
      ascendingTriangle: null,
      insideBar: null,
      trendlines: { support: null, resistance: null },
      primaryPatternName: null,
      primaryType: null,
      primaryScore: 0,
      timeframe: weekly ? "W" : "D"
    };
    if (n < (weekly ? 30 : 45)) return result;
    const last = bars[n - 1];
    const candidates = [];
    const avgVol = (arr) => {
      const v = arr.map((b) => Number(b.volume) || 0).filter((x) => x > 0);
      return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0;
    };

    // 1) Bull Flag / High Tight Flag: tez pole, phir chhota tight aaram.
    //    Dheere-dheere 36 din me +22% flagpole nahi hota.
    {
      const poleMaxBars = weekly ? 8 : 15;
      const flagMin = weekly ? 3 : 4;
      const flagMax = weekly ? 10 : 20;
      let best = null;
      for (let peakIdx = n - 1 - flagMin; peakIdx >= Math.max(poleMaxBars, n - 1 - flagMax); peakIdx--) {
        const flagLen = n - 1 - peakIdx;
        const poleHigh = bars[peakIdx].high;
        const flagSlice = bars.slice(peakIdx);
        if (Math.max(...flagSlice.map((b) => b.high)) > poleHigh * 1.015) continue;
        let poleLowIdx = peakIdx;
        for (let i = Math.max(0, peakIdx - poleMaxBars); i < peakIdx; i++) {
          if (bars[i].low < bars[poleLowIdx].low) poleLowIdx = i;
        }
        const poleLow = bars[poleLowIdx].low;
        const poleDays = peakIdx - poleLowIdx;
        if (poleDays < 2 || poleLow <= 0) continue;
        const poleGainPct = ((poleHigh - poleLow) / poleLow) * 100;
        const isHighTight = poleGainPct >= 90;
        if (!isHighTight && poleGainPct < (weekly ? 32 : 25)) continue;
        const flagLow = Math.min(...flagSlice.map((b) => b.low));
        const flagDepthPct = ((poleHigh - flagLow) / poleHigh) * 100;
        const maxDepth = isHighTight ? 25 : 15;
        if (flagDepthPct < 1.5 || flagDepthPct > maxDepth) continue;
        if (flagDepthPct > poleGainPct * 0.45) continue; // aaram pole se bada nahi
        // Price abhi flag ke andar / top ke paas ho, toota hua flag nahi.
        if (last.close < flagLow * 0.99 || last.close > poleHigh * 1.03) continue;
        if (last.close < poleHigh * 0.86) continue;
        const half = Math.max(2, Math.floor(flagSlice.length / 2));
        const upperEnd = Math.max(...flagSlice.slice(half).map((b) => b.high));
        const lowerStart = Math.min(...flagSlice.slice(0, half).map((b) => b.low));
        const lowerEnd = Math.min(...flagSlice.slice(half).map((b) => b.low));
        const poleVol = avgVol(bars.slice(poleLowIdx, peakIdx + 1));
        const flagVol = avgVol(flagSlice.slice(1));
        const volDry = poleVol > 0 && flagVol > 0 && flagVol < poleVol * 0.85;
        const score = Math.min(40, poleGainPct * 0.35) + (maxDepth - flagDepthPct) * 1.6
          + (volDry ? 12 : 0) + Math.max(0, 14 - flagLen) + (isHighTight ? 18 : 0);
        if (!best || score > best.score) {
          best = {
            score, isHighTight,
            poleStartTime: bars[poleLowIdx].time, poleStartPrice: poleLow,
            polePeakTime: bars[peakIdx].time, polePeakPrice: poleHigh,
            poleGainPct, poleDays,
            flagEndTime: last.time,
            upperStartPrice: poleHigh, upperEndPrice: upperEnd,
            lowerStartPrice: lowerStart, lowerEndPrice: lowerEnd,
            flagDepthPct
          };
        }
      }
      if (best) {
        result.flagPattern = best;
        candidates.push({ type: "flag", name: best.isHighTight ? "HIGH TIGHT FLAG" : "BULL FLAG", score: best.score });
      }
    }

    // 2) Cup & Handle: saare window score karo, sabse lamba purana nahi.
    //    Right lip taza ho, handle chhota/tight, price rim ke paas ho.
    {
      const windows = weekly ? [65, 50, 38, 28] : [150, 115, 85, 60];
      const handleMax = weekly ? 8 : 16;
      const rightLipMaxAge = weekly ? 10 : 22;
      let best = null;
      for (const winLen of windows) {
        const sIdx = Math.max(0, n - winLen);
        const slice = bars.slice(sIdx);
        const len = slice.length;
        if (len < (weekly ? 24 : 40)) continue;
        const leftEnd = Math.floor(len * 0.4);
        let leftIdx = 0;
        for (let i = 1; i < leftEnd; i++) if (slice[i].high > slice[leftIdx].high) leftIdx = i;
        const leftPrice = slice[leftIdx].high;
        let botIdx = -1, botPrice = Infinity;
        for (let i = leftIdx + (weekly ? 4 : 8); i < len - 5; i++) {
          if (slice[i].low < botPrice) { botPrice = slice[i].low; botIdx = i; }
        }
        if (botIdx < 0) continue;
        const cupDepthPct = ((leftPrice - botPrice) / leftPrice) * 100;
        if (cupDepthPct < 12 || cupDepthPct > 35) continue;
        let rightIdx = -1, rightPrice = -Infinity;
        for (let i = botIdx + (weekly ? 3 : 6); i < len - 2; i++) {
          if (slice[i].high > rightPrice) { rightPrice = slice[i].high; rightIdx = i; }
        }
        if (rightIdx < 0) continue;
        if (len - 1 - rightIdx > rightLipMaxAge) continue; // purana cup nahi
        if (Math.abs(rightPrice - leftPrice) / leftPrice > 0.06) continue; // dono lip barabar
        const handleBars = slice.slice(rightIdx);
        if (handleBars.length < 3 || handleBars.length > handleMax) continue;
        const handleLow = Math.min(...handleBars.map((b) => b.low));
        const handleDepthPct = ((rightPrice - handleLow) / rightPrice) * 100;
        const cupMid = botPrice + (rightPrice - botPrice) * 0.5;
        if (handleDepthPct < 1.5 || handleDepthPct > 12 || handleLow < cupMid) continue;
        const rimPrice = Math.max(leftPrice, rightPrice);
        if (last.close < rimPrice * 0.90 || last.close > rimPrice * 1.05) continue;
        // Cup gol ho, V nahi: bottom ke aas-paas kuch bar neeche rahe hon.
        const nearBottom = slice.filter((b) => b.low <= botPrice * 1.05).length;
        if (nearBottom < (weekly ? 2 : 4)) continue;
        const score = 34 + (12 - handleDepthPct) * 1.8 + Math.min(14, nearBottom)
          + Math.max(0, 16 - Math.abs(cupDepthPct - 22)) - (len - 1 - rightIdx) * 0.7;
        if (!best || score > best.score) {
          best = {
            score,
            leftLipTime: slice[leftIdx].time, leftLipPrice: leftPrice,
            bottomTime: slice[botIdx].time, bottomPrice: botPrice,
            rightLipTime: slice[rightIdx].time, rightLipPrice: rightPrice,
            handleEndTime: last.time, handleLow,
            cupDepthPct, handleDepthPct, rimPrice
          };
        }
      }
      if (best) {
        result.cupHandle = best;
        candidates.push({ type: "cup", name: "CUP & HANDLE", score: best.score });
      }
    }

    // 3) Double Bottom: dusra low taza ho aur price wahan se utha ho.
    //    Girte hue last low ko Double Bottom nahi bolenge.
    {
      const look = weekly ? 55 : 120;
      const start = Math.max(0, n - look);
      const minSep = weekly ? 5 : 10;
      let best = null;
      for (let low2 = n - 3; low2 >= Math.max(start + minSep * 2, n - (weekly ? 14 : 32)); low2--) {
        if (bars[low2].low > bars[low2 - 1].low || bars[low2].low > bars[low2 + 1].low) continue;
        let peak = -1;
        for (let i = low2 - minSep; i >= start + minSep; i--) {
          if (peak < 0 || bars[i].high > bars[peak].high) peak = i;
        }
        if (peak < 0) continue;
        let low1 = -1;
        for (let i = peak - minSep; i >= start; i--) {
          if (low1 < 0 || bars[i].low < bars[low1].low) low1 = i;
        }
        if (low1 < 0) continue;
        const l1 = bars[low1].low, l2 = bars[low2].low, pk = bars[peak].high;
        if (Math.abs(l1 - l2) / l1 > 0.03) continue;
        if (pk < Math.max(l1, l2) * 1.08) continue;
        if (last.close < l2 * 1.03 || last.close < pk * 0.90 || last.close > pk * 1.08) continue; // breakout bahut aage nikal gaya toh purana pattern nahi
        const score = 30 + Math.min(18, ((pk - l2) / l2) * 100 * 0.7) - Math.abs(l1 - l2) / l1 * 220;
        if (!best || score > best.score) {
          best = {
            score,
            low1Time: bars[low1].time, low1Price: l1,
            peakTime: bars[peak].time, peakPrice: pk,
            low2Time: bars[low2].time, low2Price: l2
          };
        }
      }
      if (best) {
        result.doubleBottom = best;
        candidates.push({ type: "doubleBottom", name: "DOUBLE BOTTOM", score: best.score });
      }
    }

    // 4) Ascending Triangle: flat resistance par 2+ touch, lows upar uthte,
    //    price resistance ke paas. Poori 60-bar chaudi drawing nahi.
    {
      const look = weekly ? 26 : 55;
      const start = Math.max(0, n - look);
      const slice = bars.slice(start);
      if (slice.length >= (weekly ? 14 : 28)) {
        const resistance = Math.max(...slice.map((b) => b.high));
        const touchIdx = [];
        slice.forEach((b, i) => { if (b.high >= resistance * 0.985) touchIdx.push(i); });
        const third = Math.floor(slice.length / 3);
        const firstLow = Math.min(...slice.slice(0, third).map((b) => b.low));
        const midLow = Math.min(...slice.slice(third, third * 2).map((b) => b.low));
        const lastLow = Math.min(...slice.slice(-third).map((b) => b.low));
        const separated = touchIdx.length >= 2 && touchIdx[touchIdx.length - 1] - touchIdx[0] >= (weekly ? 5 : 10) && touchIdx[0] <= slice.length * 0.6; // resistance purana flat ho, seedhi daud triangle nahi
        if (separated && midLow > firstLow * 1.01 && lastLow > midLow * 1.005
          && lastLow > firstLow * 1.04 && last.close > resistance * 0.94
          && last.close <= resistance * 1.03) {
          const score = 32 + Math.min(16, ((lastLow - firstLow) / firstLow) * 100)
            + Math.min(10, touchIdx.length * 2);
          result.ascendingTriangle = {
            score,
            startTime: slice[0].time, endTime: last.time,
            resistance, firstLow, lastLow
          };
          candidates.push({ type: "ascendingTriangle", name: "ASCENDING TRIANGLE", score });
        }
      }
    }

    // 5) Inside Bar: sabse chhota, sirf taza wala, sirf tab jab bada
    //    pattern na ho (score sabse kam rakha hai).
    {
      for (let i = n - 1; i >= Math.max(1, n - 2); i--) {
        if (bars[i].high <= bars[i - 1].high && bars[i].low >= bars[i - 1].low
          && bars[i].high - bars[i].low < (bars[i - 1].high - bars[i - 1].low) * 0.65
          && (bars[i - 1].high - bars[i - 1].low) / bars[i - 1].close < 0.06) { // badi breakout candle ke andar wala inside bar nahi
          result.insideBar = { score: 12, time: bars[i].time, high: bars[i].high, low: bars[i].low };
          candidates.push({ type: "insideBar", name: "INSIDE BAR", score: 12 });
          break;
        }
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    if (candidates.length) {
      result.primaryType = candidates[0].type;
      result.primaryPatternName = candidates[0].name;
      result.primaryScore = Math.round(candidates[0].score);
    }

    // Trendlines waisi hi (drawing safe).
    const tlStart = Math.max(0, n - (weekly ? 60 : 150));
    const tlBars = bars.slice(tlStart);
    const tlLen = tlBars.length;
    if (tlLen >= 30) {
      const split = Math.floor(tlLen * 0.5);
      let l1Idx = 0, h1Idx = 0, l2Idx = split, h2Idx = split;
      for (let i = 1; i < split; i++) {
        if (tlBars[i].low < tlBars[l1Idx].low) l1Idx = i;
        if (tlBars[i].high > tlBars[h1Idx].high) h1Idx = i;
      }
      for (let i = split + 1; i < tlLen - 2; i++) {
        if (tlBars[i].low < tlBars[l2Idx].low) l2Idx = i;
        if (tlBars[i].high > tlBars[h2Idx].high) h2Idx = i;
      }
      if (l2Idx - l1Idx >= 12 && tlBars[l2Idx].low > tlBars[l1Idx].low * 1.01) {
        result.trendlines.support = { t1: tlBars[l1Idx].time, p1: tlBars[l1Idx].low, t2: tlBars[l2Idx].time, p2: tlBars[l2Idx].low };
      }
      if (h2Idx - h1Idx >= 12) {
        result.trendlines.resistance = { t1: tlBars[h1Idx].time, p1: tlBars[h1Idx].high, t2: tlBars[h2Idx].time, p2: tlBars[h2Idx].high };
      }
    }
    return result;
  }


  function computeNiftyRegime(niftyBars) {
    if (!niftyBars || niftyBars.length < 220) {
      return { status: "NIFTY 50: LOADING", tone: "info", detail: "" };
    }
    const closes = niftyBars.map((b) => b.close);
    const s50 = sma(closes, 50);
    const s200 = sma(closes, 200);
    const n = niftyBars.length;
    const c = closes[n - 1];
    const c50 = s50[n - 1];
    const c200 = s200[n - 1];
    const c200Prev = s200[n - 21];
    if (c > c50 && c50 > c200 && c200 > c200Prev) {
      return { status: "NIFTY 50: STAGE 2 (RISK ON)", tone: "success", detail: `Nifty ₹${c.toFixed(0)} > 50-SMA & rising 200-SMA` };
    }
    if (c > c200) {
      const why = c <= c50 ? `Nifty below 50-SMA (${c50.toFixed(0)})` : c50 <= c200 ? "50-SMA below 200-SMA" : "200-SMA not rising yet";
      return { status: "NIFTY 50: PULLBACK / SELECTIVE", tone: "warning", detail: `${why} — demand A+ VCPs only` };
    }
    return { status: "NIFTY 50: CORRECTION (DEFENSIVE)", tone: "danger", detail: `Nifty below 200-SMA (${c200.toFixed(0)}) — keep cash high` };
  }

  global.MinerviniEngine = {
    parseYahooChart,
    toWeeklyBars,
    analyzeMinervini,
    computeHistoricalMarkers,
    computeStudyOutcome,
    detectCleanStudyBox,
    detectChartPatterns,
    computeNiftyRegime
  };
})(window);
