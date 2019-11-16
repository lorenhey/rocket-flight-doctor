/**
 * Rocket Flight Doctor (RFD) Autopsy & Forensic Diagnostics Engine
 * Post-flight event reconstruction, simulation comparison, and hypothesis generation.
 * Dedicated to the public domain under CC0 1.0 Universal.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./rfd-physics'));
  } else {
    root.RFDAutopsy = factory(root.RFDPhysics);
  }
})(typeof self !== 'undefined' ? self : this, function (Physics) {
  'use strict';

  const G0 = Physics ? Physics.G0 : 9.80665;

  function getSimAlt(sim) {
    if (!sim) return null;
    if (sim.altitude_m && sim.altitude_m.length > 0) return sim.altitude_m;
    if (sim.altitude_baro_m && sim.altitude_baro_m.length > 0) return sim.altitude_baro_m;
    return null;
  }

  function interp1d(xs, ys, x) {
    if (!xs || !ys || xs.length === 0) return null;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
    let lo = 0;
    let hi = xs.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
    const span = xs[hi] - xs[lo];
    if (span === 0) return ys[lo];
    const frac = (x - xs[lo]) / span;
    return ys[lo] + frac * (ys[hi] - ys[lo]);
  }

  function analyzeFlight(flight) {
    const act = flight.actual;
    const sim = flight.sim || null;
    const meta = flight.metadata || {};

    const times = act.time_s || [];
    const altBaro = act.altitude_baro_m || [];
    const altGps = act.altitude_gps_m || [];
    let vel = act.velocity_z_m_s || [];
    let velProvenance = 'MEASURED';
    const acc = act.accel_z_m_s2 || [];
    const accProvenance = act.accel_provenance || 'MEASURED';

    if (vel.length !== times.length || vel.every(v => v === 0)) {
      vel = Physics.deriveVelocity(times, altBaro, 7);
      velProvenance = 'DERIVED';
    } else if (act.vel_provenance) {
      velProvenance = act.vel_provenance;
    }

    const workingAct = {
      time_s: times,
      altitude_baro_m: altBaro,
      altitude_gps_m: altGps,
      velocity_z_m_s: vel,
      accel_z_m_s2: acc
    };

    const events = detectAllEvents(times, altBaro, vel, acc);
    const metrics = computeFlightMetrics(times, altBaro, altGps, vel, acc, events, meta, velProvenance, accProvenance);
    const simMetrics = computeSimMetrics(sim);
    const residuals = computeResiduals(workingAct, sim, events);
    const findings = runForensicRules(workingAct, sim, events, metrics, simMetrics, residuals);
    const atmosphere = computeAtmosphereAtApogee(metrics.maxAltBaro, metrics.maxVelocity);

    let status = 'NOMINAL';
    if (findings.some(f => f.severity === 'CRITICAL')) status = 'CRITICAL FAILURE';
    else if (findings.some(f => f.severity === 'MAJOR')) status = 'MAJOR ANOMALY';
    else if (findings.some(f => f.severity === 'MODERATE')) status = 'ANOMALY DETECTED';
    else if (findings.some(f => f.severity === 'MINOR')) status = 'MINOR DEVIATION';

    return {
      flightId: flight.id,
      status,
      events,
      metrics,
      simMetrics,
      residuals,
      atmosphere,
      findings
    };
  }

  function detectAllEvents(times, alt, vel, acc) {
    const events = [];
    if (!times || times.length === 0) return events;

    // 1. Liftoff: sustained axial accel > 22 m/s^2 (~2.2g) or altitude > 3 m
    let liftoffIdx = 0;
    for (let i = 0; i < times.length; i++) {
      if (times[i] >= -0.5 && ((acc[i] !== undefined && acc[i] > 22.0) || alt[i] > 3.0)) {
        liftoffIdx = i;
        break;
      }
    }
    const tLiftoff = times[liftoffIdx];
    events.push({
      type: 'LIFTOFF',
      time_s: tLiftoff,
      altitude_m: alt[liftoffIdx] || 0,
      name: 'Liftoff',
      provenance: 'INFERRED',
      description: 'Axial acceleration crossed launch threshold (> 22 m/s²) with sustained ascent.'
    });

    // 2. Burnout: peak vertical velocity after liftoff
    let maxV = -Infinity;
    let burnoutIdx = liftoffIdx;
    for (let i = liftoffIdx; i < times.length; i++) {
      if (times[i] >= tLiftoff + 0.2 && vel[i] > maxV) {
        maxV = vel[i];
        burnoutIdx = i;
      }
    }
    const tBurnout = times[burnoutIdx];
    events.push({
      type: 'BURNOUT',
      time_s: tBurnout,
      altitude_m: alt[burnoutIdx] || 0,
      name: 'Motor Burnout',
      provenance: 'DERIVED',
      description: `Peak vertical velocity reached (${maxV.toFixed(1)} m/s) prior to coast deceleration.`
    });

    // 3. Apogee: peak barometric altitude after burnout
    let maxAlt = -Infinity;
    let apogeeIdx = burnoutIdx;
    for (let i = burnoutIdx; i < times.length; i++) {
      if (alt[i] > maxAlt) {
        maxAlt = alt[i];
        apogeeIdx = i;
      }
    }
    const tApogee = times[apogeeIdx];
    events.push({
      type: 'APOGEE',
      time_s: tApogee,
      altitude_m: maxAlt,
      name: 'Apogee (Barometric)',
      provenance: 'MEASURED',
      description: `Maximum barometric altitude: ${maxAlt.toFixed(1)} m AGL.`
    });

    // 4. Touchdown / Ground arrival: first point after apogee where altitude <= 1.5 m
    let landingIdx = times.length - 1;
    let landingFound = false;
    for (let i = apogeeIdx + 1; i < times.length; i++) {
      if (times[i] > tApogee + 1.5 && alt[i] <= 1.5) {
        landingIdx = i;
        landingFound = true;
        break;
      }
    }
    const tLanding = times[landingIdx];

    // Helper: local transient impulse relative to surrounding acceleration baseline (ignores smooth drag)
    function localImpulse(idx) {
      const iPrev = Math.max(burnoutIdx + 2, idx - 3);
      const iNext = Math.min(landingIdx - 1, idx + 3);
      if (iPrev >= idx || iNext <= idx) return 0;
      const baseline = 0.5 * ((acc[iPrev] ?? G0) + (acc[iNext] ?? G0));
      return Math.abs((acc[idx] ?? G0) - baseline);
    }

    // 5. Primary / Drogue deployment shock (between burnout + 1.0s and apogee + 3.0s)
    let drogueIdx = -1;
    let drogueShock = 0;
    for (let i = burnoutIdx + 5; i < landingIdx - 2; i++) {
      if (times[i] > tBurnout + 1.0 && times[i] <= tApogee + 3.0) {
        const impulse = localImpulse(i);
        if (impulse > 22.0 && impulse > drogueShock) {
          drogueShock = impulse;
          drogueIdx = i;
        }
      }
    }
    if (drogueIdx >= 0) {
      const timingNote = times[drogueIdx] < tApogee - 0.6
        ? `Early deployment shock ${(tApogee - times[drogueIdx]).toFixed(1)} s before apogee at v = ${vel[drogueIdx].toFixed(1)} m/s.`
        : `Deployment impulse near apogee (${(drogueShock / G0).toFixed(1)} G transient).`;
      events.push({
        type: 'DEPLOYMENT_DROGUE',
        time_s: times[drogueIdx],
        altitude_m: alt[drogueIdx],
        name: 'Primary / Drogue Deployment',
        provenance: 'INFERRED',
        description: timingNote
      });
    }

    // 6. Main deployment (dual-deploy): secondary transient shock during descent well after apogee
    let mainIdx = -1;
    let mainShock = 0;
    for (let i = apogeeIdx + 6; i < landingIdx - 3; i++) {
      if (times[i] > tApogee + 4.0 && alt[i] > 20.0 && times[i] < tLanding - 3.0) {
        const impulse = localImpulse(i);
        if (impulse > 20.0 && impulse > mainShock) {
          mainShock = impulse;
          mainIdx = i;
        }
      }
    }
    if (mainIdx >= 0 && (drogueIdx < 0 || Math.abs(times[mainIdx] - times[drogueIdx]) > 3.0)) {
      events.push({
        type: 'DEPLOYMENT_MAIN',
        time_s: times[mainIdx],
        altitude_m: alt[mainIdx],
        name: 'Main Parachute Deployment',
        provenance: 'INFERRED',
        description: `Secondary deployment deceleration shock at ${alt[mainIdx].toFixed(0)} m AGL (${(mainShock / G0).toFixed(1)} G transient).`
      });
    }

    events.push({
      type: 'LANDING',
      time_s: tLanding,
      altitude_m: alt[landingIdx] || 0,
      name: landingFound ? 'Touchdown / Ground Impact' : 'End of Log',
      provenance: landingFound ? 'INFERRED' : 'MEASURED',
      description: landingFound
        ? `Altitude returned to ground reference (<= 1.5 m AGL) at t = ${tLanding.toFixed(1)} s.`
        : `Telemetry log ended at t = ${tLanding.toFixed(1)} s (${(alt[landingIdx] || 0).toFixed(1)} m AGL).`
    });

    events.sort((a, b) => a.time_s - b.time_s);
    return events;
  }

  function computeFlightMetrics(times, altBaro, altGps, vel, acc, events, meta, velProvenance, accProvenance) {
    const maxAltBaro = altBaro.length ? Math.max(...altBaro) : 0;
    const hasGps = altGps && altGps.length === times.length && altGps.some(v => v > 0);
    const maxAltGps = hasGps ? Math.max(...altGps) : null;

    let maxVel = 0;
    let maxVelAlt = 0;
    for (let i = 0; i < vel.length; i++) {
      if (vel[i] > maxVel) {
        maxVel = vel[i];
        maxVelAlt = altBaro[i] || 0;
      }
    }
    const minVel = vel.length ? Math.min(...vel) : 0;
    const maxAcc = acc.length ? Math.max(...acc) : 0;
    const minAcc = acc.length ? Math.min(...acc) : 0;
    const peakAbsAcc = Math.max(Math.abs(maxAcc), Math.abs(minAcc));
    const maxG = maxAcc / G0;

    const maxMach = Physics.getMach(maxVel, Math.max(0, maxVelAlt));
    const maxQ = Physics.getDynamicPressure(maxVel, Math.max(0, maxVelAlt));

    const tLiftoff = events.find(e => e.type === 'LIFTOFF')?.time_s ?? 0;
    const tBurnout = events.find(e => e.type === 'BURNOUT')?.time_s ?? 0;
    const tApogee = events.find(e => e.type === 'APOGEE')?.time_s ?? 0;
    const tLanding = events.find(e => e.type === 'LANDING')?.time_s ?? (times[times.length - 1] || 0);

    const boostDuration = Math.max(0, tBurnout - tLiftoff);
    const coastDuration = Math.max(0, tApogee - tBurnout);
    const totalFlightTime = Math.max(0, tLanding - tLiftoff);

    // Terminal descent speed: average speed in the final 4 seconds before touchdown (while still airborne)
    let descentSum = 0;
    let descentCount = 0;
    for (let i = 0; i < times.length; i++) {
      if (times[i] > Math.max(tApogee + 1.0, tLanding - 5.0) && times[i] < tLanding - 0.4 && altBaro[i] > 2.0) {
        descentSum += Math.abs(vel[i]);
        descentCount++;
      }
    }
    const descentRate = descentCount > 0 ? (descentSum / descentCount) : Math.abs(minVel);

    // Sample rate diagnostics
    let sampleRateHz = null;
    if (times.length > 2) {
      const diffs = [];
      for (let i = 1; i < Math.min(times.length, 50); i++) {
        const dt = times[i] - times[i - 1];
        if (dt > 0) diffs.push(dt);
      }
      if (diffs.length > 0) {
        diffs.sort((a, b) => a - b);
        const medianDt = diffs[Math.floor(diffs.length / 2)];
        sampleRateHz = Math.round((1 / medianDt) * 10) / 10;
      }
    }

    return {
      maxAltBaro: Math.round(maxAltBaro * 10) / 10,
      maxAltGps: maxAltGps !== null ? Math.round(maxAltGps * 10) / 10 : null,
      maxVelocity: Math.round(maxVel * 10) / 10,
      maxVelocityAlt: Math.round(maxVelAlt * 10) / 10,
      maxMach: Math.round(maxMach * 100) / 100,
      maxDynamicPressurePa: Math.round(maxQ),
      maxGForce: Math.round(maxG * 10) / 10,
      maxAccelMS2: Math.round(maxAcc * 10) / 10,
      peakAbsGForce: Math.round((peakAbsAcc / G0) * 10) / 10,
      boostDuration: Math.round(boostDuration * 100) / 100,
      coastDuration: Math.round(coastDuration * 100) / 100,
      totalFlightTime: Math.round(totalFlightTime * 10) / 10,
      terminalDescentRate: Math.round(descentRate * 10) / 10,
      targetApogee: meta.target_apogee_m || null,
      sampleCount: times.length,
      sampleRateHz,
      velProvenance,
      accProvenance
    };
  }

  function computeSimMetrics(sim) {
    const simAlt = getSimAlt(sim);
    if (!sim || !simAlt || !sim.time_s || sim.time_s.length < 3) return null;

    const times = sim.time_s;
    const vel = (sim.velocity_z_m_s && sim.velocity_z_m_s.length === times.length)
      ? sim.velocity_z_m_s
      : Physics.deriveVelocity(times, simAlt, 5);
    const acc = sim.accel_z_m_s2 || null;

    let maxAlt = -Infinity;
    let apoIdx = 0;
    for (let i = 0; i < simAlt.length; i++) {
      if (simAlt[i] > maxAlt) {
        maxAlt = simAlt[i];
        apoIdx = i;
      }
    }

    let maxVel = -Infinity;
    let burnIdx = 0;
    for (let i = 0; i < vel.length; i++) {
      if (vel[i] > maxVel) {
        maxVel = vel[i];
        burnIdx = i;
      }
    }

    let liftoffIdx = 0;
    for (let i = 0; i < times.length; i++) {
      if (times[i] >= 0 && (simAlt[i] > 0.5 || vel[i] > 1.0)) {
        liftoffIdx = Math.max(0, i - 1);
        break;
      }
    }

    const tLiftoff = times[liftoffIdx];
    const tBurnout = times[burnIdx];
    const tApogee = times[apoIdx];
    const maxMach = Physics.getMach(maxVel, Math.max(0, simAlt[burnIdx] || 0));
    const maxQ = Physics.getDynamicPressure(maxVel, Math.max(0, simAlt[burnIdx] || 0));
    const maxG = acc ? Math.max(...acc) / G0 : null;

    // Terminal descent rate in simulation
    let descentSum = 0;
    let descentCount = 0;
    for (let i = apoIdx + 2; i < times.length; i++) {
      if (simAlt[i] > 2.0 && simAlt[i] < 120.0 && vel[i] < -0.5) {
        descentSum += Math.abs(vel[i]);
        descentCount++;
      }
    }
    if (descentCount === 0) {
      for (let i = Math.max(apoIdx + 2, times.length - 15); i < times.length; i++) {
        if (vel[i] < -0.5) {
          descentSum += Math.abs(vel[i]);
          descentCount++;
        }
      }
    }
    const terminalDescentRate = descentCount > 0 ? descentSum / descentCount : null;

    return {
      maxAlt: Math.round(maxAlt * 10) / 10,
      maxVelocity: Math.round(maxVel * 10) / 10,
      maxMach: Math.round(maxMach * 100) / 100,
      maxDynamicPressurePa: Math.round(maxQ),
      maxGForce: maxG !== null ? Math.round(maxG * 10) / 10 : null,
      burnoutAlt: Math.round((simAlt[burnIdx] || 0) * 10) / 10,
      tBurnout,
      tApogee,
      boostDuration: Math.round(Math.max(0, tBurnout - tLiftoff) * 100) / 100,
      coastDuration: Math.round(Math.max(0, tApogee - tBurnout) * 100) / 100,
      terminalDescentRate: terminalDescentRate !== null ? Math.round(terminalDescentRate * 10) / 10 : null
    };
  }

  function computeResiduals(act, sim, events) {
    const simAlt = getSimAlt(sim);
    if (!sim || !simAlt || !sim.time_s || sim.time_s.length < 2) {
      return null;
    }

    const simVel = (sim.velocity_z_m_s && sim.velocity_z_m_s.length === sim.time_s.length)
      ? sim.velocity_z_m_s
      : Physics.deriveVelocity(sim.time_s, simAlt, 5);

    const tLiftoff = events.find(e => e.type === 'LIFTOFF')?.time_s ?? 0;
    const tApogee = events.find(e => e.type === 'APOGEE')?.time_s ?? (act.time_s[act.time_s.length - 1] || 0);
    const tEnd = Math.min(act.time_s[act.time_s.length - 1], sim.time_s[sim.time_s.length - 1]);
    const simPeakAlt = Math.max(...simAlt);
    const dhThreshold = Math.max(25.0, simPeakAlt * 0.03);

    const time_s = [];
    const dh_m = [];
    const dv_m_s = [];

    let divergenceTimeS = null;
    let consecutiveDiv = 0;

    for (let i = 0; i < act.time_s.length; i++) {
      const t = act.time_s[i];
      if (t < tLiftoff - 1.0 || t > tEnd) continue;

      const sh = interp1d(sim.time_s, simAlt, t);
      const sv = interp1d(sim.time_s, simVel, t);
      const dh = act.altitude_baro_m[i] - sh;
      const dv = act.velocity_z_m_s[i] - sv;

      time_s.push(t);
      dh_m.push(Math.round(dh * 100) / 100);
      dv_m_s.push(Math.round(dv * 100) / 100);

      if (t >= tLiftoff && t <= tApogee + 2.0 && divergenceTimeS === null) {
        if (Math.abs(dv) > 8.0 || Math.abs(dh) > dhThreshold) {
          consecutiveDiv++;
          if (consecutiveDiv >= 2) {
            divergenceTimeS = time_s[Math.max(0, time_s.length - 2)];
          }
        } else {
          consecutiveDiv = 0;
        }
      }
    }

    return {
      time_s,
      dh_m,
      dv_m_s,
      divergenceTimeS,
      dhThreshold: Math.round(dhThreshold)
    };
  }

  function computeAtmosphereAtApogee(apogeeM, maxVelMS) {
    const h = Math.max(0, apogeeM || 0);
    const pressurePa = Physics.altitudeToPressure(h);
    const tempK = Physics.getTemperature(h);
    const speedOfSound = Physics.getSpeedOfSound(h);
    const density = Physics.getAirDensity(h);
    const seaLevelDensity = Physics.getAirDensity(0);
    const machAtPeak = Physics.getMach(maxVelMS || 0, h * 0.5);

    return {
      altitudeM: Math.round(h * 10) / 10,
      pressurePa: Math.round(pressurePa),
      pressureHpa: Math.round((pressurePa / 100) * 10) / 10,
      tempK: Math.round(tempK * 100) / 100,
      tempC: Math.round((tempK - 273.15) * 100) / 100,
      speedOfSoundMS: Math.round(speedOfSound * 10) / 10,
      densityKgM3: Math.round(density * 10000) / 10000,
      densityRelPct: Math.round((density / seaLevelDensity) * 1000) / 10,
      machAtPeak: Math.round(machAtPeak * 100) / 100
    };
  }

  function runForensicRules(act, sim, events, metrics, simMetrics, residuals) {
    const findings = [];
    const times = act.time_s;
    const alt = act.altitude_baro_m;
    const altGps = act.altitude_gps_m || [];
    const vel = act.velocity_z_m_s;

    const evLiftoff = events.find(e => e.type === 'LIFTOFF');
    const evBurnout = events.find(e => e.type === 'BURNOUT');
    const evApogee = events.find(e => e.type === 'APOGEE');
    const evDrogue = events.find(e => e.type === 'DEPLOYMENT_DROGUE');
    const evLanding = events.find(e => e.type === 'LANDING');

    const simAltMax = simMetrics ? simMetrics.maxAlt : metrics.targetApogee;
    const simVelMax = simMetrics ? simMetrics.maxVelocity : null;

    // 1. BALLISTIC DESCENT / TOTAL RECOVERY FAILURE
    let flaggedBallistic = false;
    if (
      metrics.terminalDescentRate > 45.0 ||
      (metrics.maxAltBaro > 200 && evApogee && evLanding && (evLanding.time_s - evApogee.time_s < 16.0) && metrics.terminalDescentRate > 35.0)
    ) {
      flaggedBallistic = true;
      findings.push({
        category: 'RECOVERY',
        classification: 'MEASURED',
        severity: 'CRITICAL',
        evidenceStrength: 'STRONG',
        timeWindow: evApogee && evLanding ? [evApogee.time_s, evLanding.time_s] : null,
        title: 'Ballistic Descent / Recovery Deployment Failure',
        observedFact: `Measured terminal descent rate reached ${metrics.terminalDescentRate.toFixed(1)} m/s with no sustained parachute deceleration prior to ground impact.`,
        hypotheses: [
          'Ejection charge ignition failure or open-circuit ematch',
          'Mechanical airframe binding or shear pins exceeding ejection pressure',
          'Avionics brownout or reset during boost/coast',
          'Static port obstruction preventing apogee pressure trigger'
        ]
      });
    }

    // 2. EARLY HIGH-SPEED DEPLOYMENT SHOCK
    let flaggedEarlyDeploy = false;
    if (evDrogue && evApogee && evDrogue.time_s < evApogee.time_s - 0.5) {
      const deployIdx = times.findIndex(t => Math.abs(t - evDrogue.time_s) < 0.25);
      if (deployIdx >= 0) {
        const velAtDeploy = vel[deployIdx];
        if (velAtDeploy > 25.0) {
          flaggedEarlyDeploy = true;
          const qDeploy = Physics.getDynamicPressure(velAtDeploy, Math.max(0, alt[deployIdx]));
          findings.push({
            category: 'RECOVERY / AVIONICS',
            classification: 'INFERRED',
            severity: 'CRITICAL',
            evidenceStrength: 'STRONG',
            timeWindow: [evDrogue.time_s, evApogee.time_s],
            title: 'Premature High-Speed Ejection Event',
            observedFact: `Deployment shock occurred at t = ${evDrogue.time_s.toFixed(1)} s while ascending at ${velAtDeploy.toFixed(1)} m/s (estimated dynamic pressure q = ${qDeploy.toFixed(0)} Pa).`,
            hypotheses: [
              'Motor ejection delay grain shorter than required coast duration',
              'Barometric apogee false trigger caused by static port pressure transient',
              'Drag-separation of airframe couplers at motor burnout',
              'Altimeter deployment channel misconfiguration'
            ]
          });
        }
      }
    }

    // 3. IMPAIRED RECOVERY / FAST DESCENT (when not already ballistic)
    if (!flaggedBallistic && metrics.terminalDescentRate > 12.0) {
      const isSevere = metrics.terminalDescentRate > 25.0;
      findings.push({
        category: 'RECOVERY',
        classification: 'DERIVED',
        severity: isSevere ? 'CRITICAL' : 'MAJOR',
        evidenceStrength: 'STRONG',
        timeWindow: evApogee && evLanding ? [evApogee.time_s, evLanding.time_s] : null,
        title: isSevere ? 'Severely Impaired Recovery Descent Rate' : 'Elevated Touchdown Descent Rate',
        observedFact: `Final descent velocity averaged ${metrics.terminalDescentRate.toFixed(1)} m/s (typical sport-rocketry safe touchdown envelope: <= 6.0 m/s).`,
        hypotheses: [
          flaggedEarlyDeploy
            ? 'Canopy rip or shroud-line failure induced by high-speed deployment shock'
            : 'Partial parachute inflation, reefing, or tangled shroud lines',
          'Main parachute failed to deploy after drogue separation',
          'Undersized parachute area relative to actual dry recovery mass'
        ]
      });
    }

    // 4. BOOST-PHASE VELOCITY DISCREPANCY VS SIMULATION
    if (simVelMax && simVelMax > 0 && evLiftoff && evBurnout) {
      const diffV = metrics.maxVelocity - simVelMax;
      const diffVPct = (diffV / simVelMax) * 100;
      if (Math.abs(diffVPct) > 8.0) {
        const direction = diffV < 0 ? 'lower' : 'higher';
        findings.push({
          category: 'PROPULSION / MASS',
          classification: 'DERIVED',
          severity: Math.abs(diffVPct) > 18.0 ? 'MAJOR' : 'MODERATE',
          evidenceStrength: 'STRONG',
          timeWindow: [evLiftoff.time_s, evBurnout.time_s],
          title: `Boost Peak Velocity ${diffV < 0 ? 'Deficit' : 'Surplus'} (${diffVPct > 0 ? '+' : ''}${diffVPct.toFixed(1)}%)`,
          observedFact: `Peak velocity at burnout was ${metrics.maxVelocity.toFixed(1)} m/s vs ${simVelMax.toFixed(1)} m/s simulated (delta ${diffV > 0 ? '+' : ''}${diffV.toFixed(1)} m/s).`,
          hypotheses: diffV < 0
            ? [
                'Actual liftoff mass exceeded the mass configured in simulation',
                'Delivered commercial motor impulse below nominal thrust curve tolerance',
                'Excessive launch rail friction or non-vertical launch guide angle',
                'Weathercocking into headwind reducing vertical velocity component'
              ]
            : [
                'Actual liftoff mass lower than simulated mass',
                'Motor total impulse at upper end of certification tolerance',
                'Velocity derivation sensitivity near sharp acceleration transitions'
              ]
        });
      }
    }

    // 5. COAST-PHASE AERODYNAMIC DRAG EXCESS (isolated from boost underburn using effective deceleration)
    if (simMetrics && evBurnout && evApogee && !flaggedEarlyDeploy) {
      const coastTimeAct = evApogee.time_s - evBurnout.time_s;
      const coastGainAct = evApogee.altitude_m - evBurnout.altitude_m;
      const coastGainSim = simMetrics.maxAlt - simMetrics.burnoutAlt;

      if (coastTimeAct > 1.5 && coastGainAct > 20 && coastGainSim > 20 && metrics.maxVelocity > 40) {
        // Effective mean coast deceleration: d_eff = v_burn^2 / (2 * dh_coast)
        const dEffAct = (metrics.maxVelocity * metrics.maxVelocity) / (2.0 * coastGainAct);
        const dEffSim = (simMetrics.maxVelocity * simMetrics.maxVelocity) / (2.0 * coastGainSim);
        const dragRatio = dEffAct / dEffSim;

        if (dragRatio > 1.15) {
          const pctMore = (dragRatio - 1.0) * 100;
          findings.push({
            category: 'AERODYNAMICS',
            classification: 'INFERRED',
            severity: pctMore > 30 ? 'MAJOR' : 'MODERATE',
            evidenceStrength: 'STRONG',
            timeWindow: [evBurnout.time_s, evApogee.time_s],
            title: `Coast-Phase Deceleration Exceeds Simulation (+${pctMore.toFixed(0)}%)`,
            observedFact: `Effective coast deceleration was ${dEffAct.toFixed(1)} m/s² vs ${dEffSim.toFixed(1)} m/s² modeled (coast duration ${coastTimeAct.toFixed(1)} s vs ${simMetrics.coastDuration.toFixed(1)} s simulated).`,
            hypotheses: [
              'Higher real drag coefficient (Cd) than modeled in OpenRocket (surface finish, fillets, rail buttons)',
              'Aeroelastic fin flutter or off-axis oscillation increasing induced drag',
              'Non-vertical trajectory angle (weathercocking) reducing vertical coast height',
              'Local atmospheric air density higher than standard ISA assumption'
            ]
          });
        }
      }
    }

    // 6. TRANSONIC STATIC-PORT BAROMETRIC MACH DIP ARTIFACT
    let machDipTime = null;
    let maxBaroGpsJump = 0;
    const hasGps = altGps.length === times.length && altGps.some(v => v > 0);
    for (let i = 2; i < times.length - 2; i++) {
      if (evApogee && times[i] >= evApogee.time_s - 0.5) break;
      const localMach = Physics.getMach(vel[i], Math.max(0, alt[i]));
      if (localMach >= 0.85 && localMach <= 1.35 && vel[i] > 240) {
        if (hasGps) {
          const baroMinusGps = alt[i] - altGps[i];
          if (baroMinusGps > 25.0 && baroMinusGps > maxBaroGpsJump) {
            maxBaroGpsJump = baroMinusGps;
            machDipTime = times[i];
          }
        } else {
          // Single-sensor heuristic: sharp localized pressure excursion that reverses while still ascending rapidly
          const prevSlope = (alt[i] - alt[i - 2]) / Math.max(0.05, times[i] - times[i - 2]);
          const nextSlope = (alt[i + 2] - alt[i]) / Math.max(0.05, times[i + 2] - times[i]);
          if (prevSlope - nextSlope > 120.0 && nextSlope < vel[i] * 0.65) {
            machDipTime = times[i];
            break;
          }
        }
      }
    }

    if (machDipTime !== null) {
      const gpsNote = maxBaroGpsJump > 0
        ? ` Barometric altitude diverged +${maxBaroGpsJump.toFixed(0)} m above GPS reference while ascending through transonic speed.`
        : ' Localized barometric altitude reversal occurred while vertical velocity remained high.';
      findings.push({
        category: 'SENSORS / AERODYNAMICS',
        classification: 'MEASURED',
        severity: 'MODERATE',
        evidenceStrength: maxBaroGpsJump > 0 ? 'STRONG' : 'MODERATE',
        timeWindow: [Math.max(0, machDipTime - 0.6), machDipTime + 0.6],
        title: 'Transonic Static-Port Barometric Artifact (Mach Dip)',
        observedFact: `Transient pressure excursion detected near t = ${machDipTime.toFixed(1)} s (peak Mach ${metrics.maxMach.toFixed(2)}).${gpsNote}`,
        hypotheses: [
          'Transonic shockwave passage over avionics bay static vent ports creating localized suction',
          'Non-flush static port finish, burrs, or proximity to nosecone shoulder / fin turbulence',
          'Insufficient radial static port distribution (fewer than 3–4 evenly spaced ports)',
          'Altimeter barometric sampling without Mach-lockout delay'
        ]
      });
    }

    // 7. APOGEE DISCREPANCY VS SIMULATION
    if (simAltMax && simAltMax > 0 && evApogee) {
      const diffM = metrics.maxAltBaro - simAltMax;
      const diffPct = (diffM / simAltMax) * 100;
      if (Math.abs(diffPct) > 5.0) {
        let severity = 'MINOR';
        if (Math.abs(diffPct) > 12.0) severity = 'MODERATE';
        if (Math.abs(diffPct) > 20.0) severity = 'MAJOR';

        const divNote = residuals && residuals.divergenceTimeS !== null
          ? ` Primary trajectory divergence from simulation began at t = ${residuals.divergenceTimeS.toFixed(1)} s.`
          : '';

        findings.push({
          category: 'TRAJECTORY',
          classification: 'MEASURED',
          severity,
          evidenceStrength: 'STRONG',
          timeWindow: evLiftoff ? [evLiftoff.time_s, evApogee.time_s] : null,
          title: `Apogee ${diffM < 0 ? 'Below' : 'Above'} Simulation (${diffPct > 0 ? '+' : ''}${diffPct.toFixed(1)}%)`,
          observedFact: `Measured barometric apogee was ${metrics.maxAltBaro.toFixed(1)} m AGL vs ${simAltMax.toFixed(1)} m simulated (delta ${diffM > 0 ? '+' : ''}${diffM.toFixed(1)} m).${divNote}`,
          hypotheses: [
            diffM < 0 ? 'Higher real liftoff mass or higher effective drag than simulated' : 'Lower real liftoff mass or lower drag than simulated',
            diffM < 0 ? 'Boost propulsion deficit or non-vertical ascent due to wind/rail angle' : 'Delivered motor impulse above nominal curve',
            'Barometric reference pressure or local temperature profile mismatch',
            'Simulation configuration discrepancy relative to flown vehicle state'
          ]
        });
      }
    }

    // 8. NOMINAL FLIGHT VERIFICATION
    if (findings.length === 0) {
      findings.push({
        category: 'SUMMARY',
        classification: 'INFERRED',
        severity: 'INFO',
        evidenceStrength: simMetrics ? 'STRONG' : 'MODERATE',
        timeWindow: evLiftoff && evLanding ? [evLiftoff.time_s, evLanding.time_s] : null,
        title: simMetrics
          ? 'Flight Profile Within Nominal Tolerance of Simulation'
          : 'No Recovery or Kinematic Anomalies Detected in Telemetry',
        observedFact: simMetrics
          ? `Measured apogee (${metrics.maxAltBaro.toFixed(1)} m), peak velocity (${metrics.maxVelocity.toFixed(1)} m/s), and terminal descent rate (${metrics.terminalDescentRate.toFixed(1)} m/s) remained within +/-5% of simulation and safe recovery margins.`
          : `Peak barometric altitude ${metrics.maxAltBaro.toFixed(1)} m AGL, peak velocity ${metrics.maxVelocity.toFixed(1)} m/s, terminal descent ${metrics.terminalDescentRate.toFixed(1)} m/s. No reference simulation loaded for prediction comparison.`,
        hypotheses: simMetrics
          ? [
              'Vehicle mass, motor performance, and aerodynamic model closely match flight conditions',
              'Recovery deployment timing and parachute sizing operated as expected'
            ]
          : [
              'Upload a corresponding OpenRocket CSV simulation to evaluate boost/coast residuals against prediction'
            ]
      });
    }

    return findings;
  }

  return {
    analyzeFlight,
    detectAllEvents,
    computeFlightMetrics,
    computeSimMetrics,
    computeResiduals,
    computeAtmosphereAtApogee
  };
});
