/**
 * Rocket Flight Doctor (RFD) In-Browser Terminal Shell v2.0.0
 * Command-Line Telemetry & Autopsy Tool (rfd:~$)
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RFDCLI = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  class CLI {
    constructor(container, onAction) {
      this.container = container;
      this.onAction = onAction || (() => {});
      this.currentFlight = null;
      this.currentAutopsy = null;
      this.history = [];
      this.historyIdx = 0;

      this.initUI();
    }

    setFlight(flight, autopsy) {
      this.currentFlight = flight;
      this.currentAutopsy = autopsy;
      this.printLine(`Loaded flight: <b class="text-sky">${flight.name}</b> (${flight.motor})`, 'info');
    }

    initUI() {
      this.container.innerHTML = `
        <div class="cli-output" id="rfdCliOutput"></div>
        <div class="cli-input-line">
          <span class="cli-prompt">rfd:~$</span>
          <input type="text" class="cli-input" id="rfdCliInput" autocomplete="off" spellcheck="false" placeholder="Type 'help' for commands...">
        </div>
      `;

      this.outputEl = this.container.querySelector('#rfdCliOutput');
      this.inputEl = this.container.querySelector('#rfdCliInput');

      this.printWelcome();

      this.inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const val = this.inputEl.value.trim();
          this.inputEl.value = '';
          if (val) {
            this.history.push(val);
            this.historyIdx = this.history.length;
            this.execCommand(val);
          }
        } else if (e.key === 'ArrowUp') {
          if (this.historyIdx > 0) {
            this.historyIdx--;
            this.inputEl.value = this.history[this.historyIdx];
          }
        } else if (e.key === 'ArrowDown') {
          if (this.historyIdx < this.history.length - 1) {
            this.historyIdx++;
            this.inputEl.value = this.history[this.historyIdx];
          } else {
            this.historyIdx = this.history.length;
            this.inputEl.value = '';
          }
        }
      });
    }

    printWelcome() {
      this.printLine('===================================================================', 'muted');
      this.printLine('🚀 <b class="text-sky">Rocket Flight Doctor (RFD) Interactive Shell v2.0.0</b>', 'main');
      this.printLine('Forensic Telemetry Autopsy, Event Chronology & Aerodynamic Auditing', 'muted');
      this.printLine('Type <b class="text-emerald">help</b> for available forensic commands.', 'main');
      this.printLine('===================================================================', 'muted');
    }

    printLine(html, type = 'main') {
      const line = document.createElement('div');
      line.className = `cli-line cli-${type}`;
      line.innerHTML = html;
      this.outputEl.appendChild(line);
      this.outputEl.scrollTop = this.outputEl.scrollHeight;
    }

    execCommand(input) {
      this.printLine(`<span class="text-muted">rfd:~$</span> <b>${input}</b>`, 'cmd');
      const parts = input.trim().split(/\s+/);
      const cmd = parts[0].toLowerCase();
      const args = parts.slice(1);

      switch (cmd) {
        case 'help':
          this.cmdHelp();
          break;
        case 'flights':
        case 'list':
          this.cmdFlights();
          break;
        case 'load':
          this.cmdLoad(args[0]);
          break;
        case 'autopsy':
        case 'diagnose':
          this.cmdAutopsy();
          break;
        case 'events':
          this.cmdEvents();
          break;
        case 'telemetry':
        case 'metrics':
          this.cmdTelemetry();
          break;
        case 'physics':
          this.cmdPhysics();
          break;
        case 'export':
          this.cmdExport();
          break;
        case 'clear':
          this.outputEl.innerHTML = '';
          break;
        case 'about':
          this.printLine('Rocket Flight Doctor v2.0.0 (c) 2026 Loren (@lorenhey) - MIT License.');
          this.printLine('US Standard Atmosphere 1976 model & Savitzky-Golay numerical kinematics.');
          break;
        default:
          this.printLine(`Unknown command: '${cmd}'. Type <b class="text-emerald">help</b> for a list.`, 'error');
          break;
      }
    }

    cmdHelp() {
      this.printLine(`Available Commands:
  <b class="text-emerald">flights</b>        List all benchmark telemetry & flight pathology scenarios
  <b class="text-emerald">load &lt;id&gt;</b>     Load a specific rocket flight into live telemetry engine
  <b class="text-emerald">autopsy</b>       Run technical flight autopsy and root cause diagnostics
  <b class="text-emerald">events</b>        Display chronological flight event detection table
  <b class="text-emerald">telemetry</b>     Display peak altitude, velocity, Mach, and G-force stats
  <b class="text-emerald">physics</b>       Compute standard atmospheric conditions at apogee
  <b class="text-emerald">export</b>        Download JSON autopsy report and telemetry
  <b class="text-emerald">clear</b>         Clear the terminal screen
  <b class="text-emerald">about</b>         Display system credits and version`);
    }

    cmdFlights() {
      if (!window.RFDCatalog) return;
      const list = window.RFDCatalog.getAllFlights();
      let table = `<table class="cli-table"><thead><tr><th>ID</th><th>Scenario</th><th>Motor</th><th>Target Apogee</th></tr></thead><tbody>`;
      list.forEach(f => {
        table += `<tr><td><b>${f.id}</b></td><td>${f.name}</td><td>${f.motor}</td><td>${f.apogeeTargetM} m</td></tr>`;
      });
      table += `</tbody></table>`;
      this.printLine(table);
      this.printLine(`Use <b class="text-emerald">load &lt;id&gt;</b> to inspect any flight.`);
    }

    cmdLoad(id) {
      if (!id) {
        this.printLine(`Please provide a flight ID. Example: <b class="text-sky">load benchmark-nominal-dual-deploy</b>`, 'warn');
        return;
      }
      if (!window.RFDCatalog) return;
      const flight = window.RFDCatalog.getFlightById(id);
      if (flight) {
        this.onAction('load', flight);
      } else {
        this.printLine(`Flight ID '${id}' not found. Type <b class="text-emerald">flights</b> to list available IDs.`, 'error');
      }
    }

    cmdAutopsy() {
      if (!this.currentAutopsy) {
        this.printLine('No flight loaded.', 'warn');
        return;
      }
      const aut = this.currentAutopsy;
      this.printLine(`<b>Flight Autopsy:</b> <span class="text-sky">${this.currentFlight.name}</span>`);
      this.printLine(`Overall Verdict: <b>${aut.verdict}</b> (Health Score: <b>${aut.healthScore}/100</b>)`);
      this.printLine('-------------------------------------------------------------------', 'muted');

      aut.findings.forEach((f, i) => {
        const col = f.severity === 'CRITICAL' ? 'text-rose' : (f.severity === 'MAJOR' ? 'text-amber' : 'text-sky');
        this.printLine(`<b>${i + 1}. [${f.category}] ${f.title}</b> (<span class="${col}">${f.severity}</span>, Evidence: ${f.strength})`);
        this.printLine(`   ${f.description}`, 'muted');
        if (f.rootCauses && f.rootCauses.length > 0) {
          this.printLine(`   <i>Compatible Root Causes:</i>`);
          f.rootCauses.forEach(rc => {
            this.printLine(`     • ${rc}`, 'muted');
          });
        }
      });
    }

    cmdEvents() {
      if (!this.currentAutopsy || !this.currentAutopsy.events) return;
      const evs = this.currentAutopsy.events;
      let table = `<table class="cli-table"><thead><tr><th>Event</th><th>Timestamp (s)</th><th>Provenance</th><th>Details</th></tr></thead><tbody>`;
      evs.forEach(e => {
        table += `<tr><td><b>${e.name}</b></td><td>${e.time_s.toFixed(2)} s</td><td>${e.provenance}</td><td>${e.description}</td></tr>`;
      });
      table += `</tbody></table>`;
      this.printLine(table);
    }

    cmdTelemetry() {
      if (!this.currentAutopsy || !this.currentAutopsy.metrics) return;
      const m = this.currentAutopsy.metrics;
      let table = `<table class="cli-table"><thead><tr><th>Parameter</th><th>Value</th><th>Unit</th></tr></thead><tbody>`;
      table += `<tr><td>Max Altitude (Baro)</td><td><b>${m.maxAltBaro}</b></td><td>m AGL</td></tr>`;
      table += `<tr><td>Max Altitude (GPS)</td><td><b>${m.maxAltGps}</b></td><td>m AGL</td></tr>`;
      table += `<tr><td>Max Vertical Velocity</td><td><b>${m.maxVelocity}</b></td><td>m/s</td></tr>`;
      table += `<tr><td>Max Mach Number</td><td><b>${m.maxMach}</b></td><td>Mach</td></tr>`;
      table += `<tr><td>Max G-Force Load</td><td><b>${m.maxGForce}</b></td><td>G</td></tr>`;
      table += `<tr><td>Max Dynamic Pressure (q)</td><td><b>${m.maxDynamicPressurePa}</b></td><td>Pa</td></tr>`;
      table += `<tr><td>Boost Burn Time</td><td><b>${m.boostDuration}</b></td><td>s</td></tr>`;
      table += `<tr><td>Coast Duration</td><td><b>${m.coastDuration}</b></td><td>s</td></tr>`;
      table += `<tr><td>Touchdown Descent Rate</td><td><b>${m.terminalDescentRate}</b></td><td>m/s</td></tr>`;
      table += `</tbody></table>`;
      this.printLine(table);
    }

    cmdPhysics() {
      if (!this.currentAutopsy || !window.RFDPhysics) return;
      const alt = this.currentAutopsy.metrics.maxAltBaro;
      const p = window.RFDPhysics.altitudeToPressure(alt);
      const tempK = window.RFDPhysics.getTemperature(alt);
      const tempC = tempK - 273.15;
      const cs = window.RFDPhysics.getSpeedOfSound(alt);
      const rho = window.RFDPhysics.getAirDensity(alt);

      this.printLine(`<b>Atmospheric Conditions at Apogee (${alt.toFixed(1)} m AGL):</b>`);
      this.printLine(`  • Ambient Pressure:   <b>${(p / 100).toFixed(1)} hPa</b> (${p.toFixed(0)} Pa)`);
      this.printLine(`  • Ambient Temperature:<b>${tempC.toFixed(1)} °C</b> (${tempK.toFixed(1)} K)`);
      this.printLine(`  • Speed of Sound:    <b>${cs.toFixed(1)} m/s</b> (${(cs * 3.6).toFixed(1)} km/h)`);
      this.printLine(`  • Air Density (ρ):    <b>${rho.toFixed(4)} kg/m³</b> (Rel: ${(rho / 1.225 * 100).toFixed(1)}% of sea level)`);
    }

    cmdExport() {
      if (!this.currentFlight) return;
      this.onAction('export', { format: 'json', flight: this.currentFlight });
      this.printLine(`Exporting telemetry data and autopsy report to JSON...`, 'info');
    }
  }

  return { CLI };
});
