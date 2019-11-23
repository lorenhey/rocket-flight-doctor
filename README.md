# rocket-flight-doctor

[Español](#español) · [English](#english)

---

## Español

Análisis post-vuelo de telemetría y comparación con simulaciones para cohetería deportiva y de alta potencia (motores comerciales certificados).

Procesa registros de vuelo (AltOS, OpenRocket o CSV genérico), detecta eventos de vuelo y compara las trayectorias medidas contra los datos de simulación para cuantificar discrepancias en empuje (*boost*), vuelo inercial (*coast*) y apogeo.

### Características

- Parsers CSV para exportaciones de OpenRocket, registros de AltOS y archivos de telemetría genéricos
- Cálculo de altitud a partir de presión y número de Mach según la Atmósfera Estándar de EE. UU. de 1976
- Diferenciación numérica mediante filtro de Savitzky-Golay para velocidad y aceleración vertical
- Detección de eventos (despegue, fin de combustión y apogeo)
- Verificación de discrepancias frente a la simulación (apogeo, velocidad en fase de empuje y desaceleración en fase inercial)
- CLI (`inspect`, `demo`, `gui`) y visor de escritorio en PySide6 / PyQtGraph

### Instalación

Requiere Python 3.12+ y [uv](https://github.com/astral-sh/uv):

```bash
git clone https://github.com/lorenhey/rocket-flight-doctor.git
cd rocket-flight-doctor
uv sync --dev
```

### Uso

```bash
uv run rocket-flight-doctor demo
uv run rocket-flight-doctor inspect path/to/flight.csv
uv run rocket-flight-doctor gui
```

### Pruebas

```bash
uv run pytest tests/ -v
```

### Licencia

Dedicado al dominio público bajo [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/). Ver [LICENSE](LICENSE). Las dependencias externas listadas en `pyproject.toml` conservan sus propias licencias.

---

## English

Post-flight telemetry analysis and simulation comparison for sport and high-power rocketry (commercial certified motors).

Parses recorded flight logs (AltOS, OpenRocket, or generic CSV), detects flight events, and compares measured trajectories against simulation data to quantify boost, coast, and apogee discrepancies.

### Features

- CSV parsers for OpenRocket exports, AltOS logs, and generic telemetry files
- US Standard Atmosphere 1976 pressure-to-altitude and Mach calculations
- Savitzky-Golay numerical differentiation for vertical velocity and acceleration
- Event detection (liftoff, burnout, apogee)
- Discrepancy checks against simulation (apogee, boost velocity, coast deceleration)
- CLI (`inspect`, `demo`, `gui`) and PySide6 / PyQtGraph desktop viewer

### Installation

Requires Python 3.12+ and [uv](https://github.com/astral-sh/uv):

```bash
git clone https://github.com/lorenhey/rocket-flight-doctor.git
cd rocket-flight-doctor
uv sync --dev
```

### Usage

```bash
uv run rocket-flight-doctor demo
uv run rocket-flight-doctor inspect path/to/flight.csv
uv run rocket-flight-doctor gui
```

### Tests

```bash
uv run pytest tests/ -v
```

### License

Dedicated to the public domain under [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/). See [LICENSE](LICENSE). External dependencies listed in `pyproject.toml` retain their own licenses.
