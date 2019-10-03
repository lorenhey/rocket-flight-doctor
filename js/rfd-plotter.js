/**
 * Rocket Flight Doctor (RFD) Canvas 2D Plotter & Telemetry Visualizer v2.0.0
 * Multi-Panel Synchronized Flight Telemetry Time-Series, Trajectory & HUD Gauges
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RFDPlotter = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function setupCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = rect.width || canvas.width || 1200;
    const height = rect.height || canvas.height || 420;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    return { ctx, width, height };
  }

  /**
   * 1. SYNCHRONIZED 3-TIER TELEMETRY TIME-SERIES
   */
  function drawTelemetryTimeline(canvas, flight, autopsy, hoverTime = null) {
    if (!canvas || !flight || !flight.actual) return;
    const { ctx, width, height } = setupCanvas(canvas);

    ctx.fillStyle = '#0a0f1d';
    ctx.fillRect(0, 0, width, height);

    const act = flight.actual;
    const sim = flight.sim;
    const times = act.time_s;
    const altBaro = act.altitude_baro_m;
    const altGps = act.altitude_gps_m || [];
    const vel = act.velocity_z_m_s || [];
    const acc = act.accel_z_m_s2 || [];

    if (!times || times.length === 0) return;

    const tMin = times[0];
    const tMax = times[times.length - 1];
    const tRange = tMax - tMin || 1;

    // Subplot heights: Top = Altitude (42%), Middle = Velocity (30%), Bottom = Acceleration (28%)
    const padL = 65;
    const padR = 30;
    const padT = 25;
    const padB = 30;
    const plotW = width - padL - padR;

    const hAlt = (height - padT - padB) * 0.44;
    const hVel = (height - padT - padB) * 0.28;
    const hAcc = (height - padT - padB) * 0.28;

    const yAltTop = padT;
    const yVelTop = yAltTop + hAlt + 12;
    const yAccTop = yVelTop + hVel + 12;

    // Ranges
    const maxAltVal = Math.max(100, Math.max(...altBaro) * 1.1);
    const maxVelVal = Math.max(50, Math.max(...vel) * 1.15);
    const minVelVal = Math.min(-20, Math.min(...vel) * 1.15);
    const vRange = maxVelVal - minVelVal || 1;

    const maxAccVal = Math.max(30, Math.max(...acc) * 1.15);
    const minAccVal = Math.min(-30, Math.min(...acc) * 1.15);
    const aRange = maxAccVal - minAccVal || 1;

    function xToPx(t) {
      return padL + ((t - tMin) / tRange) * plotW;
    }
    function altToPx(a) {
      return yAltTop + hAlt - (a / maxAltVal) * hAlt;
    }
    function velToPx(v) {
      return yVelTop + hVel - ((v - minVelVal) / vRange) * hVel;
    }
    function accToPx(a) {
      return yAccTop + hAcc - ((a - minAccVal) / aRange) * hAcc;
    }

    // Grid lines & Zero lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;

    // Horizontal grid & Labels
    // Altitude Grid
    [0, maxAltVal * 0.5, maxAltVal].forEach(a => {
      const y = altToPx(a);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${a.toFixed(0)}m`, padL - 8, y + 3);
    });

    // Velocity Zero Line & Grid
    const yVelZero = velToPx(0);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(padL, yVelZero);
    ctx.lineTo(padL + plotW, yVelZero);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#64748b';
    ctx.font = '10px monospace';
    ctx.textAlign = 'right';
    ctx.fillText('0 m/s', padL - 8, yVelZero + 3);
    ctx.fillText(`${maxVelVal.toFixed(0)}`, padL - 8, velToPx(maxVelVal) + 3);
    ctx.fillText(`${minVelVal.toFixed(0)}`, padL - 8, velToPx(minVelVal) + 3);

    // Mach 1 Reference Line (approx 340 m/s)
    if (maxVelVal >= 280) {
      const yMach1 = velToPx(340);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.4)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(padL, yMach1);
      ctx.lineTo(padL + plotW, yMach1);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#f59e0b';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'left';
      ctx.fillText('Mach 1 (340 m/s)', padL + plotW - 100, yMach1 - 4);
    }

    // Acceleration Zero & Grid
    const yAccZero = accToPx(0);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(padL, yAccZero);
    ctx.lineTo(padL + plotW, yAccZero);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'right';
    ctx.fillText('0 m/s²', padL - 8, yAccZero + 3);
    ctx.fillText(`${maxAccVal.toFixed(0)}`, padL - 8, accToPx(maxAccVal) + 3);

    // Subplot Titles
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('ALTITUDE AGL (m)', padL + 8, yAltTop + 14);

    ctx.fillStyle = '#10b981';
    ctx.fillText('VERTICAL VELOCITY (m/s)', padL + 8, yVelTop + 14);

    ctx.fillStyle = '#f43f5e';
    ctx.fillText('ACCELEROMETER AXIS Z (m/s²)', padL + 8, yAccTop + 14);

    // 1. Plot Simulation Curves (Dim Dashed)
    if (sim && sim.time_s && sim.altitude_m) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);

      // Sim Altitude
      ctx.beginPath();
      for (let i = 0; i < sim.time_s.length; i++) {
        const x = xToPx(sim.time_s[i]);
        const y = altToPx(sim.altitude_m[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Sim Velocity
      if (sim.velocity_z_m_s) {
        ctx.strokeStyle = 'rgba(192, 132, 252, 0.4)';
        ctx.beginPath();
        for (let i = 0; i < sim.time_s.length; i++) {
          const x = xToPx(sim.time_s[i]);
          const y = velToPx(sim.velocity_z_m_s[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // 2. Plot Actual Curves
    // GPS Altitude (Orange dashed if present)
    if (altGps.length === times.length) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      for (let i = 0; i < times.length; i++) {
        const x = xToPx(times[i]);
        const y = altToPx(altGps[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Barometric Altitude (Cyan Glow)
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i < times.length; i++) {
      const x = xToPx(times[i]);
      const y = altToPx(altBaro[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Actual Velocity (Emerald Green)
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < times.length; i++) {
      const x = xToPx(times[i]);
      const y = velToPx(vel[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Actual Acceleration (Rose / Red)
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < times.length; i++) {
      const x = xToPx(times[i]);
      const y = accToPx(acc[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // 3. Event Vertical Markers
    if (autopsy && autopsy.events) {
      autopsy.events.forEach(ev => {
        const ex = xToPx(ev.time_s);
        if (ex >= padL && ex <= padL + plotW) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
          ctx.setLineDash([2, 4]);
          ctx.beginPath();
          ctx.moveTo(ex, padT);
          ctx.lineTo(ex, height - padB);
          ctx.stroke();
          ctx.setLineDash([]);

          // Badge on top
          ctx.fillStyle = '#0f172a';
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1;
          const text = ev.name;
          ctx.font = 'bold 9px system-ui, sans-serif';
          const tw = ctx.measureText(text).width;
          const bx = Math.min(padL + plotW - tw - 8, Math.max(padL, ex - tw / 2 - 4));
          ctx.fillRect(bx, padT - 18, tw + 8, 16);
          ctx.strokeRect(bx, padT - 18, tw + 8, 16);

          ctx.fillStyle = '#f8fafc';
          ctx.textAlign = 'left';
          ctx.fillText(text, bx + 4, padT - 6);
        }
      });
    }

    // 4. Interactive Hover Crosshair & HUD Readout
    if (hoverTime !== null && hoverTime >= tMin && hoverTime <= tMax) {
      const hx = xToPx(hoverTime);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padT);
      ctx.lineTo(hx, height - padB);
      ctx.stroke();

      // Find nearest data point
      const idx = times.findIndex(t => t >= hoverTime);
      if (idx >= 0) {
        const curT = times[idx];
        const curAlt = altBaro[idx];
        const curVel = vel[idx];
        const curAcc = acc[idx];
        const curMach = Math.abs(curVel) / 340;

        // Draw circles on curves
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(hx, altToPx(curAlt), 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#10b981';
        ctx.beginPath();
        ctx.arc(hx, velToPx(curVel), 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.arc(hx, accToPx(curAcc), 4, 0, Math.PI * 2);
        ctx.fill();

        // HUD box
        const hudW = 150;
        const hudH = 92;
        let hudX = hx + 14;
        if (hudX + hudW > width - padR) hudX = hx - hudW - 14;

        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1;
        ctx.fillRect(hudX, padT + 10, hudW, hudH);
        ctx.strokeRect(hudX, padT + 10, hudW, hudH);

        ctx.font = 'bold 10px monospace';
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'left';
        ctx.fillText(`TIME:  ${curT.toFixed(2)} s`, hudX + 10, padT + 26);
        ctx.fillStyle = '#38bdf8';
        ctx.fillText(`ALT:   ${curAlt.toFixed(1)} m`, hudX + 10, padT + 42);
        ctx.fillStyle = '#10b981';
        ctx.fillText(`VEL:   ${curVel.toFixed(1)} m/s`, hudX + 10, padT + 58);
        ctx.fillStyle = '#f43f5e';
        ctx.fillText(`ACCEL: ${curAcc.toFixed(1)} m/s²`, hudX + 10, padT + 74);
        ctx.fillStyle = '#f59e0b';
        ctx.fillText(`MACH:  ${curMach.toFixed(2)}`, hudX + 10, padT + 90);
      }
    }

    // Time Axis Marks
    ctx.fillStyle = '#64748b';
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    const dtStep = Math.max(5, Math.round(tRange / 10));
    for (let t = Math.ceil(tMin / dtStep) * dtStep; t <= tMax; t += dtStep) {
      const x = xToPx(t);
      ctx.fillText(`${t}s`, x, height - 10);
    }
  }

  /**
   * 2. TRAJECTORY PROFILE & FLIGHT STATE 2D CANVAS
   */
  function drawTrajectoryProfile(canvas, flight, autopsy) {
    if (!canvas || !flight || !flight.actual) return;
    const { ctx, width, height } = setupCanvas(canvas);

    ctx.fillStyle = '#0a0f1d';
    ctx.fillRect(0, 0, width, height);

    const act = flight.actual;
    const times = act.time_s;
    const alt = act.altitude_baro_m;
    const vel = act.velocity_z_m_s || [];

    const padL = 50;
    const padR = 50;
    const padT = 30;
    const padB = 40;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const maxAlt = Math.max(100, Math.max(...alt) * 1.15);
    const tMax = times[times.length - 1] || 60;

    // Background stars / grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    for (let y = padT; y <= padT + plotH; y += plotH / 4) {
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
    }

    // Launch ground line
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padL - 20, padT + plotH);
    ctx.lineTo(padL + plotW + 20, padT + plotH);
    ctx.stroke();
    ctx.fillStyle = '#22c55e';
    ctx.font = '10px monospace';
    ctx.fillText('LAUNCH PAD (0m AGL)', padL + 10, padT + plotH + 18);

    // Trajectory Curve
    // We map X to flight time (as downrange proxy) and Y to altitude
    ctx.lineWidth = 3;
    for (let i = 0; i < times.length - 1; i++) {
      const x1 = padL + (times[i] / tMax) * plotW;
      const y1 = padT + plotH - (alt[i] / maxAlt) * plotH;
      const x2 = padL + (times[i + 1] / tMax) * plotW;
      const y2 = padT + plotH - (alt[i + 1] / maxAlt) * plotH;

      // Color based on flight phase
      if (vel[i] > 30) {
        ctx.strokeStyle = '#ef4444'; // Boost phase (Red)
      } else if (vel[i] >= 0) {
        ctx.strokeStyle = '#38bdf8'; // Coast phase (Cyan)
      } else if (alt[i] > 200) {
        ctx.strokeStyle = '#c084fc'; // Drogue descent (Purple)
      } else {
        ctx.strokeStyle = '#10b981'; // Main descent (Green)
      }

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // Event Icons along the curve
    if (autopsy && autopsy.events) {
      autopsy.events.forEach(ev => {
        const idx = times.findIndex(t => Math.abs(t - ev.time_s) < 0.3);
        if (idx >= 0) {
          const ex = padL + (times[idx] / tMax) * plotW;
          const ey = padT + plotH - (alt[idx] / maxAlt) * plotH;

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(ex, ey, 5, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#f8fafc';
          ctx.font = 'bold 10px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(ev.name, ex, Math.max(padT + 12, ey - 10));
        }
      });
    }

    // Title & Legend
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('2D Trajectory Arc & Phase Transitions', padL, padT - 10);
  }

  /**
   * 3. CIRCULAR HUD GAUGES (Max G-force & Max Velocity / Mach)
   */
  function drawGauges(canvas, metrics, autopsy) {
    if (!canvas || !metrics) return;
    const { ctx, width, height } = setupCanvas(canvas);

    ctx.fillStyle = '#0a0f1d';
    ctx.fillRect(0, 0, width, height);

    const midY = height / 2 + 10;
    const r = Math.min(width / 6, height / 2 - 25);

    function renderDial(cx, label, val, max, unit, warnVal, critVal) {
      const ratio = Math.min(1.0, Math.max(0, val / max));
      const startAngle = Math.PI * 0.8;
      const endAngle = Math.PI * 2.2;
      const sweep = endAngle - startAngle;

      ctx.save();
      // Background track
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, midY, r, startAngle, endAngle);
      ctx.stroke();

      // Colored arc
      let col = '#10b981'; // Green
      if (val >= critVal) col = '#ef4444'; // Red
      else if (val >= warnVal) col = '#f59e0b'; // Amber

      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.arc(cx, midY, r, startAngle, startAngle + sweep * ratio);
      ctx.stroke();

      // Central value
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 1.35rem monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${val} ${unit}`, cx, midY - 2);

      // Label below
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(label, cx, midY + r + 18);
      ctx.restore();
    }

    // 4 Dials
    const slotW = width / 4;
    // 1. Max G-force
    renderDial(slotW * 0.5, 'Max Vertical Acceleration', metrics.maxGForce, 25, 'G', 15, 20);

    // 2. Max Mach / Velocity
    renderDial(slotW * 1.5, 'Peak Mach Number', metrics.maxMach, 1.6, 'M', 0.85, 1.1);

    // 3. Peak Altitude
    renderDial(slotW * 2.5, 'Apogee Altitude AGL', metrics.maxAltBaro, 2000, 'm', 1500, 1900);

    // 4. Terminal Descent Rate
    renderDial(slotW * 3.5, 'Touchdown Velocity', metrics.terminalDescentRate, 60, 'm/s', 12, 25);
  }

  return {
    drawTelemetryTimeline,
    drawTrajectoryProfile,
    drawGauges
  };
});
