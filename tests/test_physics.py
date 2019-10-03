import numpy as np
import pytest
from rocket_flight_doctor.physics.atmosphere import (
    pressure_to_altitude,
    altitude_to_pressure,
    calculate_mach_number,
    P0,
    T0
)
from rocket_flight_doctor.physics.kinematics import (
    derive_velocity,
    derive_acceleration,
    smooth_series
)

def test_atmosphere_sea_level():
    p = np.array([P0])
    h = pressure_to_altitude(p, p_ref=P0, t_ref=T0)
    assert np.isclose(h[0], 0.0, atol=1e-3)

def test_atmosphere_roundtrip():
    altitudes = np.array([0.0, 100.0, 500.0, 1000.0, 2500.0])
    pressures = altitude_to_pressure(altitudes, p_ref=P0, t_ref=T0)
    recalculated = pressure_to_altitude(pressures, p_ref=P0, t_ref=T0)
    assert np.allclose(altitudes, recalculated, atol=0.1)

def test_mach_number():
    speed_sound_expected = np.sqrt(1.4 * (8.31432 / 0.0289644) * 288.15)
    mach = calculate_mach_number(np.array([speed_sound_expected]), temperature_k=T0)
    assert np.isclose(mach[0], 1.0, atol=1e-3)
    
    mach_subsonic = calculate_mach_number(np.array([170.0]), temperature_k=T0)
    assert mach_subsonic[0] < 0.6

def test_derive_velocity_and_acceleration():
    t = np.linspace(0, 10, 101) # dt = 0.1
    # h = 0.5 * a * t^2 with a = 10 m/s^2 -> v = 10 * t, a = 10
    h = 0.5 * 10.0 * (t ** 2)
    v = derive_velocity(t, h, window_length=9, polyorder=2)
    
    # Check middle points (avoiding edge effects)
    assert np.allclose(v[10:90], 10.0 * t[10:90], atol=0.5)
    
    a = derive_acceleration(t, v, window_length=9, polyorder=2)
    assert np.allclose(a[15:85], 10.0, atol=0.8)

def test_smooth_series():
    data = np.array([1.0, 1.1, 0.9, 1.05, 0.95, 1.0, 1.02, 0.98, 1.01, 0.99, 1.0])
    smoothed = smooth_series(data, window_length=5, polyorder=2)
    assert len(smoothed) == len(data)
    assert np.std(smoothed) <= np.std(data)
