# Rocket Flight Doctor (RFD) v2.0.0

[![Live Demo](https://img.shields.io/badge/GitHub%20Pages-Live%20Telemetry%20Workbench-38bdf8?style=for-the-badge&logo=github)](https://lorenhey.github.io/rocket-flight-doctor/)
[![Tests](https://img.shields.io/badge/Tests-Passing%20100%25-brightgreen?style=for-the-badge)](https://github.com/lorenhey/rocket-flight-doctor/actions)
[![Python](https://img.shields.io/badge/Python-3.12%2B-blue?style=for-the-badge&logo=python)](https://www.python.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](LICENSE)

An interactive, browser-based flight telemetry visualizer, numerical kinematics engine, and technical root-cause autopsy system for experimental and high-power rocketry.

Access the interactive zero-backend telemetry workbench directly in your browser:
👉 **[https://lorenhey.github.io/rocket-flight-doctor/](https://lorenhey.github.io/rocket-flight-doctor/)**

---

## 🎯 What is Rocket Flight Doctor?

When an experimental rocket flight does not reach its simulated apogee, shreds a parachute, or impacts the ground ballistically, amateur and collegiate rocketry teams often lack a structured forensic methodology to identify root causes.

**Rocket Flight Doctor** treats telemetry like an air-crash investigation:
1. **Event Chronology**: Reconstructs exact physical milestones (Liftoff, Burnout, Apogee, Drogue Ejection, Main Deployment, Touchdown).
2. **Discrepancy Analysis**: Compares actual sensor recordings (barometric altitude, GPS, axial accelerometer) against OpenRocket or RASAero simulations.
3. **Forensic Findings Engine**: Evaluates evidence strength (`STRONG`, `MODERATE`, `INFERRED`) and generates compatible root-cause hypotheses (e.g., motor impulse deficit, aeroelastic fin flutter, premature delay grain burnout, static port transonic pressure spikes, or ballistic parachute failure).

---

## 🚀 Key Features in v2.0.0

### 1. Zero-Backend Browser Telemetry Workbench
- Runs 100% client-side in semantic HTML5, responsive CSS, KaTeX formulas, and HTML5 Canvas 2D.
- Drag-and-drop CSV parser supporting **Altus Metrum (AltOS)**, **OpenRocket CSV export**, and generic flight logger files.
- Generates instant post-flight autopsy reports and exports full telemetry audits to JSON.

### 2. Multi-Panel Canvas 2D Visualizers
- **3-Tier Synchronized Telemetry HUD**:
  - **Altitude** $h(t)$: Barometric MSL/AGL vs. GPS altitude vs. OpenRocket simulated curve.
  - **Vertical Velocity** $v(t)$: Derived numerical velocity ($dz/dt$) with Savitzky-Golay filtering + Mach 1 sound barrier reference.
  - **Axial Acceleration** $a(t)$: High-G IMU sensor trace with launch transient and deployment shock pulses.
  - Interactive crosshair tracking with floating telemetry HUD box on mouse hover.
- **2D Trajectory Arc**: Longitudinal flight trajectory mapping altitude vs. flight phase (Boost in red, Coast in cyan, Drogue descent in purple, Main descent in green).
- **Aerospace HUD Dials**: Circular needle gauges for Max G-force, Peak Mach number, Apogee Altitude, and Touchdown Descent Velocity.

### 3. In-Browser CLI (`rfd:~$`)
Embedded terminal shell with command autocomplete and history:
- `help` — List available commands
- `flights` — List all benchmark flight scenarios
- `load <id>` — Load a flight into the telemetry engine
- `autopsy` — Print detailed forensic root-cause findings
- `events` — Display chronological event detection table
- `telemetry` — Display numeric flight statistics
- `physics` — Compute US Standard Atmosphere 1976 properties at apogee
- `export` — Download JSON telemetry & diagnosis report

---

## 📐 Mathematical & Aerodynamic Foundations

### 1. US Standard Atmosphere 1976 Barometric Altitude
For flights within the troposphere ($h < 11,000\text{ m}$):
$$h = \frac{T_0}{L_b} \left[ \left(\frac{P}{P_0}\right)^{-\frac{R^* L_b}{g_0 M}} - 1 \right]$$
Where $T_0 = 288.15\text{ K}$, $P_0 = 101325\text{ Pa}$, $L_b = -0.0065\text{ K/m}$, $g_0 = 9.80665\text{ m/s}^2$, $R^* = 8.31432\text{ J/(mol}\cdot\text{K)}$, and $M = 0.0289644\text{ kg/mol}$.

### 2. Aerodynamic Drag Force & Dynamic Pressure
$$F_D = \frac{1}{2} \rho(h) v^2 C_D A = q \cdot C_D A, \qquad q = \frac{1}{2} \rho(h) v^2$$
When recovery charges fire prematurely at high speed ($v > 30\text{ m/s}$), high dynamic pressure $q$ induces severe mechanical shock loads, resulting in shredded canopy cloth or sheared attachment hardware.

### 3. Mach Number & Compressibility
$$M = \frac{v}{c_s(h)} = \frac{v}{\sqrt{\gamma R_{\text{spec}} T(h)}}$$
In the transonic region ($0.8 < M < 1.2$), expansion shock detachment across static sensing ports creates localized vacuum spikes, falsely triggering premature barometric apogee detection.

### 4. Parachute Terminal Descent Velocity
$$v_{\text{terminal}} = \sqrt{\frac{2 m g}{\rho(h) C_{D,\text{chute}} A_{\text{chute}}}}$$
Safe touchdown velocities require $v_{\text{terminal}} \le 4.5 - 6.0\text{ m/s}$. Terminal rates exceeding $35\text{ m/s}$ indicate complete parachute deployment failure ("lawn dart").

---

## 🔬 Benchmark Scenarios Included

1. **`benchmark-nominal-dual-deploy`**: L-Class high-power rocket reaching 1845m ($M=0.82$), drogue at apogee, main at 250m, soft touchdown at $-5.5\text{ m/s}$. Verdict: `HEALTHY` (Score 100/100).
2. **`pathology-early-ejection-high-speed`**: Short delay grain ignited 5.1s before apogee at $112\text{ m/s}$ ($q = 7200\text{ Pa}$), producing a $-18.8\text{ G}$ shock and shredded parachute. Verdict: `CRITICAL FAILURE` (Score 25/100).
3. **`pathology-lawn-dart-no-deploy`**: Total ejection failure. Rocket reached 815m and plunged into ballistic free-fall impacting at $-125\text{ m/s}$. Verdict: `CATASTROPHIC FAILURE` (Score 0/100).
4. **`pathology-motor-underburn`**: Reloadable solid motor delivered 23% lower total impulse due to nozzle throat erosion; burnout velocity was $57\text{ m/s}$ vs $87\text{ m/s}$ simulated. Verdict: `PROPULSION DEFICIT` (Score 65/100).
5. **`pathology-baro-mach-dip`**: Transonic flight ($M=1.32$). Airframe static port suffered expansion wave detachment, causing a $+65\text{m}$ false barometric surge. Verdict: `TRANSONIC SENSOR ARTIFACT` (Score 55/100).
6. **`pathology-high-coast-drag-fin-flutter`**: Aeroelastic fin flutter during coast induced +42% parasitic drag over OpenRocket predictions, collapsing apogee from 1195m to 885m. Verdict: `AERODYNAMIC DRAG EXCESS` (Score 62/100).

---

## 🛠️ Local Python Development & CLI

Install dependencies via [uv](https://github.com/astral-sh/uv):

```bash
git clone https://github.com/lorenhey/rocket-flight-doctor.git
cd rocket-flight-doctor
uv venv
uv pip install -e ".[dev]"
```

Run test suite:
```bash
pytest tests/ -v
```

Run CLI tools:
```bash
# Run synthetic flight demo and forensic autopsy
rocket-flight-doctor demo

# Inspect flight telemetry CSV
rocket-flight-doctor inspect flight_data.csv

# Launch desktop PySide6 GUI
rocket-flight-doctor gui
```

---

## 📄 License

MIT License &bull; Copyright &copy; 2026 Loren (`lorenhey`).
