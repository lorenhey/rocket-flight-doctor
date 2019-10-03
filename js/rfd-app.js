/**
 * Rocket Flight Doctor (RFD) Main App Controller v2.0.0
 * (c) 2026 Loren - MIT License
 */

(function () {
  'use strict';

  let currentFlight = null;
  let currentAutopsy = null;
  let cliInstance = null;

  document.addEventListener('DOMContentLoaded', () => {
    initApp();
  });

  function initApp() {
    // Populate Flight Selector
    const select = document.getElementById('flightSelect');
    if (select && window.RFDCatalog) {
      select.innerHTML = '';
      const list = window.RFDCatalog.getAllFlights();
      list.forEach(f => {
        const opt = document.createElement('option');
        opt.value = f.id;
        opt.textContent = `${f.category === 'PATHOLOGY' ? '⚠️ ' : '🚀 '} ${f.name}`;
        select.appendChild(opt);
      });

      select.addEventListener('change', (e) => {
        loadFlight(e.target.value);
      });
    }

    // Initialize CLI Terminal
    const termElem = document.getElementById('cliTerminal');
    if (termElem && window.RFDCLI) {
      cliInstance = new window.RFDCLI.CLI(termElem, (action, data) => {
        if (action === 'load') {
          currentFlight = data;
          if (select) select.value = data.id;
          updateUI();
        } else if (action === 'export') {
          handleExport('json', data.flight);
        }
      });
    }

    // Tab Navigation
    const tabs = document.querySelectorAll('.nav-tab');
    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        const target = tab.dataset.tab;
        switchTab(target);
      });
    });

    // File Drag & Drop
    initFileDrop();

    // Export & Action buttons
    const btnExportJson = document.getElementById('btnExportJson');
    if (btnExportJson) btnExportJson.addEventListener('click', () => handleExport('json', currentFlight));

    const btnCopyVerdict = document.getElementById('btnCopyVerdict');
    if (btnCopyVerdict) btnCopyVerdict.addEventListener('click', copyVerdictToClipboard);

    // Interactive Hover Tracking on Telemetry Canvas
    const telCanvas = document.getElementById('canvasTelemetry');
    if (telCanvas) {
      telCanvas.addEventListener('mousemove', (e) => {
        if (!currentFlight || !window.RFDPlotter) return;
        const rect = telCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const padL = 65;
        const padR = 30;
        const plotW = rect.width - padL - padR;

        if (x >= padL && x <= padL + plotW) {
          const times = currentFlight.actual.time_s;
          const tMin = times[0];
          const tMax = times[times.length - 1];
          const hoverTime = tMin + ((x - padL) / plotW) * (tMax - tMin);
          window.RFDPlotter.drawTelemetryTimeline(telCanvas, currentFlight, currentAutopsy, hoverTime);
        }
      });

      telCanvas.addEventListener('mouseleave', () => {
        if (currentFlight && window.RFDPlotter) {
          window.RFDPlotter.drawTelemetryTimeline(telCanvas, currentFlight, currentAutopsy, null);
        }
      });
    }

    // Initial Load: First benchmark flight
    if (window.RFDCatalog) {
      loadFlight('benchmark-nominal-dual-deploy');
    }

    // Window Resize Handler
    window.addEventListener('resize', debounce(() => {
      renderAllCharts();
    }, 150));
  }

  function switchTab(tabId) {
    document.querySelectorAll('.nav-tab').forEach(t => {
      t.classList.toggle('active', t.dataset.tab === tabId);
    });
    document.querySelectorAll('.tab-pane').forEach(p => {
      p.classList.toggle('active', p.id === `pane-${tabId}`);
    });
    renderAllCharts();
  }

  function loadFlight(id) {
    if (!window.RFDCatalog) return;
    currentFlight = window.RFDCatalog.getFlightById(id);
    updateUI();
  }

  function updateUI() {
    if (!currentFlight) return;

    // Run Autopsy
    if (window.RFDAutopsy) {
      currentAutopsy = window.RFDAutopsy.analyzeFlight(currentFlight);
    }

    if (cliInstance) {
      cliInstance.setFlight(currentFlight, currentAutopsy);
    }

    // Update Header Metadata
    const titleEl = document.getElementById('flightTitle');
    if (titleEl) titleEl.textContent = currentFlight.name;

    const descEl = document.getElementById('flightDesc');
    if (descEl) descEl.textContent = currentFlight.description;

    const infoEl = document.getElementById('flightInfo');
    if (infoEl) {
      const meta = currentFlight.metadata || {};
      infoEl.innerHTML = `
        <span>🚀 <b>Vehicle:</b> ${currentFlight.rocket || 'Experimental'}</span>
        <span>🔥 <b>Motor:</b> ${currentFlight.motor || 'Solid'}</span>
        <span>⚖️ <b>Mass:</b> Liftoff ${meta.liftoff_mass_kg || '-'} kg (Dry ${meta.dry_mass_kg || '-'} kg)</span>
        <span>📏 <b>Airframe:</b> Ø ${((meta.diameter_m || 0) * 1000).toFixed(0)} mm &times; ${meta.length_m || '-'} m</span>
      `;
    }

    // Update Autopsy Verdict Banner
    if (currentAutopsy) {
      const badge = document.getElementById('verdictBadge');
      if (badge) {
        badge.textContent = currentAutopsy.verdict;
        let col = '#10b981';
        if (currentAutopsy.verdict.includes('CATASTROPHIC')) col = '#ef4444';
        else if (currentAutopsy.verdict.includes('CRITICAL')) col = '#f43f5e';
        else if (currentAutopsy.verdict.includes('ANOMALOUS')) col = '#f59e0b';

        badge.style.backgroundColor = col + '25';
        badge.style.borderColor = col;
        badge.style.color = col;
      }

      const scoreEl = document.getElementById('flightScoreVal');
      if (scoreEl) {
        scoreEl.textContent = currentAutopsy.healthScore;
        let col = '#10b981';
        if (currentAutopsy.healthScore < 50) col = '#ef4444';
        else if (currentAutopsy.healthScore < 85) col = '#f59e0b';
        scoreEl.style.color = col;
      }

      // KPI Metric Cards
      const m = currentAutopsy.metrics;
      setVal('kpiAlt', `${m.maxAltBaro} m`);
      setVal('kpiAltSub', `GPS: ${m.maxAltGps} m (Δ ${Math.abs(m.maxAltBaro - m.maxAltGps).toFixed(1)}m)`);
      setVal('kpiVel', `${m.maxVelocity} m/s`);
      setVal('kpiVelSub', `Mach ${m.maxMach} (q: ${m.maxDynamicPressurePa} Pa)`);
      setVal('kpiAcc', `${m.maxGForce} G`);
      setVal('kpiAccSub', `Peak accel ${(m.maxGForce * 9.81).toFixed(0)} m/s²`);
      setVal('kpiBurn', `${m.boostDuration} s`);
      setVal('kpiBurnSub', `Coast duration: ${m.coastDuration} s`);
      setVal('kpiDescent', `${m.terminalDescentRate} m/s`);
      setVal('kpiDescentSub', m.terminalDescentRate > 25 ? '⚠️ High impact velocity' : '✓ Safe recovery descent');

      // Render Findings List
      renderFindings(currentAutopsy.findings);

      // Render Chronological Event Table
      renderEventTable(currentAutopsy.events);
    }

    // Render Canvas Charts
    renderAllCharts();

    // Trigger KaTeX typesetting
    if (window.renderMathInElement) {
      window.renderMathInElement(document.body, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '$', right: '$', display: false }
        ]
      });
    }
  }

  function renderFindings(findings) {
    const container = document.getElementById('findingsList');
    if (!container) return;

    if (!findings || findings.length === 0) {
      container.innerHTML = `
        <div class="finding-card optimal">
          <div class="finding-header">
            <span class="finding-title text-emerald">✓ PERFECT FLIGHT PROFILE</span>
            <span class="finding-badge badge-pass">NOMINAL</span>
          </div>
          <p class="finding-desc">All trajectory metrics, peak altitude, burnout velocity, and dual deployment recovery timings operated within design tolerance.</p>
        </div>
      `;
    } else {
      container.innerHTML = findings.map(f => {
        let badgeClass = 'badge-info';
        let cardClass = 'moderate';
        if (f.severity === 'CRITICAL') {
          badgeClass = 'badge-fail';
          cardClass = 'critical';
        } else if (f.severity === 'MAJOR') {
          badgeClass = 'badge-warn';
          cardClass = 'major';
        } else if (f.severity === 'INFO') {
          badgeClass = 'badge-pass';
          cardClass = 'optimal';
        }

        let causesHtml = '';
        if (f.rootCauses && f.rootCauses.length > 0) {
          causesHtml = `
            <div class="root-causes-box">
              <span class="root-cause-header">Compatible Root Cause Hypotheses:</span>
              <ul class="root-cause-list">
                ${f.rootCauses.map(rc => `<li>${rc}</li>`).join('')}
              </ul>
            </div>
          `;
        }

        return `
          <div class="finding-card ${cardClass}">
            <div class="finding-header">
              <span class="finding-title">[${f.category}] ${f.title}</span>
              <span class="finding-badge ${badgeClass}">${f.severity}</span>
            </div>
            <p class="finding-desc">${f.description}</p>
            ${causesHtml}
          </div>
        `;
      }).join('');
    }
  }

  function renderEventTable(events) {
    const tbody = document.getElementById('eventsTableBody');
    if (!tbody || !events) return;

    tbody.innerHTML = events.map(e => `
      <tr>
        <td><b>${e.name}</b></td>
        <td><code>${e.time_s.toFixed(2)} s</code></td>
        <td><span class="provenance-badge">${e.provenance}</span></td>
        <td>${e.description}</td>
      </tr>
    `).join('');
  }

  function renderAllCharts() {
    if (!currentFlight || !window.RFDPlotter) return;

    const telCanvas = document.getElementById('canvasTelemetry');
    if (telCanvas) window.RFDPlotter.drawTelemetryTimeline(telCanvas, currentFlight, currentAutopsy, null);

    const trajCanvas = document.getElementById('canvasTrajectory');
    if (trajCanvas) window.RFDPlotter.drawTrajectoryProfile(trajCanvas, currentFlight, currentAutopsy);

    const gaugeCanvas = document.getElementById('canvasGauges');
    if (gaugeCanvas && currentAutopsy) window.RFDPlotter.drawGauges(gaugeCanvas, currentAutopsy.metrics, currentAutopsy);
  }

  function setVal(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function handleExport(format, flight) {
    if (!flight) return;
    let dataStr = '';
    const filename = `RFD_${flight.id}_${Date.now()}.json`;

    const exportObj = {
      flight,
      autopsy_report: currentAutopsy,
      generator: 'Rocket Flight Doctor v2.0.0 (https://lorenhey.github.io/rocket-flight-doctor/)'
    };

    dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(exportObj, null, 2));

    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', filename);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  }

  function copyVerdictToClipboard() {
    if (!currentFlight || !currentAutopsy) return;
    const text = `Rocket Flight Doctor (RFD) Autopsy Summary:
Vehicle: ${currentFlight.name} (${currentFlight.motor})
Overall Health: ${currentAutopsy.verdict} (Score: ${currentAutopsy.healthScore}/100)
Max Altitude (Baro): ${currentAutopsy.metrics.maxAltBaro} m AGL
Max Velocity: ${currentAutopsy.metrics.maxVelocity} m/s (Mach ${currentAutopsy.metrics.maxMach})
Max Acceleration: ${currentAutopsy.metrics.maxGForce} G
Terminal Descent Rate: ${currentAutopsy.metrics.terminalDescentRate} m/s
Key Findings:
${currentAutopsy.findings.map(f => `- [${f.severity}] ${f.title}: ${f.description}`).join('\n')}
`;
    navigator.clipboard.writeText(text).then(() => {
      alert('Flight autopsy summary copied to clipboard!');
    }).catch(() => {
      prompt('Copy autopsy manually:', text);
    });
  }

  function initFileDrop() {
    const dropZone = document.getElementById('dropZone');
    const fileInput = document.getElementById('fileInput');

    if (!dropZone || !fileInput) return;

    dropZone.addEventListener('click', () => fileInput.click());

    ['dragenter', 'dragover'].forEach(name => {
      dropZone.addEventListener(name, (e) => {
        e.preventDefault();
        dropZone.classList.add('dragover');
      });
    });

    ['dragleave', 'drop'].forEach(name => {
      dropZone.addEventListener(name, (e) => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
      });
    });

    dropZone.addEventListener('drop', (e) => {
      const files = e.dataTransfer.files;
      if (files.length > 0) handleFile(files[0]);
    });

    fileInput.addEventListener('change', (e) => {
      if (e.target.files.length > 0) handleFile(e.target.files[0]);
    });
  }

  function handleFile(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target.result;
        if (file.name.endsWith('.json')) {
          const parsed = JSON.parse(text);
          const flight = parsed.flight || parsed;
          if (flight && flight.actual) {
            currentFlight = flight;
            updateUI();
            alert(`Loaded custom flight JSON '${flight.name || file.name}' with ${flight.actual.time_s.length} samples.`);
          }
        } else if (file.name.endsWith('.csv')) {
          parseTelemetryCsv(file.name, text);
        } else {
          alert('Please upload a valid .csv (AltOS / OpenRocket / Generic) or .json file.');
        }
      } catch (err) {
        alert('Failed to parse file: ' + err.message);
      }
    };
    reader.readAsText(file);
  }

  /**
   * Browser-side CSV Telemetry Parser (AltOS, OpenRocket, and Generic CSVs)
   */
  function parseTelemetryCsv(fileName, csvText) {
    const lines = csvText.trim().split(/\r?\n/);
    if (lines.length < 5) {
      alert('CSV file too short or empty.');
      return;
    }

    // Determine header row (skip OpenRocket comments starting with #)
    let headerIdx = 0;
    for (let i = 0; i < Math.min(25, lines.length); i++) {
      const l = lines[i].toLowerCase();
      if (l.includes('time') && (l.includes('alt') || l.includes('height') || l.includes('pressure'))) {
        headerIdx = i;
        break;
      }
    }

    const rawHeaders = lines[headerIdx].split(',').map(h => h.replace(/^#/, '').trim().toLowerCase());
    const timeIdx = rawHeaders.findIndex(h => h.includes('time'));
    const altIdx = rawHeaders.findIndex(h => h.includes('alt') || h.includes('height'));
    const velIdx = rawHeaders.findIndex(h => h.includes('vel') || h.includes('speed'));
    const accIdx = rawHeaders.findIndex(h => h.includes('acc') || h.includes('g_force'));

    if (timeIdx === -1 || altIdx === -1) {
      alert('Could not locate required "Time" and "Altitude/Height" columns in CSV header.');
      return;
    }

    const times = [];
    const altitudes = [];
    const velocities = [];
    const accelerations = [];

    for (let i = headerIdx + 1; i < lines.length; i++) {
      const row = lines[i].split(',').map(s => parseFloat(s.trim()));
      if (row.length > Math.max(timeIdx, altIdx) && !isNaN(row[timeIdx]) && !isNaN(row[altIdx])) {
        times.push(row[timeIdx]);
        altitudes.push(row[altIdx]);
        velocities.push(velIdx !== -1 && !isNaN(row[velIdx]) ? row[velIdx] : 0);
        accelerations.push(accIdx !== -1 && !isNaN(row[accIdx]) ? row[accIdx] : 0);
      }
    }

    // Derive velocity if missing
    let finalVel = velocities;
    if (velIdx === -1 || velocities.every(v => v === 0)) {
      finalVel = window.RFDPhysics.deriveVelocity(times, altitudes, 7);
    }

    // Derive acceleration if missing
    let finalAcc = accelerations;
    if (accIdx === -1 || accelerations.every(a => a === 0)) {
      finalAcc = window.RFDPhysics.deriveAcceleration(times, finalVel, 7);
    }

    currentFlight = {
      id: `custom-${Date.now()}`,
      name: `Custom Telemetry: ${fileName}`,
      category: 'CUSTOM',
      rocket: 'User Rocket',
      motor: 'Unknown Motor',
      description: `Parsed ${times.length} telemetry points from uploaded file '${fileName}'.`,
      metadata: {
        dry_mass_kg: null,
        liftoff_mass_kg: null,
        target_apogee_m: Math.max(...altitudes)
      },
      actual: {
        time_s: times,
        altitude_baro_m: altitudes,
        altitude_gps_m: [],
        velocity_z_m_s: finalVel,
        accel_z_m_s2: finalAcc
      },
      sim: null
    };

    updateUI();
    alert(`Successfully parsed and diagnosed '${fileName}' with ${times.length} samples!`);
  }

  function debounce(fn, ms) {
    let timer = null;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), ms);
    };
  }
})();
