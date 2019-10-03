import pandas as pd
import numpy as np
import pytest
from rocket_flight_doctor.analysis.events import (
    detect_liftoff,
    detect_burnout,
    detect_apogee
)
from rocket_flight_doctor.analysis.synthetic import generate_synthetic_flight
from rocket_flight_doctor.analysis.autopsy import (
    check_apogee_discrepancy,
    analyze_coast_drag,
    check_boost_discrepancy
)
from rocket_flight_doctor.physics.kinematics import derive_velocity

def test_event_detection_synthetic():
    act_df, sim_df = generate_synthetic_flight()
    
    liftoff = detect_liftoff(act_df)
    assert liftoff is not None
    assert np.isclose(liftoff.timestamp_s, 0.0, atol=0.5)
    
    burnout = detect_burnout(act_df, liftoff.timestamp_s)
    assert burnout is not None
    assert 1.0 <= burnout.timestamp_s <= 2.5
    
    apogee = detect_apogee(act_df)
    assert apogee is not None
    assert apogee.timestamp_s > burnout.timestamp_s

def test_autopsy_diagnostics():
    act_df, sim_df = generate_synthetic_flight()
    act_df['velocity_z_m_s'] = derive_velocity(act_df['time_s'].values, act_df['altitude_baro_m'].values)
    
    liftoff = detect_liftoff(act_df)
    burnout = detect_burnout(act_df, liftoff.timestamp_s)
    apogee = detect_apogee(act_df)
    
    findings = []
    findings.extend(check_apogee_discrepancy(act_df, sim_df, apogee))
    findings.extend(analyze_coast_drag(act_df, sim_df, burnout, apogee))
    findings.extend(check_boost_discrepancy(act_df, sim_df, liftoff, burnout))
    
    assert len(findings) >= 1
    titles = [f.title for f in findings]
    assert any("Apogee" in t for t in titles)
