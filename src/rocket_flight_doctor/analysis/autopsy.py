"""Diagnóstico de discrepancias entre telemetría medida y simulación / Post-flight discrepancy diagnostics against simulation."""

import pandas as pd
import numpy as np
from typing import List, Optional
from ..models.flight import FlightFinding, FindingSeverity, EvidenceStrength, FlightEvent, EventType


def check_apogee_discrepancy(actual_df: pd.DataFrame, sim_df: Optional[pd.DataFrame], actual_apogee: FlightEvent) -> List[FlightFinding]:
    """Comparar el apogeo medido contra el simulado / Compare measured apogee against simulation."""
    findings = []
    if sim_df is None or sim_df.empty:
        return findings

    if 'altitude_m' not in sim_df.columns:
        return findings

    sim_apogee_m = float(sim_df['altitude_m'].max())

    # We need the actual apogee altitude. Let's find it.
    # The event timestamp gives us the row.
    actual_apogee_m = float(actual_df.loc[actual_df['time_s'] == actual_apogee.timestamp_s, 'altitude_baro_m'].iloc[0])

    diff_m = actual_apogee_m - sim_apogee_m
    diff_pct = (diff_m / sim_apogee_m) * 100 if sim_apogee_m > 0 else 0

    if abs(diff_pct) > 5.0:
        severity = FindingSeverity.MINOR if abs(diff_pct) < 15.0 else FindingSeverity.MODERATE
        direction_es = "menor" if diff_m < 0 else "mayor"
        direction_en = "lower" if diff_m < 0 else "higher"

        description = (
            f"El apogeo medido ({actual_apogee_m:.1f} m) es {abs(diff_pct):.1f}% {direction_es} "
            f"que el simulado ({sim_apogee_m:.1f} m). / "
            f"Measured apogee ({actual_apogee_m:.1f} m) is {abs(diff_pct):.1f}% {direction_en} "
            f"than the simulated apogee ({sim_apogee_m:.1f} m)."
        )

        findings.append(FlightFinding(
            category="TRAJECTORY",
            severity=severity,
            evidence_strength=EvidenceStrength.STRONG,
            title=f"Apogeo {direction_es} que la simulación / Apogee {direction_en} than simulation",
            description=description,
            compatible_with=[
                "Desajuste de configuración en la simulación / Simulation configuration mismatch",
                "Arrastre efectivo diferente / Different effective drag",
                "Masa al despegue diferente / Different liftoff mass",
            ],
        ))

    return findings


def analyze_coast_drag(actual_df: pd.DataFrame, sim_df: pd.DataFrame, burnout: FlightEvent, apogee: FlightEvent) -> List[FlightFinding]:
    """
    Comparar la desaceleración en fase inercial (coast) para evaluar el arrastre / Compare deceleration during coast phase to see if drag is higher or lower than modeled.
    """
    findings = []
    if sim_df is None or sim_df.empty or 'velocity_z_m_s' not in sim_df.columns or 'velocity_z_m_s' not in actual_df.columns:
        return findings

    # Get coast phase data
    coast_actual = actual_df[(actual_df['time_s'] > burnout.timestamp_s) & (actual_df['time_s'] < apogee.timestamp_s)]
    coast_sim = sim_df[(sim_df['time_s'] > burnout.timestamp_s) & (sim_df['time_s'] < apogee.timestamp_s)]

    if coast_actual.empty or coast_sim.empty:
        return findings

    # Compare deceleration (slope of velocity)
    actual_slope = np.polyfit(coast_actual['time_s'], coast_actual['velocity_z_m_s'], 1)[0]
    sim_slope = np.polyfit(coast_sim['time_s'], coast_sim['velocity_z_m_s'], 1)[0]

    # Both should be negative
    if actual_slope < sim_slope * 1.1:  # 10% more deceleration
        findings.append(FlightFinding(
            category="AERODYNAMICS",
            severity=FindingSeverity.MODERATE,
            evidence_strength=EvidenceStrength.MODERATE,
            title="Desaceleración en fase inercial mayor que la simulación / Coast-phase deceleration higher than simulation",
            description=(
                "La velocidad observada diverge de la simulación tras el fin de combustión; la desaceleración es sistemáticamente mayor. / "
                "Observed velocity diverges from simulation after burnout. Deceleration is systematically higher."
            ),
            compatible_with=[
                "Mayor arrastre aerodinámico que el modelado / Higher aerodynamic drag than modeled",
                "Desajuste de densidad atmosférica / Atmospheric-density mismatch",
                "Diferencia en terminación superficial / Surface finish mismatch",
            ],
            start_time_s=burnout.timestamp_s,
            end_time_s=apogee.timestamp_s,
        ))

    return findings


def check_boost_discrepancy(actual_df: pd.DataFrame, sim_df: pd.DataFrame, liftoff: FlightEvent, burnout: FlightEvent) -> List[FlightFinding]:
    """Comparar la velocidad máxima en fase de empuje (boost) / Compare maximum velocity during boost phase."""
    findings = []
    if sim_df is None or sim_df.empty or 'velocity_z_m_s' not in sim_df.columns or 'velocity_z_m_s' not in actual_df.columns:
        return findings

    boost_actual = actual_df[(actual_df['time_s'] > liftoff.timestamp_s) & (actual_df['time_s'] <= burnout.timestamp_s)]
    boost_sim = sim_df[(sim_df['time_s'] > liftoff.timestamp_s) & (sim_df['time_s'] <= burnout.timestamp_s)]

    if boost_actual.empty or boost_sim.empty:
        return findings

    act_max_v = boost_actual['velocity_z_m_s'].max()
    sim_max_v = boost_sim['velocity_z_m_s'].max()

    diff_pct = ((act_max_v - sim_max_v) / sim_max_v) * 100 if sim_max_v > 0 else 0

    if abs(diff_pct) > 5.0:
        direction_es = "menor" if diff_pct < 0 else "mayor"
        direction_en = "lower" if diff_pct < 0 else "higher"
        findings.append(FlightFinding(
            category="PROPULSION",
            severity=FindingSeverity.MODERATE if abs(diff_pct) > 10 else FindingSeverity.MINOR,
            evidence_strength=EvidenceStrength.STRONG,
            title=f"Velocidad en fase de empuje {direction_es} que la simulación / Boost-phase velocity {direction_en} than simulation",
            description=(
                f"La velocidad máxima derivada durante el empuje ({act_max_v:.1f} m/s) es {abs(diff_pct):.1f}% {direction_es} "
                f"que la simulada ({sim_max_v:.1f} m/s). / "
                f"Derived maximum velocity during boost ({act_max_v:.1f} m/s) is {abs(diff_pct):.1f}% {direction_en} "
                f"than simulated ({sim_max_v:.1f} m/s)."
            ),
            compatible_with=[
                "Masa al despegue mayor que la simulada / Heavier liftoff mass than simulated",
                "Bajo rendimiento del motor / Motor underperformance",
                "Lanzamiento no vertical / Non-vertical launch",
                "Artefacto de suavizado del sensor / Sensor smoothing artifact",
            ],
            start_time_s=liftoff.timestamp_s,
            end_time_s=burnout.timestamp_s,
        ))

    return findings
