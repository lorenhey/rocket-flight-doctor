/**
 * Rocket Flight Doctor (RFD) Canvas 2D Plotter
 * Synchronized 3-tier flight telemetry strip-chart and Actual-vs-Simulation residuals plot.
 * Dedicated to the public domain under CC0 1.0 Universal.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RFDPlotter = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PAD_L = 78;
  const PAD_R = 24;

  function getPalette(isDark) {
    if (isDark) {
      return {
        bg: '#000000',
        frame: '#666666',
        grid: '#222222',
        zero: '#666666',
        text: '#ffffff',
        muted: '#b8b8b8',
        baro: '#66aaff',
        gps: '#66cccc',
        vel: '#66cc77',
        acc: '#ff6666',
        sim: '#aaaaaa',
        mach: '#999999',
        eventLine: '#777777',
        eventBg: '#000000',
        eventBorder: '#cccccc',
        crosshair: '#ffffff',
        residualPos: '#66aaff',
        residualVel: '#66cc77',
        divLine: '#ff6666'
      };
    }
    return {
      bg: '#ffffff',
      frame: '#222222',
      grid: '#e4e4e4',
      zero: '#888888',
      text: '#000000',
      muted: '#444444',
      baro: '#003399',
      gps: '#007788',
      vel: '#006633',
      acc: '#aa0000',
      sim: '#555555',
      mach: '#666666',
      eventLine: '#777777',
      eventBg: '#ffffff',
      eventBorder: '#222222',
      crosshair: '#000000',
      residualPos: '#003399',
      residualVel: '#006633',
      divLine: '#aa0000'
    };
  }

  function setupCanvas(canvas, fallbackH) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(320, Math.round(rect.width || canvas.clientWidth || 920));
    const height = Math.max(200, Math.round(rect.height || canvas.clientHeight || fallbackH));

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, width, height };
  }

  function niceStep(range, targetTicks) {
    if (!isFinite(range) || range <= 0) return 1;
    const rough = range / Math.max(2, targetTicks);
    const mag = Math.pow(10, Math.floor(Math.log10(rough)));
    const norm = rough / mag;
    let nice;
    if (norm <= 1.2) nice = 1;
    else if (norm <= 2.5) nice = 2;
    else if (norm <= 5.5) nice = 5;
    else nice = 10;
    return nice * mag;
  }

  function computeTicks(minVal, maxVal, targetTicks) {
    const step = niceStep(maxVal - minVal, targetTicks);
    const start = Math.ceil(minVal / step) * step;
    const ticks = [];
    for (let v = start; v <= maxVal + step * 1e-6; v += step) {
      const cleaned = Math.abs(v) < step * 1e-6 ? 0 : Math.round(v * 1000) / 1000;
      ticks.push(cleaned);
    }
    return ticks;
  }

  function interp1d(xs, ys, x) {
    if (!xs || !ys || xs.length === 0) return null;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[xs.length - 1]) return ys[xs.length - 1];
    let lo = 0;
    let hi = xs.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
    const span = xs[hi] - xs[lo];
    if (span === 0) return ys[lo];
    return ys[lo] + ((x - xs[lo]) / span) * (ys[hi] - ys[lo]);
  }

  function shortEventLabel(ev, compact) {
    if (compact) {
      switch (ev.type) {
        case 'LIFTOFF': return 'LO';
        case 'BURNOUT': return 'BO';
        case 'APOGEE': return 'APO';
        case 'DEPLOYMENT_DROGUE': return 'DRG';
        case 'DEPLOYMENT_MAIN': return 'MAIN';
        case 'LANDING': return 'TD';
        default: return ev.name.slice(0, 4).toUpperCase();
      }
    }
    switch (ev.type) {
      case 'LIFTOFF': return 'Liftoff';
      case 'BURNOUT': return 'Burnout';
      case 'APOGEE': return 'Apogee';
      case 'DEPLOYMENT_DROGUE': return 'Drogue';
      case 'DEPLOYMENT_MAIN': return 'Main';
      case 'LANDING': return 'Touchdown';
      default: return ev.name;
    }
  }

  function getTimeBounds(flight) {
    const times = flight && flight.actual ? flight.actual.time_s : [];
    if (!times || times.length === 0) return { tMin: 0, tMax: 1, padL: PAD_L, padR: PAD_R };
    return {
      tMin: times[0],
      tMax: times[times.length - 1],
      padL: PAD_L,
      padR: PAD_R
    };
  }

  /**
   * 1. SYNCHRONIZED 3-TIER TELEMETRY STRIP-CHART
   */
  function drawTelemetryTimeline(canvas, flight, autopsy, opts) {
    if (!canvas || !flight || !flight.actual) return null;
    const options = Object.assign({
      isDark: false,
      hoverTime: null,
      showBaro: true,
      showGps: true,
      showSim: true,
      showEvents: true,
      showMach: true
    }, opts || {});

    const pal = getPalette(options.isDark);
    const { ctx, width, height } = setupCanvas(canvas, 520);

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, width, height);

    const act = flight.actual;
    const sim = flight.sim;
    const times = act.time_s;
    const altBaro = act.altitude_baro_m || [];
    const altGps = act.altitude_gps_m || [];
    const vel = act.velocity_z_m_s || [];
    const acc = act.accel_z_m_s2 || [];
    const simAlt = sim ? (sim.altitude_m || sim.altitude_baro_m || null) : null;
    const simVel = sim ? (sim.velocity_z_m_s || null) : null;

    if (!times || times.length < 2) return null;

    const tMin = times[0];
    const tMax = times[times.length - 1];
    const tRange = tMax - tMin || 1;

    const padT = 56; // Room for staggered event markers + panel title
    const padB = 34; // Room for time axis labels
    const gap = 26;
    const plotW = width - PAD_L - PAD_R;
    const availH = height - padT - padB - gap * 2;

    const hAlt = Math.round(availH * 0.42);
    const hVel = Math.round(availH * 0.30);
    const hAcc = availH - hAlt - hVel;

    const yAltTop = padT;
    const yVelTop = yAltTop + hAlt + gap;
    const yAccTop = yVelTop + hVel + gap;

    // Determine Y ranges including simulation when visible
    let maxAltRaw = Math.max(50, ...altBaro);
    if (options.showSim && simAlt) maxAltRaw = Math.max(maxAltRaw, ...simAlt);
    if (options.showGps && altGps.length) maxAltRaw = Math.max(maxAltRaw, ...altGps);
    const maxAltVal = Math.ceil((maxAltRaw * 1.08) / 10) * 10;

    let maxVelRaw = Math.max(20, ...vel);
    let minVelRaw = Math.min(-10, ...vel);
    if (options.showSim && simVel) {
      maxVelRaw = Math.max(maxVelRaw, ...simVel);
      minVelRaw = Math.min(minVelRaw, ...simVel);
    }
    const velPad = Math.max(10, (maxVelRaw - minVelRaw) * 0.1);
    const maxVelVal = maxVelRaw + velPad;
    const minVelVal = minVelRaw - velPad;

    let maxAccRaw = Math.max(20, ...acc);
    let minAccRaw = Math.min(-15, ...acc);
    const accPad = Math.max(10, (maxAccRaw - minAccRaw) * 0.12);
    const maxAccVal = maxAccRaw + accPad;
    const minAccVal = minAccRaw - accPad;

    const xToPx = t => PAD_L + ((t - tMin) / tRange) * plotW;
    const altToPx = a => yAltTop + hAlt - (a / maxAltVal) * hAlt;
    const velToPx = v => yVelTop + hVel - ((v - minVelVal) / (maxVelVal - minVelVal || 1)) * hVel;
    const accToPx = a => yAccTop + hAcc - ((a - minAccVal) / (maxAccVal - minAccVal || 1)) * hAcc;

    // Helper: draw one subplot frame, grid, and ticks
    function drawPanelChrome(yTop, hPanel, title, ticks, valToPx, zeroVal, unitSuffix) {
      // Horizontal grid lines
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.font = '11px "Liberation Mono", "DejaVu Sans Mono", "Courier New", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      ticks.forEach(val => {
        const y = valToPx(val);
        if (y < yTop + 4 || y > yTop + hPanel - 4) return;
        ctx.beginPath();
        ctx.moveTo(PAD_L, y);
        ctx.lineTo(PAD_L + plotW, y);
        ctx.stroke();

        ctx.fillStyle = pal.muted;
        ctx.fillText(unitSuffix ? `${val} ${unitSuffix}` : `${val}`, PAD_L - 8, y);
      });

      // Zero reference line if inside range
      if (zeroVal !== null) {
        const y0 = valToPx(zeroVal);
        if (y0 > yTop + 2 && y0 < yTop + hPanel - 2) {
          ctx.strokeStyle = pal.zero;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(PAD_L, y0);
          ctx.lineTo(PAD_L + plotW, y0);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // Panel outer border
      ctx.strokeStyle = pal.frame;
      ctx.lineWidth = 1;
      ctx.strokeRect(PAD_L, yTop, plotW, hPanel);

      // Panel label above top-left corner (outside data curve)
      ctx.fillStyle = pal.text;
      ctx.font = 'bold 11px "Helvetica Neue", Helvetica, Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(title, PAD_L, yTop - 4);
    }

    // Vertical time grid lines
    const timeTicks = computeTicks(tMin, tMax, Math.min(10, Math.floor(plotW / 85)));
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    timeTicks.forEach(t => {
      const x = xToPx(t);
      if (x <= PAD_L + 1 || x >= PAD_L + plotW - 1) return;
      [
        [yAltTop, hAlt],
        [yVelTop, hVel],
        [yAccTop, hAcc]
      ].forEach(([yt, hp]) => {
        ctx.beginPath();
        ctx.moveTo(x, yt);
        ctx.lineTo(x, yt + hp);
        ctx.stroke();
      });
    });

    drawPanelChrome(yAltTop, hAlt, 'ALTITUDE AGL [m]', computeTicks(0, maxAltVal, 4), altToPx, null, '');
    drawPanelChrome(yVelTop, hVel, 'VERTICAL VELOCITY [m/s]', computeTicks(minVelVal, maxVelVal, 4), velToPx, 0, '');
    drawPanelChrome(yAccTop, hAcc, 'AXIAL ACCELERATION IMU-Z [m/s²]', computeTicks(minAccVal, maxAccVal, 4), accToPx, 0, '');

    // Mach 1 line in velocity panel
    if (options.showMach && maxVelVal >= 290) {
      const yMach = velToPx(340.3);
      if (yMach > yVelTop + 6 && yMach < yVelTop + hVel - 6) {
        ctx.strokeStyle = pal.mach;
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 3, 2, 3]);
        ctx.beginPath();
        ctx.moveTo(PAD_L, yMach);
        ctx.lineTo(PAD_L + plotW, yMach);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = pal.muted;
        ctx.font = '10px "Liberation Mono", "DejaVu Sans Mono", "Courier New", monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText('Mach 1 (340 m/s)', PAD_L + plotW - 6, yMach - 3);
      }
    }

    // Helper to plot clipped polyline
    function plotSeries(xs, ys, yFn, yTop, hPanel, color, lineWidth, dash) {
      if (!xs || !ys || xs.length < 2) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(PAD_L + 0.5, yTop + 0.5, plotW - 1, hPanel - 1);
      ctx.clip();

      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.setLineDash(dash || []);
      ctx.beginPath();
      for (let i = 0; i < xs.length; i++) {
        const x = xToPx(xs[i]);
        const y = yFn(ys[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Simulation reference curves
    if (options.showSim && sim && sim.time_s) {
      if (simAlt) plotSeries(sim.time_s, simAlt, altToPx, yAltTop, hAlt, pal.sim, 1.4, [5, 4]);
      if (simVel) plotSeries(sim.time_s, simVel, velToPx, yVelTop, hVel, pal.sim, 1.4, [5, 4]);
    }

    // Actual curves
    if (options.showGps && altGps.length === times.length && altGps.some(v => v > 0)) {
      plotSeries(times, altGps, altToPx, yAltTop, hAlt, pal.gps, 1.3, [2, 3]);
    }
    if (options.showBaro) {
      plotSeries(times, altBaro, altToPx, yAltTop, hAlt, pal.baro, 1.8, []);
    }
    plotSeries(times, vel, velToPx, yVelTop, hVel, pal.vel, 1.7, []);
    plotSeries(times, acc, accToPx, yAccTop, hAcc, pal.acc, 1.5, []);

    // Event vertical lines & collision-free top tags
    if (options.showEvents && autopsy && autopsy.events) {
      ctx.font = '10px "Liberation Mono", "DejaVu Sans Mono", "Courier New", monospace';
      const rowRightEdge = [-Infinity, -Infinity];

      autopsy.events.forEach(ev => {
        const ex = xToPx(ev.time_s);
        if (ex < PAD_L || ex > PAD_L + plotW) return;

        // Vertical guide across all 3 panels
        ctx.strokeStyle = pal.eventLine;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        [
          [yAltTop, hAlt],
          [yVelTop, hVel],
          [yAccTop, hAcc]
        ].forEach(([yt, hp]) => {
          ctx.beginPath();
          ctx.moveTo(ex, yt);
          ctx.lineTo(ex, yt + hp);
          ctx.stroke();
        });
        ctx.setLineDash([]);

        // Stagger label across 2 rows to prevent horizontal overlap
        const compact = width < 560;
        const label = compact
          ? `${shortEventLabel(ev, true)} ${ev.time_s.toFixed(0)}s`
          : `${shortEventLabel(ev, false)} ${ev.time_s.toFixed(1)}s`;
        const tw = ctx.measureText(label).width;
        const boxW = tw + 8;
        const boxH = 15;
        let bx = Math.max(PAD_L, Math.min(PAD_L + plotW - boxW, ex - boxW / 2));

        let row = 0;
        if (bx < rowRightEdge[0] + 4) {
          if (bx >= rowRightEdge[1] + 4) {
            row = 1;
          } else {
            // Shift right slightly on row with smaller right edge
            row = rowRightEdge[0] <= rowRightEdge[1] ? 0 : 1;
            bx = Math.min(PAD_L + plotW - boxW, rowRightEdge[row] + 4);
          }
        }
        rowRightEdge[row] = bx + boxW;

        const by = row === 0 ? 4 : 21;
        ctx.fillStyle = pal.eventBg;
        ctx.strokeStyle = pal.eventBorder;
        ctx.lineWidth = 1;
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeRect(bx, by, boxW, boxH);

        ctx.fillStyle = pal.text;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx + 4, by + boxH / 2 + 0.5);
      });
    }

    // Time axis labels below acceleration panel
    ctx.fillStyle = pal.muted;
    ctx.font = '11px "Liberation Mono", "DejaVu Sans Mono", "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    timeTicks.forEach(t => {
      const x = xToPx(t);
      if (x < PAD_L - 4 || x > PAD_L + plotW + 4) return;
      ctx.fillText(`${t} s`, x, yAccTop + hAcc + 6);
    });
    ctx.fillStyle = pal.text;
    ctx.font = 'bold 11px "Helvetica Neue", Helvetica, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('TIME SINCE LIFTOFF [s]', PAD_L + plotW, yAccTop + hAcc + 20);

    // Interactive synchronized crosshair (returns sample for external readout strip)
    let cursorSample = null;
    if (options.hoverTime !== null && options.hoverTime >= tMin && options.hoverTime <= tMax) {
      const hx = xToPx(options.hoverTime);
      ctx.strokeStyle = pal.crosshair;
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      [
        [yAltTop, hAlt],
        [yVelTop, hVel],
        [yAccTop, hAcc]
      ].forEach(([yt, hp]) => {
        ctx.beginPath();
        ctx.moveTo(hx, yt);
        ctx.lineTo(hx, yt + hp);
        ctx.stroke();
      });

      const curAlt = interp1d(times, altBaro, options.hoverTime);
      const curGps = altGps.length === times.length && altGps.some(v => v > 0)
        ? interp1d(times, altGps, options.hoverTime)
        : null;
      const curVel = interp1d(times, vel, options.hoverTime);
      const curAcc = interp1d(times, acc, options.hoverTime);
      const curSimAlt = sim && simAlt ? interp1d(sim.time_s, simAlt, options.hoverTime) : null;
      const curSimVel = sim && simVel ? interp1d(sim.time_s, simVel, options.hoverTime) : null;

      function drawDot(yPx, color) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(hx, yPx, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      if (options.showBaro && curAlt !== null) drawDot(altToPx(curAlt), pal.baro);
      if (curVel !== null) drawDot(velToPx(curVel), pal.vel);
      if (curAcc !== null) drawDot(accToPx(curAcc), pal.acc);

      cursorSample = {
        time_s: options.hoverTime,
        altBaro: curAlt,
        altGps: curGps,
        altSim: curSimAlt,
        dh: curAlt !== null && curSimAlt !== null ? curAlt - curSimAlt : null,
        vel: curVel,
        velSim: curSimVel,
        dv: curVel !== null && curSimVel !== null ? curVel - curSimVel : null,
        acc: curAcc,
        mach: curVel !== null ? Math.abs(curVel) / 340.3 : null
      };
    }

    return cursorSample;
  }

  /**
   * 2. ACTUAL - SIMULATION RESIDUALS PLOT (Δh(t) and Δv(t))
   */
  function drawResidualsPlot(canvas, flight, autopsy, opts) {
    if (!canvas || !flight) return;
    const options = Object.assign({ isDark: false, hoverTime: null }, opts || {});
    const pal = getPalette(options.isDark);
    const { ctx, width, height } = setupCanvas(canvas, 290);

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, width, height);

    const residuals = autopsy ? autopsy.residuals : null;
    if (!residuals || !residuals.time_s || residuals.time_s.length < 2) {
      ctx.strokeStyle = pal.frame;
      ctx.strokeRect(PAD_L, 24, width - PAD_L - PAD_R, height - 54);
      ctx.fillStyle = pal.muted;
      ctx.font = '13px "Helvetica Neue", Helvetica, Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No reference simulation loaded — upload an OpenRocket CSV to inspect Actual − Simulation residuals.', width / 2, height / 2);
      return;
    }

    const times = residuals.time_s;
    const dh = residuals.dh_m;
    const dv = residuals.dv_m_s;
    const tMin = times[0];
    const tMax = times[times.length - 1];
    const tRange = tMax - tMin || 1;

    const padT = 24;
    const padB = 34;
    const gap = 26;
    const plotW = width - PAD_L - PAD_R;
    const availH = height - padT - padB - gap;
    const hTop = Math.round(availH * 0.5);
    const hBot = availH - hTop;
    const y1Top = padT;
    const y2Top = y1Top + hTop + gap;

    const maxAbsDh = Math.max(20, ...dh.map(Math.abs)) * 1.15;
    const maxAbsDv = Math.max(10, ...dv.map(Math.abs)) * 1.15;

    const xToPx = t => PAD_L + ((t - tMin) / tRange) * plotW;
    const dhToPx = v => y1Top + hTop - ((v + maxAbsDh) / (2 * maxAbsDh)) * hTop;
    const dvToPx = v => y2Top + hBot - ((v + maxAbsDv) / (2 * maxAbsDv)) * hBot;

    const timeTicks = computeTicks(tMin, tMax, Math.min(10, Math.floor(plotW / 85)));

    // Vertical grid
    ctx.strokeStyle = pal.grid;
    ctx.lineWidth = 1;
    timeTicks.forEach(t => {
      const x = xToPx(t);
      if (x <= PAD_L + 1 || x >= PAD_L + plotW - 1) return;
      ctx.beginPath();
      ctx.moveTo(x, y1Top);
      ctx.lineTo(x, y1Top + hTop);
      ctx.moveTo(x, y2Top);
      ctx.lineTo(x, y2Top + hBot);
      ctx.stroke();
    });

    function drawResPanel(yTop, hPanel, title, maxAbs, yFn, ys, color) {
      const ticks = computeTicks(-maxAbs, maxAbs, 4);
      ctx.font = '11px "Liberation Mono", "DejaVu Sans Mono", "Courier New", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      ticks.forEach(val => {
        const y = yFn(val);
        if (y < yTop + 4 || y > yTop + hPanel - 4) return;
        ctx.strokeStyle = val === 0 ? pal.zero : pal.grid;
        ctx.setLineDash(val === 0 ? [4, 4] : []);
        ctx.beginPath();
        ctx.moveTo(PAD_L, y);
        ctx.lineTo(PAD_L + plotW, y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = pal.muted;
        ctx.fillText(val > 0 ? `+${val}` : `${val}`, PAD_L - 8, y);
      });

      ctx.strokeStyle = pal.frame;
      ctx.lineWidth = 1;
      ctx.strokeRect(PAD_L, yTop, plotW, hPanel);

      ctx.fillStyle = pal.text;
      ctx.font = 'bold 11px "Helvetica Neue", Helvetica, Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(title, PAD_L, yTop - 4);

      ctx.save();
      ctx.beginPath();
      ctx.rect(PAD_L + 0.5, yTop + 0.5, plotW - 1, hPanel - 1);
      ctx.clip();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      for (let i = 0; i < times.length; i++) {
        const x = xToPx(times[i]);
        const y = yFn(ys[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    drawResPanel(y1Top, hTop, 'ALTITUDE RESIDUAL Δh = h_baro − h_sim [m]', maxAbsDh, dhToPx, dh, pal.residualPos);
    drawResPanel(y2Top, hBot, 'VELOCITY RESIDUAL Δv = v_actual − v_sim [m/s]', maxAbsDv, dvToPx, dv, pal.residualVel);

    // Divergence onset marker
    if (residuals.divergenceTimeS !== null && residuals.divergenceTimeS >= tMin && residuals.divergenceTimeS <= tMax) {
      const dx = xToPx(residuals.divergenceTimeS);
      ctx.strokeStyle = pal.divLine;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(dx, y1Top);
      ctx.lineTo(dx, y1Top + hTop);
      ctx.moveTo(dx, y2Top);
      ctx.lineTo(dx, y2Top + hBot);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = pal.divLine;
      ctx.font = 'bold 10px "Liberation Mono", "DejaVu Sans Mono", "Courier New", monospace';
      ctx.textAlign = dx > PAD_L + plotW - 160 ? 'right' : 'left';
      ctx.textBaseline = 'top';
      const offset = dx > PAD_L + plotW - 160 ? -5 : 5;
      ctx.fillText(`Divergence onset: t = ${residuals.divergenceTimeS.toFixed(1)} s`, dx + offset, y1Top + 5);
    }

    // Hover crosshair
    if (options.hoverTime !== null && options.hoverTime >= tMin && options.hoverTime <= tMax) {
      const hx = xToPx(options.hoverTime);
      ctx.strokeStyle = pal.crosshair;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, y1Top);
      ctx.lineTo(hx, y1Top + hTop);
      ctx.moveTo(hx, y2Top);
      ctx.lineTo(hx, y2Top + hBot);
      ctx.stroke();
    }

    // Time axis
    ctx.fillStyle = pal.muted;
    ctx.font = '11px "Liberation Mono", "DejaVu Sans Mono", "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    timeTicks.forEach(t => {
      const x = xToPx(t);
      if (x < PAD_L - 4 || x > PAD_L + plotW + 4) return;
      ctx.fillText(`${t} s`, x, y2Top + hBot + 6);
    });
  }

  return {
    getTimeBounds,
    drawTelemetryTimeline,
    drawResidualsPlot
  };
});
