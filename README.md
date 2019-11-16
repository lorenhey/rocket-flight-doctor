# rocket-flight-doctor

Post-flight technical autopsy and telemetry discrepancy analysis for sport and high-power rocketry flown with certified commercial motors.

Live browser tool (static, zero backend, zero CDN dependencies):
[https://lorenhey.github.io/rocket-flight-doctor/](https://lorenhey.github.io/rocket-flight-doctor/)

---

## Problem and Scope

When a sport or high-power rocket departs from its OpenRocket prediction, deploys recovery early, or descends ballistically, inspecting raw altitude plots rarely separates measurement facts from causal hypotheses.

`rocket-flight-doctor` reconstructs a flight from recorded telemetry and compares it against reference simulation data to answer two questions:

1. **Where did actual flight behavior diverge from prediction?**
2. **Which physical hypotheses are compatible with the observed evidence?**

All reported quantities and findings explicitly separate provenance into `MEASURED`, `DERIVED`, `INFERRED`, `HYPOTHESIS`, and `UNKNOWN`.

This project is strictly limited to post-flight analysis of sport/model and high-power rocketry flights using commercial certified motors. It does not perform motor design, propellant formulation, or guidance/targeting.

---

## Browser Telemetry Dossier (`index.html`)

The static web interface runs entirely client-side using vanilla HTML, CSS, Canvas 2D, and native MathML (no external CDNs or build step):

- **Observed vs. Simulation Summary**: Vehicle snapshot and unified SI comparison table (`Observed`, `Simulation`, `Delta`, `Provenance`). Missing fields are reported as `UNKNOWN`.
- **Synchronized 3-Tier Telemetry Strip-Chart**: Altitude AGL (barometric, GPS, and simulation reference), derived/measured vertical velocity with Mach 1 reference, and axial IMU acceleration with non-overlapping event markers and interactive cursor readout.
- **Actual − Simulation Residuals**: Synchronized `Δh(t)` and `Δv(t)` plots with automatic ascent divergence onset detection.
- **Forensic Findings & Event Chronology**: Separates observed facts from compatible hypotheses (`boost velocity deficit`, `coast aerodynamic drag excess`, `transonic static-port barometric Mach dip`, `early high-speed deployment shock`, `ballistic / impaired descent`, and `apogee discrepancy`).
- **Local File Import**: Load AltOS, OpenRocket, or generic telemetry CSV/JSON files directly in the browser, optionally attach an OpenRocket CSV simulation for residual comparison, and export JSON or plain-text summaries.
- **Appearance Toggle**: `System` / `Dark` / `Light` selector (defaults to `System` via `prefers-color-scheme`) using classic black-and-white themes.

### Reference Datasets Included

Six physically integrated flight datasets are included to demonstrate normal and anomalous flight signatures:

1. `benchmark-nominal-dual-deploy` — 98 mm L-class dual-deploy flight matching simulation within ~1%.
2. `pathology-early-ejection-high-speed` — Short delay charge firing while ascending at high speed, producing severe opening shock and shredded canopy descent.
3. `pathology-lawn-dart-no-deploy` — Nominal ascent followed by complete ejection failure and ballistic ground impact.
4. `pathology-motor-underburn` — -23% boost impulse deficit diverging immediately during powered ascent while coast deceleration matches simulation.
5. `pathology-baro-mach-dip` — Supersonic flight showing a localized +75 m barometric static-port artifact near Mach 1 while GPS tracks the true trajectory.
6. `pathology-high-coast-drag-fin-flutter` — Nominal boost followed by elevated coast deceleration isolating excess aerodynamic drag.

---

## Physical Formulations

All calculations use SI units:

- **US Standard Atmosphere 1976 (Troposphere, `h < 11 km`)**: Barometric altitude `h(P)`, ambient pressure `P(h)`, temperature `T(h)`, local speed of sound `c_s(h)`, and air density `ρ(h)`.
- **Aerodynamic Drag & Dynamic Pressure**: `q = 0.5 * ρ(h) * v²`, `F_D = q * C_D * A`.
- **Local Mach Number**: `M = |v| / sqrt(γ * R_spec * T(h))`.
- **Parachute Terminal Velocity**: `v_t = sqrt(2 * m * g_0 / (ρ(h) * C_D,chute * A_chute))`.
- **Numerical Kinematics**: Savitzky-Golay filtering and differentiation in Python (`scipy.signal.savgol_filter`), central-difference with moving-average smoothing in browser JS.

---

## Local Python Package, CLI, and Desktop GUI

The repository also includes the Python package (`src/rocket_flight_doctor/`) with Pydantic models, Pandera DataFrame validation, parsers for OpenRocket CSV, AltOS CSV, and generic CSV, a Typer CLI, and an offline PySide6 / PyQtGraph desktop viewer.

### Setup

Install with [uv](https://github.com/astral-sh/uv) (requires Python 3.12+):

```bash
git clone https://github.com/lorenhey/rocket-flight-doctor.git
cd rocket-flight-doctor
uv sync --dev
```

### Usage

```bash
# Run synthetic flight diagnostic demo
uv run rocket-flight-doctor demo

# Inspect a local telemetry CSV file
uv run rocket-flight-doctor inspect path/to/telemetry.csv

# Launch the offline PySide6 / PyQtGraph desktop application
uv run rocket-flight-doctor gui
```

### Tests

```bash
uv run pytest tests/ -v
```

---

## Public Domain Dedication (CC0 1.0 Universal)

All original source code, browser interface (`index.html`, `css/`, `js/`), Python modules (`src/`), tests (`tests/`), reference datasets, and documentation in this repository are dedicated to the public domain under **CC0 1.0 Universal (Public Domain Dedication)**.

- Summary: [https://creativecommons.org/publicdomain/zero/1.0/](https://creativecommons.org/publicdomain/zero/1.0/)
- Full legal text: [LICENSE](LICENSE)

Third-party Python dependencies declared in `pyproject.toml` and locked in `uv.lock` (such as NumPy, SciPy, Pandas, Pydantic, Pandera, Pint, PySide6, PyQtGraph, Matplotlib, and Typer) are not vendored in this repository and remain subject to their respective upstream licenses.
