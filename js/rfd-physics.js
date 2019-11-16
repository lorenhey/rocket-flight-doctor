/**
 * Rocket Flight Doctor (RFD) Physics Engine
 * Atmospheric, Kinematic & Aerodynamic Calculations
 * US Standard Atmosphere 1976 & Classical Flight Dynamics
 * Dedicated to the public domain under CC0 1.0 Universal.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RFDPhysics = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // US Standard Atmosphere 1976 Constants (Troposphere up to 11,000m)
  const R_STAR = 8.31432;      // Universal gas constant J/(mol·K)
  const G0 = 9.80665;          // Standard gravitational acceleration m/s^2
  const M_AIR = 0.0289644;     // Molar mass of dry air kg/mol
  const L_B = -0.0065;         // Temperature lapse rate K/m
  const T0 = 288.15;           // Standard sea-level temperature K (15°C)
  const P0 = 101325.0;         // Standard sea-level pressure Pa
  const GAMMA = 1.4;           // Specific heat ratio for diatomic air
  const R_SPEC = 287.058;      // Specific gas constant for air J/(kg·K)

  /**
   * Convert measured atmospheric pressure to altitude AGL/MSL
   */
  function pressureToAltitude(pressurePa, pRef = P0, tRef = T0) {
    const p = Math.max(pressurePa, 1e-4);
    const exponent = -(R_STAR * L_B) / (G0 * M_AIR);
    return (tRef / L_B) * (Math.pow(p / pRef, exponent) - 1.0);
  }

  /**
   * Convert altitude to expected standard barometric pressure
   */
  function altitudeToPressure(altM, pRef = P0, tRef = T0) {
    const exponent = -(G0 * M_AIR) / (R_STAR * L_B);
    const tempRatio = 1.0 + (L_B * altM) / tRef;
    if (tempRatio <= 0) return 0;
    return pRef * Math.pow(tempRatio, exponent);
  }

  /**
   * Calculate ambient temperature at given altitude (Troposphere)
   */
  function getTemperature(altM, tRef = T0) {
    return Math.max(216.65, tRef + L_B * altM);
  }

  /**
   * Calculate local speed of sound in m/s
   */
  function getSpeedOfSound(altM = 0, tRef = T0) {
    const tempK = getTemperature(altM, tRef);
    return Math.sqrt(GAMMA * R_SPEC * tempK);
  }

  /**
   * Calculate Mach number for given velocity and altitude
   */
  function getMach(velMS, altM = 0, tRef = T0) {
    const cs = getSpeedOfSound(altM, tRef);
    return Math.abs(velMS) / cs;
  }

  /**
   * Calculate air density (rho) in kg/m^3 via ideal gas law P / (R_spec * T)
   */
  function getAirDensity(altM = 0, pRef = P0, tRef = T0) {
    const p = altitudeToPressure(altM, pRef, tRef);
    const t = getTemperature(altM, tRef);
    return p / (R_SPEC * t);
  }

  /**
   * Calculate dynamic pressure q = 0.5 * rho * v^2 in Pascals
   */
  function getDynamicPressure(velMS, altM = 0) {
    const rho = getAirDensity(altM);
    return 0.5 * rho * Math.pow(velMS, 2);
  }

  /**
   * Derive velocity array from time and altitude using central difference with edge protection
   */
  function deriveVelocity(times, altitudes, windowSize = 5) {
    const n = times.length;
    if (n === 0) return [];
    if (n === 1) return [0];

    const rawV = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      if (i === 0) {
        const dt = times[1] - times[0] || 1e-4;
        rawV[i] = (altitudes[1] - altitudes[0]) / dt;
      } else if (i === n - 1) {
        const dt = times[n - 1] - times[n - 2] || 1e-4;
        rawV[i] = (altitudes[n - 1] - altitudes[n - 2]) / dt;
      } else {
        const dt = times[i + 1] - times[i - 1] || 2e-4;
        rawV[i] = (altitudes[i + 1] - altitudes[i - 1]) / dt;
      }
    }

    return smoothArray(rawV, windowSize);
  }

  /**
   * Derive acceleration array from time and velocity
   */
  function deriveAcceleration(times, velocities, windowSize = 5) {
    const n = times.length;
    if (n <= 1) return new Array(n).fill(0);

    const rawA = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      if (i === 0) {
        const dt = times[1] - times[0] || 1e-4;
        rawA[i] = (velocities[1] - velocities[0]) / dt;
      } else if (i === n - 1) {
        const dt = times[n - 1] - times[n - 2] || 1e-4;
        rawA[i] = (velocities[n - 1] - velocities[n - 2]) / dt;
      } else {
        const dt = times[i + 1] - times[i - 1] || 2e-4;
        rawA[i] = (velocities[i + 1] - velocities[i - 1]) / dt;
      }
    }

    return smoothArray(rawA, windowSize);
  }

  /**
   * Moving average smoothing filter
   */
  function smoothArray(arr, windowSize = 5) {
    const n = arr.length;
    const half = Math.floor(windowSize / 2);
    const result = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      let sum = 0;
      let count = 0;
      for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) {
        sum += arr[j];
        count++;
      }
      result[i] = sum / count;
    }
    return Array.from(result);
  }

  /**
   * Estimate terminal descent velocity under parachute: v_t = sqrt( (2 * m * g) / (rho * C_d * A) )
   */
  function calculateTerminalVelocity(massKg, chuteCd, chuteAreaM2, altM = 0) {
    const rho = getAirDensity(altM);
    const denom = rho * chuteCd * chuteAreaM2;
    if (denom <= 0) return 999.0;
    return Math.sqrt((2.0 * massKg * G0) / denom);
  }

  return {
    R_STAR,
    G0,
    M_AIR,
    L_B,
    T0,
    P0,
    GAMMA,
    R_SPEC,
    pressureToAltitude,
    altitudeToPressure,
    getTemperature,
    getSpeedOfSound,
    getMach,
    getAirDensity,
    getDynamicPressure,
    deriveVelocity,
    deriveAcceleration,
    smoothArray,
    calculateTerminalVelocity
  };
});
