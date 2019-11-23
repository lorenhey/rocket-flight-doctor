"""Ventana principal de escritorio en PySide6 / PyQtGraph / PySide6 / PyQtGraph desktop main window."""

import sys
from pathlib import Path
from PySide6.QtWidgets import (
    QApplication, QMainWindow, QWidget, QVBoxLayout,
    QHBoxLayout, QLabel, QListWidget, QSplitter,
    QFileDialog, QPushButton,
)
from PySide6.QtCore import Qt
import pyqtgraph as pg

from ..parsers import get_parser_for_file
from ..analysis.events import detect_liftoff, detect_burnout, detect_apogee
from ..physics.kinematics import derive_velocity
from ..analysis.autopsy import check_apogee_discrepancy, analyze_coast_drag, check_boost_discrepancy


UI_STRINGS = {
    "es": {
        "window_title": "Rocket Flight Doctor — Análisis post-vuelo",
        "btn_load": "Cargar datos de vuelo",
        "btn_sim": "Cargar simulación",
        "btn_demo": "Cargar demo sintética",
        "findings_header": "<b>Hallazgos del análisis post-vuelo</b>",
        "alt_title": "Altitud vs Tiempo",
        "alt_label": "Altitud",
        "vel_title": "Velocidad vs Tiempo",
        "vel_label": "Velocidad",
        "acc_title": "Aceleración vs Tiempo",
        "acc_label": "Aceleración",
        "dlg_flight": "Abrir CSV de telemetría",
        "dlg_sim": "Abrir CSV de simulación",
        "dlg_filter": "Archivos CSV (*.csv)",
        "measured_alt": "Altitud medida",
        "measured_vel": "Velocidad medida",
        "measured_acc": "Aceleración medida",
        "sim_alt": "Altitud simulada",
        "sim_vel": "Velocidad simulada",
        "sim_acc": "Aceleración simulada",
    },
    "en": {
        "window_title": "Rocket Flight Doctor — Autopsy",
        "btn_load": "Load Flight Data",
        "btn_sim": "Load Simulation",
        "btn_demo": "Load Synthetic Demo",
        "findings_header": "<b>Flight Autopsy Findings</b>",
        "alt_title": "Altitude vs Time",
        "alt_label": "Altitude",
        "vel_title": "Velocity vs Time",
        "vel_label": "Velocity",
        "acc_title": "Acceleration vs Time",
        "acc_label": "Acceleration",
        "dlg_flight": "Open Telemetry CSV",
        "dlg_sim": "Open Simulation CSV",
        "dlg_filter": "CSV Files (*.csv)",
        "measured_alt": "Measured Altitude",
        "measured_vel": "Measured Velocity",
        "measured_acc": "Measured Acceleration",
        "sim_alt": "Sim Altitude",
        "sim_vel": "Sim Velocity",
        "sim_acc": "Sim Acceleration",
    },
}


class FlightDoctorWindow(QMainWindow):
    def __init__(self, lang: str = "es"):
        super().__init__()
        self.lang = lang if lang in UI_STRINGS else "es"
        self.resize(1200, 800)

        self.flight_df = None
        self.sim_df = None

        self.setup_ui()
        self.apply_language()

    def _tr(self, key: str) -> str:
        return UI_STRINGS[self.lang][key]

    def setup_ui(self):
        main_widget = QWidget()
        self.setCentralWidget(main_widget)
        layout = QHBoxLayout(main_widget)

        splitter = QSplitter(Qt.Horizontal)
        layout.addWidget(splitter)

        # Left Panel (Autopsy & Controls)
        left_panel = QWidget()
        left_layout = QVBoxLayout(left_panel)

        # Language switcher (ES first, EN second)
        lang_row = QHBoxLayout()
        self.btn_lang_es = QPushButton("ES")
        self.btn_lang_en = QPushButton("EN")
        self.btn_lang_es.setCheckable(True)
        self.btn_lang_en.setCheckable(True)
        self.btn_lang_es.clicked.connect(lambda: self.set_language("es"))
        self.btn_lang_en.clicked.connect(lambda: self.set_language("en"))
        lang_row.addWidget(self.btn_lang_es)
        lang_row.addWidget(self.btn_lang_en)
        left_layout.addLayout(lang_row)

        self.btn_load = QPushButton()
        self.btn_load.clicked.connect(self.load_flight_data)
        left_layout.addWidget(self.btn_load)

        self.btn_sim = QPushButton()
        self.btn_sim.clicked.connect(self.load_sim_data)
        left_layout.addWidget(self.btn_sim)

        self.btn_demo = QPushButton()
        self.btn_demo.clicked.connect(self.load_demo)
        left_layout.addWidget(self.btn_demo)

        self.findings_label = QLabel()
        left_layout.addWidget(self.findings_label)
        self.findings_list = QListWidget()
        self.findings_list.setWordWrap(True)
        left_layout.addWidget(self.findings_list)

        # Right Panel (Plots)
        right_panel = QWidget()
        right_layout = QVBoxLayout(right_panel)

        self.plot_widget = pg.GraphicsLayoutWidget()
        right_layout.addWidget(self.plot_widget)

        # Setup plots
        self.p_alt = self.plot_widget.addPlot(row=0, col=0)
        self.p_vel = self.plot_widget.addPlot(row=1, col=0)
        self.p_vel.setXLink(self.p_alt)
        self.p_acc = self.plot_widget.addPlot(row=2, col=0)
        self.p_acc.setXLink(self.p_alt)

        # Shared X axis line
        self.vLine1 = pg.InfiniteLine(angle=90, movable=False)
        self.vLine2 = pg.InfiniteLine(angle=90, movable=False)
        self.vLine3 = pg.InfiniteLine(angle=90, movable=False)
        self.p_alt.addItem(self.vLine1)
        self.p_vel.addItem(self.vLine2)
        self.p_acc.addItem(self.vLine3)

        self.proxy = pg.SignalProxy(self.p_alt.scene().sigMouseMoved, rateLimit=60, slot=self.mouseMoved)

        splitter.addWidget(left_panel)
        splitter.addWidget(right_panel)
        splitter.setSizes([300, 900])

    def set_language(self, lang: str):
        if lang in UI_STRINGS:
            self.lang = lang
            self.apply_language()
            if self.flight_df is not None:
                self.update_analysis()

    def apply_language(self):
        self.setWindowTitle(self._tr("window_title"))
        self.btn_lang_es.setChecked(self.lang == "es")
        self.btn_lang_en.setChecked(self.lang == "en")
        self.btn_load.setText(self._tr("btn_load"))
        self.btn_sim.setText(self._tr("btn_sim"))
        self.btn_demo.setText(self._tr("btn_demo"))
        self.findings_label.setText(self._tr("findings_header"))
        self.p_alt.setTitle(self._tr("alt_title"))
        self.p_alt.setLabel('left', self._tr("alt_label"), units='m')
        self.p_vel.setTitle(self._tr("vel_title"))
        self.p_vel.setLabel('left', self._tr("vel_label"), units='m/s')
        self.p_acc.setTitle(self._tr("acc_title"))
        self.p_acc.setLabel('left', self._tr("acc_label"), units='m/s²')

    def mouseMoved(self, evt):
        pos = evt[0]
        if self.p_alt.sceneBoundingRect().contains(pos):
            mousePoint = self.p_alt.vb.mapSceneToView(pos)
            x = mousePoint.x()
            self.vLine1.setPos(x)
            self.vLine2.setPos(x)
            self.vLine3.setPos(x)

    def load_flight_data(self):
        file_path, _ = QFileDialog.getOpenFileName(
            self, self._tr("dlg_flight"), "", self._tr("dlg_filter")
        )
        if file_path:
            parser = get_parser_for_file(Path(file_path))
            self.flight_df = parser.parse(Path(file_path))
            self.update_analysis()

    def load_sim_data(self):
        file_path, _ = QFileDialog.getOpenFileName(
            self, self._tr("dlg_sim"), "", self._tr("dlg_filter")
        )
        if file_path:
            # For simplicity, assuming OpenRocket parser
            from ..parsers.openrocket import OpenRocketParser
            parser = OpenRocketParser()
            self.sim_df = parser.parse(Path(file_path))
            self.update_analysis()

    def load_demo(self):
        from ..analysis.synthetic import generate_synthetic_flight
        self.flight_df, self.sim_df = generate_synthetic_flight()
        self.update_analysis()

    def update_analysis(self):
        if self.flight_df is None:
            return

        self.p_alt.clear()
        self.p_vel.clear()
        self.p_acc.clear()

        self.findings_list.clear()
        self.p_alt.addItem(self.vLine1)
        self.p_vel.addItem(self.vLine2)
        self.p_acc.addItem(self.vLine3)

        df = self.flight_df.copy()

        # Ensure derived metrics
        if 'velocity_z_m_s' not in df.columns and 'altitude_baro_m' in df.columns:
            df['velocity_z_m_s'] = derive_velocity(df['time_s'].values, df['altitude_baro_m'].values)

        liftoff = detect_liftoff(df)
        if liftoff:
            df['time_s'] -= liftoff.timestamp_s

        burnout = detect_burnout(df, 0.0) if liftoff else None
        apogee = detect_apogee(df)

        # Plot flight
        t = df['time_s'].values
        if 'altitude_baro_m' in df.columns:
            self.p_alt.plot(t, df['altitude_baro_m'].values, pen='y', name=self._tr("measured_alt"))
        if 'velocity_z_m_s' in df.columns:
            self.p_vel.plot(t, df['velocity_z_m_s'].values, pen='y', name=self._tr("measured_vel"))
        if 'accel_z_m_s2' in df.columns:
            self.p_acc.plot(t, df['accel_z_m_s2'].values, pen='y', name=self._tr("measured_acc"))

        # Plot sim
        if self.sim_df is not None:
            st = self.sim_df['time_s'].values
            if 'altitude_m' in self.sim_df.columns:
                self.p_alt.plot(
                    st, self.sim_df['altitude_m'].values,
                    pen=pg.mkPen('c', style=Qt.DashLine), name=self._tr("sim_alt")
                )
            if 'velocity_z_m_s' in self.sim_df.columns:
                self.p_vel.plot(
                    st, self.sim_df['velocity_z_m_s'].values,
                    pen=pg.mkPen('c', style=Qt.DashLine), name=self._tr("sim_vel")
                )
            if 'acceleration_z_m_s2' in self.sim_df.columns:
                self.p_acc.plot(
                    st, self.sim_df['acceleration_z_m_s2'].values,
                    pen=pg.mkPen('c', style=Qt.DashLine), name=self._tr("sim_acc")
                )

            # Autopsy
            findings = []
            if apogee:
                findings.extend(check_apogee_discrepancy(df, self.sim_df, apogee))
            if burnout and apogee:
                findings.extend(analyze_coast_drag(df, self.sim_df, burnout, apogee))
            if liftoff and burnout:
                findings.extend(check_boost_discrepancy(df, self.sim_df, liftoff, burnout))

            for f in findings:
                self.findings_list.addItem(f"{f.severity.value}: {f.title}\n{f.description}")


def launch_gui():
    app = QApplication(sys.argv)
    window = FlightDoctorWindow()
    window.show()
    sys.exit(app.exec())
