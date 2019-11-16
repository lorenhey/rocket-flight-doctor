/**
 * Rocket Flight Doctor (RFD) Browser Application Controller
 * Dedicated to the public domain under CC0 1.0 Universal.
 */

(function () {
  'use strict';

  const THEME_STORAGE_KEY = 'rfd-theme';

  let currentFlight = null;
  let currentAutopsy = null;
  let currentHoverTime = null;
  let themePreference = 'system'; // 'system' | 'dark' | 'light'

  const darkMediaQuery = window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

  document.addEventListener('DOMContentLoaded', initApp);

  function getEffectiveIsDark() {
    if (themePreference === 'dark') return true;
    if (themePreference === 'light') return false;
    return darkMediaQuery ? darkMediaQuery.matches : false;
  }

  function applyTheme(pref, persist) {
    if (pref !== 'system' && pref !== 'dark' && pref !== 'light') pref = 'system';
    themePreference = pref;
    document.documentElement.dataset.theme = pref;

    if (persist) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, pref);
      } catch (_) {
        // Ignore storage errors in restricted contexts
      }
    }

    document.querySelectorAll('[data-theme-option]').forEach(btn => {
      const active = btn.dataset.themeOption === pref;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    renderAllCharts();
  }

  function initThemeControls() {
    let saved = 'system';
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'system' || stored === 'dark' || stored === 'light') {
        saved = stored;
      }
    } catch (_) {
      saved = 'system';
    }

    document.querySelectorAll('[data-theme-option]').forEach(btn => {
      btn.addEventListener('click', () => {
        applyTheme(btn.dataset.themeOption, true);
      });
    });

    if (darkMediaQuery && darkMediaQuery.addEventListener) {
      darkMediaQuery.addEventListener('change', () => {
        if (themePreference === 'system') renderAllCharts();
      });
    }

    applyTheme(saved, false);
  }

  function setStatus(message, isError) {
    const el = document.getElementById('statusNotice');
    if (!el) return;
    el.textContent = message || '';
    el.classList.toggle('is-error', Boolean(isError));
    el.hidden = !message;
  }

  function getPlotOptions() {
    return {
      isDark: getEffectiveIsDark(),
      hoverTime: currentHoverTime,
      showBaro: isChecked('optShowBaro', true),
      showGps: isChecked('optShowGps', true),
      showSim: isChecked('optShowSim', true),
      showEvents: isChecked('optShowEvents', true),
      showMach: isChecked('optShowMach', true)
    };
  }

  function isChecked(id, fallback) {
    const el = document.getElementById(id);
    return el ? el.checked : fallback;
  }

  function initApp() {
    initThemeControls();

    // Populate reference flights
    const select = document.getElementById('flightSelect');
    if (select && window.RFDCatalog) {
      select.innerHTML = '';
      window.RFDCatalog.getAllFlights().forEach(f => {
        const opt = document.createElement('option');
        opt.value = f.id;
        opt.textContent = `[${f.category}] ${f.name}`;
        select.appendChild(opt);
      });

      select.addEventListener('change', e => {
        loadFlightById(e.target.value);
      });
    }

    // Plot series toggles
    ['optShowBaro', 'optShowGps', 'optShowSim', 'optShowEvents', 'optShowMach'].forEach(id => {
      const cb = document.getElementById(id);
      if (cb) cb.addEventListener('change', renderAllCharts);
    });

    // File imports (telemetry + optional simulation)
    initFileControls();

    // Export actions
    const btnExportJson = document.getElementById('btnExportJson');
    if (btnExportJson) {
      btnExportJson.addEventListener('click', () => exportReportJson(currentFlight, currentAutopsy));
    }
    const btnCopySummary = document.getElementById('btnCopySummary');
    if (btnCopySummary) {
      btnCopySummary.addEventListener('click', copySummaryToClipboard);
    }

    // Linked hover cursor across both telemetry and residuals canvases
    bindSynchronizedHover('canvasTelemetry');
    bindSynchronizedHover('canvasResiduals');

    // Initial load
    if (window.RFDCatalog) {
      loadFlightById('benchmark-nominal-dual-deploy');
    }

    window.addEventListener('resize', debounce(renderAllCharts, 150));
  }

  function bindSynchronizedHover(canvasId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    canvas.addEventListener('mousemove', e => {
      if (!currentFlight || !window.RFDPlotter) return;
      const bounds = window.RFDPlotter.getTimeBounds(currentFlight);
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const plotW = rect.width - bounds.padL - bounds.padR;

      if (plotW > 0 && x >= bounds.padL && x <= bounds.padL + plotW) {
        currentHoverTime = bounds.tMin + ((x - bounds.padL) / plotW) * (bounds.tMax - bounds.tMin);
        renderAllCharts();
      }
    });

    canvas.addEventListener('mouseleave', () => {
      if (currentHoverTime !== null) {
        currentHoverTime = null;
        renderAllCharts();
        updateCursorReadout(null);
      }
    });
  }

  function loadFlightById(id) {
    if (!window.RFDCatalog) return;
    currentFlight = cloneFlight(window.RFDCatalog.getFlightById(id));
    currentHoverTime = null;
    setStatus('', false);
    updateSimClearButton();
    updateUI();
  }

  function cloneFlight(flight) {
    return JSON.parse(JSON.stringify(flight));
  }

  function updateSimClearButton() {
    const btn = document.getElementById('btnClearSim');
    if (btn) {
      btn.disabled = !(currentFlight && currentFlight.sim);
    }
  }

  function updateUI() {
    if (!currentFlight || !window.RFDAutopsy) return;

    currentAutopsy = window.RFDAutopsy.analyzeFlight(currentFlight);

    // Header
    setText('flightTitle', currentFlight.name);
    setText('flightDesc', currentFlight.description || 'No description provided.');

    const statusEl = document.getElementById('flightStatusStamp');
    if (statusEl) {
      statusEl.textContent = currentAutopsy.status;
      statusEl.dataset.severity = statusToSeverityAttr(currentAutopsy.status);
    }

    renderVehicleMetadata(currentFlight, currentAutopsy.metrics);
    renderSummaryTable(currentAutopsy.metrics, currentAutopsy.simMetrics);
    renderDivergenceLine(currentAutopsy.residuals, currentAutopsy.simMetrics);
    renderFindings(currentAutopsy.findings);
    renderEventTable(currentAutopsy.events);
    renderAtmosphereTable(currentAutopsy.atmosphere, currentAutopsy.metrics);
    updateSimClearButton();

    renderAllCharts();
    updateCursorReadout(null);
  }

  function statusToSeverityAttr(status) {
    if (status.includes('CRITICAL')) return 'critical';
    if (status.includes('MAJOR') || status.includes('ANOMALY')) return 'anomaly';
    if (status.includes('MINOR')) return 'minor';
    return 'nominal';
  }

  function renderVehicleMetadata(flight, metrics) {
    const tbody = document.getElementById('vehicleMetaBody');
    if (!tbody) return;
    const m = flight.metadata || {};

    const massStr = (m.liftoff_mass_kg != null || m.dry_mass_kg != null)
      ? `${m.liftoff_mass_kg != null ? m.liftoff_mass_kg.toFixed(2) + ' kg liftoff' : 'UNKNOWN liftoff'} / ${m.dry_mass_kg != null ? m.dry_mass_kg.toFixed(2) + ' kg dry' : 'UNKNOWN dry'}`
      : 'UNKNOWN';

    const airframeStr = (m.diameter_m != null && m.length_m != null)
      ? `Ø ${(m.diameter_m * 1000).toFixed(0)} mm × ${m.length_m.toFixed(2)} m`
      : 'UNKNOWN';

    const samplingStr = metrics.sampleRateHz != null
      ? `${metrics.sampleCount} samples (${metrics.sampleRateHz} Hz median)`
      : `${metrics.sampleCount} samples`;

    const rows = [
      ['Vehicle', flight.rocket || 'UNKNOWN', 'Motor', flight.motor || 'UNKNOWN'],
      ['Mass', massStr, 'Airframe', airframeStr],
      ['Recovery', m.recovery || 'UNKNOWN', 'Telemetry Stream', samplingStr]
    ];

    tbody.innerHTML = rows.map(r => `
      <tr>
        <th>${escapeHtml(r[0])}</th>
        <td>${escapeHtml(r[1])}</td>
        <th>${escapeHtml(r[2])}</th>
        <td>${escapeHtml(r[3])}</td>
      </tr>
    `).join('');
  }

  function fmtVal(val, unit, decimals) {
    if (val === null || val === undefined || Number.isNaN(val)) return 'UNKNOWN';
    const num = decimals !== undefined ? Number(val).toFixed(decimals) : String(val);
    return unit ? `${num} ${unit}` : num;
  }

  function fmtDelta(actVal, simVal, unit, decimals) {
    if (actVal == null || simVal == null || Number.isNaN(actVal) || Number.isNaN(simVal)) {
      return '—';
    }
    const diff = actVal - simVal;
    const sign = diff > 0 ? '+' : '';
    const dStr = `${sign}${diff.toFixed(decimals !== undefined ? decimals : 1)}`;
    if (Math.abs(simVal) > 1e-6) {
      const pct = (diff / simVal) * 100;
      const pSign = pct > 0 ? '+' : '';
      return `${dStr}${unit ? ' ' + unit : ''} (${pSign}${pct.toFixed(1)}%)`;
    }
    return unit ? `${dStr} ${unit}` : dStr;
  }

  function renderSummaryTable(m, sim) {
    const tbody = document.getElementById('summaryTableBody');
    if (!tbody) return;

    const rows = [
      {
        label: 'Apogee Altitude (Barometric)',
        obs: fmtVal(m.maxAltBaro, 'm AGL', 1),
        ref: sim ? fmtVal(sim.maxAlt, 'm AGL', 1) : 'UNKNOWN',
        delta: sim ? fmtDelta(m.maxAltBaro, sim.maxAlt, 'm', 1) : '—',
        prov: 'MEASURED'
      },
      {
        label: 'Apogee Altitude (GPS)',
        obs: m.maxAltGps !== null ? fmtVal(m.maxAltGps, 'm AGL', 1) : 'UNKNOWN',
        ref: sim ? fmtVal(sim.maxAlt, 'm AGL', 1) : 'UNKNOWN',
        delta: (m.maxAltGps !== null && sim) ? fmtDelta(m.maxAltGps, sim.maxAlt, 'm', 1) : '—',
        prov: m.maxAltGps !== null ? 'MEASURED' : 'UNKNOWN'
      },
      {
        label: 'Max Vertical Velocity',
        obs: fmtVal(m.maxVelocity, 'm/s', 1),
        ref: sim ? fmtVal(sim.maxVelocity, 'm/s', 1) : 'UNKNOWN',
        delta: sim ? fmtDelta(m.maxVelocity, sim.maxVelocity, 'm/s', 1) : '—',
        prov: m.velProvenance || 'DERIVED'
      },
      {
        label: 'Peak Local Mach Number',
        obs: `M ${m.maxMach.toFixed(2)}`,
        ref: sim ? `M ${sim.maxMach.toFixed(2)}` : 'UNKNOWN',
        delta: sim ? fmtDelta(m.maxMach, sim.maxMach, '', 2) : '—',
        prov: 'DERIVED'
      },
      {
        label: 'Peak Axial Acceleration (IMU-Z)',
        obs: `${m.maxGForce.toFixed(1)} G (${m.maxAccelMS2.toFixed(1)} m/s²)`,
        ref: sim && sim.maxGForce !== null ? `${sim.maxGForce.toFixed(1)} G` : 'UNKNOWN',
        delta: sim && sim.maxGForce !== null ? fmtDelta(m.maxGForce, sim.maxGForce, 'G', 1) : '—',
        prov: m.accProvenance || 'MEASURED'
      },
      {
        label: 'Peak Dynamic Pressure (q)',
        obs: fmtVal(m.maxDynamicPressurePa, 'Pa', 0),
        ref: sim ? fmtVal(sim.maxDynamicPressurePa, 'Pa', 0) : 'UNKNOWN',
        delta: sim ? fmtDelta(m.maxDynamicPressurePa, sim.maxDynamicPressurePa, 'Pa', 0) : '—',
        prov: 'DERIVED'
      },
      {
        label: 'Boost Burn Duration',
        obs: fmtVal(m.boostDuration, 's', 2),
        ref: sim ? fmtVal(sim.boostDuration, 's', 2) : 'UNKNOWN',
        delta: sim ? fmtDelta(m.boostDuration, sim.boostDuration, 's', 2) : '—',
        prov: 'INFERRED'
      },
      {
        label: 'Coast Duration to Apogee',
        obs: fmtVal(m.coastDuration, 's', 2),
        ref: sim ? fmtVal(sim.coastDuration, 's', 2) : 'UNKNOWN',
        delta: sim ? fmtDelta(m.coastDuration, sim.coastDuration, 's', 2) : '—',
        prov: 'INFERRED'
      },
      {
        label: 'Terminal Descent Velocity',
        obs: fmtVal(m.terminalDescentRate, 'm/s', 1),
        ref: sim && sim.terminalDescentRate !== null ? fmtVal(sim.terminalDescentRate, 'm/s', 1) : 'UNKNOWN',
        delta: sim && sim.terminalDescentRate !== null ? fmtDelta(m.terminalDescentRate, sim.terminalDescentRate, 'm/s', 1) : '—',
        prov: 'DERIVED'
      }
    ];

    tbody.innerHTML = rows.map(r => `
      <tr>
        <td>${escapeHtml(r.label)}</td>
        <td class="num">${escapeHtml(r.obs)}</td>
        <td class="num">${escapeHtml(r.ref)}</td>
        <td class="num">${escapeHtml(r.delta)}</td>
        <td class="mono">${escapeHtml(r.prov)}</td>
      </tr>
    `).join('');
  }

  function renderDivergenceLine(residuals, simMetrics) {
    const el = document.getElementById('divergenceSummary');
    if (!el) return;
    if (!simMetrics || !residuals) {
      el.textContent = 'UNKNOWN: No simulation curve loaded for residual comparison.';
      return;
    }
    const dhThr = residuals.dhThreshold || 25;
    if (residuals.divergenceTimeS !== null) {
      el.textContent = `INFERRED: Sustained trajectory divergence from simulation begins at t = ${residuals.divergenceTimeS.toFixed(1)} s (threshold: |Δv| > 8 m/s or |Δh| > ${dhThr} m during ascent).`;
    } else {
      el.textContent = `INFERRED: Ascent trajectory tracked simulation within residual threshold (|Δv| <= 8 m/s and |Δh| <= ${dhThr} m) through apogee.`;
    }
  }

  function renderFindings(findings) {
    const container = document.getElementById('findingsList');
    if (!container) return;

    container.innerHTML = findings.map((f, idx) => {
      const windowStr = f.timeWindow
        ? `t = ${f.timeWindow[0].toFixed(1)}–${f.timeWindow[1].toFixed(1)} s`
        : 'full flight';
      const sevAttr = f.severity.toLowerCase();
      const hypItems = (f.hypotheses || []).map(h => `<li>${escapeHtml(h)}</li>`).join('');

      return `
        <article class="finding-item" data-severity="${sevAttr}">
          <div class="finding-head">
            <h3 class="finding-title">${idx + 1}. [${escapeHtml(f.category)}] ${escapeHtml(f.title)}</h3>
            <span class="finding-meta mono">${escapeHtml(f.severity)} | EVIDENCE: ${escapeHtml(f.evidenceStrength)} | ${escapeHtml(windowStr)}</span>
          </div>
          <p class="finding-fact"><strong>${escapeHtml(f.classification)}:</strong> ${escapeHtml(f.observedFact)}</p>
          ${hypItems ? `
            <div class="finding-hypotheses">
              <div class="hyp-label"><strong>HYPOTHESIS</strong> — Compatible physical explanations:</div>
              <ul>${hypItems}</ul>
            </div>
          ` : ''}
        </article>
      `;
    }).join('');
  }

  function renderEventTable(events) {
    const tbody = document.getElementById('eventsTableBody');
    if (!tbody || !events) return;

    tbody.innerHTML = events.map(e => `
      <tr>
        <td>${escapeHtml(e.name)}</td>
        <td class="num">${e.time_s.toFixed(2)}</td>
        <td class="num">${e.altitude_m != null ? e.altitude_m.toFixed(1) : 'UNKNOWN'}</td>
        <td class="mono">${escapeHtml(e.provenance)}</td>
        <td>${escapeHtml(e.description)}</td>
      </tr>
    `).join('');
  }

  function renderAtmosphereTable(atm, metrics) {
    const tbody = document.getElementById('atmosphereTableBody');
    if (!tbody || !atm) return;

    const rows = [
      ['Reference Apogee Altitude', `${atm.altitudeM.toFixed(1)} m AGL`, 'MEASURED'],
      ['Standard Ambient Pressure (ISA 1976)', `${atm.pressureHpa.toFixed(1)} hPa (${atm.pressurePa} Pa)`, 'DERIVED'],
      ['Standard Ambient Temperature', `${atm.tempC.toFixed(2)} °C (${atm.tempK.toFixed(2)} K)`, 'DERIVED'],
      ['Local Speed of Sound at Apogee', `${atm.speedOfSoundMS.toFixed(1)} m/s`, 'DERIVED'],
      ['Standard Air Density (ρ)', `${atm.densityKgM3.toFixed(4)} kg/m³ (${atm.densityRelPct.toFixed(1)}% sea level)`, 'DERIVED'],
      ['Peak Dynamic Pressure (q at max velocity)', `${metrics.maxDynamicPressurePa} Pa (at ${metrics.maxVelocityAlt.toFixed(0)} m AGL)`, 'DERIVED']
    ];

    tbody.innerHTML = rows.map(r => `
      <tr>
        <td>${escapeHtml(r[0])}</td>
        <td class="num">${escapeHtml(r[1])}</td>
        <td class="mono">${escapeHtml(r[2])}</td>
      </tr>
    `).join('');
  }

  function renderAllCharts() {
    if (!currentFlight || !window.RFDPlotter) return;
    const opts = getPlotOptions();

    const telCanvas = document.getElementById('canvasTelemetry');
    const sample = telCanvas
      ? window.RFDPlotter.drawTelemetryTimeline(telCanvas, currentFlight, currentAutopsy, opts)
      : null;

    const resCanvas = document.getElementById('canvasResiduals');
    if (resCanvas) {
      window.RFDPlotter.drawResidualsPlot(resCanvas, currentFlight, currentAutopsy, opts);
    }

    updateCursorReadout(sample);
  }

  function updateCursorReadout(sample) {
    const el = document.getElementById('cursorReadout');
    if (!el) return;
    if (!sample) {
      el.textContent = 'Cursor: move pointer over telemetry or residual plot to inspect synchronized samples.';
      return;
    }

    const parts = [
      `t = ${sample.time_s.toFixed(2)} s`,
      `h_baro = ${sample.altBaro !== null ? sample.altBaro.toFixed(1) + ' m' : 'UNKNOWN'}`
    ];
    if (sample.altSim !== null) {
      const sign = sample.dh >= 0 ? '+' : '';
      parts.push(`h_sim = ${sample.altSim.toFixed(1)} m (Δh = ${sign}${sample.dh.toFixed(1)} m)`);
    }
    if (sample.altGps !== null) {
      parts.push(`h_gps = ${sample.altGps.toFixed(1)} m`);
    }
    parts.push(`v_z = ${sample.vel !== null ? sample.vel.toFixed(1) + ' m/s' : 'UNKNOWN'}`);
    if (sample.dv !== null) {
      const sign = sample.dv >= 0 ? '+' : '';
      parts.push(`Δv = ${sign}${sample.dv.toFixed(1)} m/s`);
    }
    parts.push(`a_z = ${sample.acc !== null ? sample.acc.toFixed(1) + ' m/s²' : 'UNKNOWN'}`);
    if (sample.mach !== null) {
      parts.push(`M ≈ ${sample.mach.toFixed(2)}`);
    }

    el.textContent = parts.join('  |  ');
  }

  function exportReportJson(flight, autopsy) {
    if (!flight) return;
    const filename = `rfd_${flight.id}_${Date.now()}.json`;
    const payload = {
      schema: 'rocket-flight-doctor/report-v2',
      license: 'CC0-1.0',
      flight,
      autopsy_report: autopsy
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`Exported ${filename}.`, false);
  }

  function copySummaryToClipboard() {
    if (!currentFlight || !currentAutopsy) return;
    const m = currentAutopsy.metrics;
    const sim = currentAutopsy.simMetrics;
    const lines = [
      `ROCKET FLIGHT DOCTOR — POST-FLIGHT AUTOPSY SUMMARY`,
      `Dataset: ${currentFlight.name}`,
      `Status: ${currentAutopsy.status}`,
      `Vehicle: ${currentFlight.rocket || 'UNKNOWN'} | Motor: ${currentFlight.motor || 'UNKNOWN'}`,
      ``,
      `METRICS`,
      `- Apogee (Baro, MEASURED): ${m.maxAltBaro} m AGL${sim ? ` (Sim: ${sim.maxAlt} m)` : ''}`,
      `- Apogee (GPS, MEASURED): ${m.maxAltGps !== null ? m.maxAltGps + ' m AGL' : 'UNKNOWN'}`,
      `- Max Vertical Velocity (${m.velProvenance}): ${m.maxVelocity} m/s (Mach ${m.maxMach})`,
      `- Peak Axial Acceleration (${m.accProvenance}): ${m.maxGForce} G (${m.maxAccelMS2} m/s²)`,
      `- Boost / Coast Duration (INFERRED): ${m.boostDuration} s / ${m.coastDuration} s`,
      `- Terminal Descent Rate (DERIVED): ${m.terminalDescentRate} m/s`,
      ``,
      `FINDINGS`
    ];
    currentAutopsy.findings.forEach((f, i) => {
      lines.push(`${i + 1}. [${f.severity} | ${f.category}] ${f.title}`);
      lines.push(`   ${f.classification}: ${f.observedFact}`);
      (f.hypotheses || []).forEach(h => lines.push(`   HYPOTHESIS: ${h}`));
    });
    const text = lines.join('\n');

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        setStatus('Plain-text autopsy summary copied to clipboard.', false);
      }).catch(() => {
        setStatus('Clipboard access denied by browser; use Export JSON instead.', true);
      });
    } else {
      setStatus('Clipboard API unavailable in this context; use Export JSON instead.', true);
    }
  }

  function initFileControls() {
    const fileInput = document.getElementById('fileInput');
    const simFileInput = document.getElementById('simFileInput');
    const dropZone = document.getElementById('dropZone');
    const btnClearSim = document.getElementById('btnClearSim');

    if (fileInput) {
      fileInput.addEventListener('change', e => {
        if (e.target.files && e.target.files.length > 0) {
          handleTelemetryFile(e.target.files[0]);
          e.target.value = '';
        }
      });
    }

    if (simFileInput) {
      simFileInput.addEventListener('change', e => {
        if (e.target.files && e.target.files.length > 0) {
          handleSimulationFile(e.target.files[0]);
          e.target.value = '';
        }
      });
    }

    if (btnClearSim) {
      btnClearSim.addEventListener('click', () => {
        if (!currentFlight) return;
        currentFlight.sim = null;
        if (currentFlight.metadata) currentFlight.metadata.target_apogee_m = null;
        setStatus('Reference simulation removed from current view.', false);
        updateUI();
      });
    }

    if (dropZone) {
      ['dragenter', 'dragover'].forEach(evName => {
        dropZone.addEventListener(evName, e => {
          e.preventDefault();
          dropZone.classList.add('is-dragover');
        });
      });
      ['dragleave', 'drop'].forEach(evName => {
        dropZone.addEventListener(evName, e => {
          e.preventDefault();
          dropZone.classList.remove('is-dragover');
        });
      });
      dropZone.addEventListener('drop', e => {
        const files = e.dataTransfer ? e.dataTransfer.files : null;
        if (files && files.length > 0) handleTelemetryFile(files[0]);
      });
    }
  }

  function handleTelemetryFile(file) {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const text = e.target.result;
        if (file.name.toLowerCase().endsWith('.json')) {
          const parsed = JSON.parse(text);
          const flight = parsed.flight || parsed;
          if (!flight || !flight.actual || !flight.actual.time_s) {
            setStatus('JSON file does not contain a valid flight.actual.time_s array.', true);
            return;
          }
          currentFlight = flight;
          currentHoverTime = null;
          setStatus(`Loaded JSON dataset "${flight.name || file.name}" (${flight.actual.time_s.length} samples).`, false);
          updateUI();
        } else if (file.name.toLowerCase().endsWith('.csv')) {
          const parsed = parseCsvStreams(text);
          if (parsed.error) {
            setStatus(parsed.error, true);
            return;
          }
          currentFlight = {
            id: `custom-${Date.now()}`,
            name: `Imported Telemetry: ${file.name}`,
            category: 'IMPORTED',
            rocket: 'UNKNOWN',
            motor: 'UNKNOWN',
            description: `Client-side parsed telemetry from "${file.name}" (${parsed.time_s.length} samples${parsed.fromPressure ? ', altitude derived from barometric pressure via ISA 1976' : ''}).`,
            metadata: {
              dry_mass_kg: null,
              liftoff_mass_kg: null,
              length_m: null,
              diameter_m: null,
              target_apogee_m: null,
              recovery: 'UNKNOWN'
            },
            actual: {
              time_s: parsed.time_s,
              altitude_baro_m: parsed.altitude_m,
              altitude_gps_m: parsed.gps_altitude_m,
              velocity_z_m_s: parsed.velocity_z_m_s,
              accel_z_m_s2: parsed.accel_z_m_s2,
              vel_provenance: parsed.velProvenance,
              accel_provenance: parsed.accProvenance
            },
            sim: null
          };
          currentHoverTime = null;
          setStatus(`Parsed "${file.name}" (${parsed.time_s.length} samples). Optionally load an OpenRocket CSV to compare against simulation.`, false);
          updateUI();
        } else {
          setStatus('Unsupported file type. Select a .csv (AltOS, OpenRocket, or generic) or .json file.', true);
        }
      } catch (err) {
        setStatus(`Failed to read file: ${err.message}`, true);
      }
    };
    reader.readAsText(file);
  }

  function handleSimulationFile(file) {
    if (!currentFlight) {
      setStatus('Load a flight telemetry dataset before attaching a reference simulation.', true);
      return;
    }
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const parsed = parseCsvStreams(e.target.result);
        if (parsed.error) {
          setStatus(`Simulation CSV error: ${parsed.error}`, true);
          return;
        }
        currentFlight.sim = {
          time_s: parsed.time_s,
          altitude_m: parsed.altitude_m,
          altitude_baro_m: parsed.altitude_m,
          velocity_z_m_s: parsed.velocity_z_m_s,
          accel_z_m_s2: parsed.accel_z_m_s2
        };
        if (currentFlight.metadata) {
          currentFlight.metadata.target_apogee_m = Math.round(Math.max(...parsed.altitude_m) * 10) / 10;
        }
        setStatus(`Attached reference simulation "${file.name}" (${parsed.time_s.length} samples).`, false);
        updateUI();
      } catch (err) {
        setStatus(`Failed to parse simulation CSV: ${err.message}`, true);
      }
    };
    reader.readAsText(file);
  }

  function parseCsvStreams(csvText) {
    const lines = csvText.trim().split(/\r?\n/).filter(l => l.trim().length > 0);
    if (lines.length < 4) {
      return { error: 'CSV file contains too few rows.' };
    }

    let headerIdx = -1;
    for (let i = 0; i < Math.min(40, lines.length); i++) {
      const lower = lines[i].toLowerCase();
      if (lower.includes('time') && (lower.includes('alt') || lower.includes('height') || lower.includes('pressure'))) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx === -1) {
      return { error: 'Could not find a header row containing Time and Altitude/Height/Pressure columns.' };
    }

    const rawHeaders = lines[headerIdx]
      .replace(/^#/, '')
      .split(',')
      .map(h => h.trim().toLowerCase());

    const timeIdx = rawHeaders.findIndex(h => h.includes('time'));
    const altIdx = rawHeaders.findIndex(h => (h.includes('alt') || h.includes('height')) && !h.includes('gps'));
    const gpsAltIdx = rawHeaders.findIndex(h => h.includes('gps') && (h.includes('alt') || h.includes('height')));
    const pressIdx = rawHeaders.findIndex(h => h.includes('pressure') || h.includes('press'));
    const velIdx = rawHeaders.findIndex(h => h.includes('vertical velocity') || h.includes('vel') || h.includes('speed'));
    const accIdx = rawHeaders.findIndex(h => h.includes('vertical acceleration') || h.includes('accel_z') || h.includes('acc'));

    if (timeIdx === -1 || (altIdx === -1 && pressIdx === -1)) {
      return { error: 'Missing required Time and Altitude/Height or Pressure columns.' };
    }

    const times = [];
    const altitudes = [];
    const gpsAlts = [];
    const pressures = [];
    const velocities = [];
    const accelerations = [];

    for (let i = headerIdx + 1; i < lines.length; i++) {
      if (lines[i].trim().startsWith('#')) continue;
      const cols = lines[i].split(',').map(s => parseFloat(s.trim()));
      if (Number.isNaN(cols[timeIdx])) continue;

      const altVal = altIdx !== -1 ? cols[altIdx] : NaN;
      const pressVal = pressIdx !== -1 ? cols[pressIdx] : NaN;
      if (Number.isNaN(altVal) && Number.isNaN(pressVal)) continue;

      times.push(cols[timeIdx]);
      altitudes.push(Number.isNaN(altVal) ? 0 : altVal);
      pressures.push(Number.isNaN(pressVal) ? NaN : pressVal);
      if (gpsAltIdx !== -1 && !Number.isNaN(cols[gpsAltIdx])) gpsAlts.push(cols[gpsAltIdx]);
      velocities.push(velIdx !== -1 && !Number.isNaN(cols[velIdx]) ? cols[velIdx] : 0);
      accelerations.push(accIdx !== -1 && !Number.isNaN(cols[accIdx]) ? cols[accIdx] : 0);
    }

    if (times.length < 3) {
      return { error: 'Parsed fewer than 3 valid numeric rows from CSV.' };
    }

    let finalAlt = altitudes;
    let fromPressure = false;
    if (altIdx === -1 && pressIdx !== -1 && window.RFDPhysics) {
      const validP = pressures.filter(p => !Number.isNaN(p) && p > 0);
      const pRef = validP.length > 0 ? validP[0] : window.RFDPhysics.P0;
      finalAlt = pressures.map(p => (Number.isNaN(p) ? 0 : Math.max(0, window.RFDPhysics.pressureToAltitude(p, pRef))));
      fromPressure = true;
    }

    let finalVel = velocities;
    let velProvenance = 'MEASURED';
    if (velIdx === -1 || velocities.every(v => v === 0)) {
      finalVel = window.RFDPhysics.deriveVelocity(times, finalAlt, 7);
      velProvenance = 'DERIVED';
    }

    let finalAcc = accelerations;
    let accProvenance = 'MEASURED';
    if (accIdx === -1 || accelerations.every(a => a === 0)) {
      finalAcc = window.RFDPhysics.deriveAcceleration(times, finalVel, 7);
      accProvenance = 'DERIVED';
    }

    return {
      time_s: times,
      altitude_m: finalAlt,
      gps_altitude_m: gpsAlts.length === times.length ? gpsAlts : [],
      velocity_z_m_s: finalVel,
      accel_z_m_s2: finalAcc,
      velProvenance,
      accProvenance,
      fromPressure
    };
  }

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function debounce(fn, ms) {
    let timer = null;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), ms);
    };
  }
})();
