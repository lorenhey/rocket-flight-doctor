/**
 * Rocket Flight Doctor (RFD) Reference Flight Catalog
 * Physically integrated synthetic telemetry & simulation datasets
 * Dedicated to the public domain under CC0 1.0 Universal.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./rfd-physics'));
  } else {
    root.RFDCatalog = factory(root.RFDPhysics);
  }
})(typeof self !== 'undefined' ? self : this, function (Physics) {
  'use strict';

  const G0 = Physics ? Physics.G0 : 9.80665;

  function makeRng(seedStart) {
    let seed = seedStart || 12345;
    return function () {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647) * 2 - 1;
    };
  }

  /**
   * 1D vertical flight physics integrator using US Standard Atmosphere 1976 air density.
   * Produces continuous altitude, velocity, and axial IMU proper acceleration (a_kin + g).
   */
  function simulateTrajectory(cfg) {
    const dtOut = cfg.dtOut || 0.2;
    const subSteps = 10;
    const dt = dtOut / subSteps;
    const tStart = cfg.tStart !== undefined ? cfg.tStart : -2.0;
    const tEnd = cfg.tEnd || 120.0;

    const mDry = cfg.dryMassKg;
    const mProp = cfg.propMassKg;
    const burnTime = cfg.burnTimeS;
    const avgThrust = cfg.thrustN;
    const refArea = cfg.refAreaM2;
    const cdBoost = cfg.cdBoost;
    const cdCoast = cfg.cdCoast !== undefined ? cfg.cdCoast : cdBoost;

    const drogueCdA = cfg.drogueCdA || 0;
    const mainCdA = cfg.mainCdA || 0;
    const mainAltM = cfg.mainAltM !== undefined ? cfg.mainAltM : 0;
    const deployMode = cfg.deployMode || 'apogee'; // 'apogee' | 'early' | 'none'
    const earlyDeployTime = cfg.earlyDeployTimeS || 0;
    const earlyShockAccel = cfg.earlyShockAccel || -180.0;

    const noiseAlt = cfg.noiseAlt || 0;
    const noiseGps = cfg.noiseGps || 0;
    const noiseAcc = cfg.noiseAcc || 0;
    const machDipPeakM = cfg.machDipPeakM || 0;
    const rand = makeRng(cfg.seed || 4242);

    const time_s = [];
    const altitude_baro_m = [];
    const altitude_gps_m = [];
    const velocity_z_m_s = [];
    const accel_z_m_s2 = [];

    let h = 0.0;
    let v = 0.0;
    let apogeeReached = false;
    let drogueOut = false;
    let mainOut = false;
    let landed = false;
    let shockRemaining = 0.0;
    let shockValue = 0.0;

    const totalOutSteps = Math.round((tEnd - tStart) / dtOut);

    for (let step = 0; step <= totalOutSteps; step++) {
      const tOut = Math.round((tStart + step * dtOut) * 1000) / 1000;

      // Record state at current output time
      let aKin = 0.0;
      if (tOut < 0 || landed) {
        aKin = 0.0;
      } else {
        const rho = Physics ? Physics.getAirDensity(Math.max(0, h)) : 1.225;
        const mNow = tOut < burnTime
          ? mDry + mProp * Math.max(0, 1 - tOut / burnTime)
          : mDry;
        const thrust = tOut < burnTime ? avgThrust : 0.0;

        let dragArea = (tOut < burnTime ? cdBoost : cdCoast) * refArea;
        if (mainOut && mainCdA > 0) dragArea = mainCdA;
        else if (drogueOut && drogueCdA > 0) dragArea = drogueCdA;

        const drag = -0.5 * rho * v * Math.abs(v) * dragArea;
        aKin = (thrust + drag) / mNow - G0;
      }

      // Proper acceleration sensed by axial IMU: a_kin + g_0 (on pad = +9.81 m/s^2)
      let aImu = aKin + G0;
      if (shockRemaining > 0) {
        aImu = shockValue;
      }

      // Transonic static-port barometric pressure dip artifact (barometer only, not GPS)
      let baroArtifact = 0.0;
      if (machDipPeakM > 0 && tOut > 0 && !apogeeReached) {
        const machNow = Physics ? Physics.getMach(v, Math.max(0, h)) : Math.abs(v) / 340.3;
        if (machNow > 0.90 && machNow < 1.18) {
          const phase = (machNow - 0.90) / (1.18 - 0.90);
          baroArtifact = machDipPeakM * Math.sin(Math.PI * phase);
        }
      }

      const baroSample = Math.max(0, h + baroArtifact + rand() * noiseAlt);
      const gpsSample = Math.max(0, h + rand() * noiseGps);
      const accSample = aImu + rand() * noiseAcc;

      time_s.push(tOut);
      altitude_baro_m.push(Math.round(baroSample * 10) / 10);
      altitude_gps_m.push(Math.round(gpsSample * 10) / 10);
      velocity_z_m_s.push(Math.round(v * 100) / 100);
      accel_z_m_s2.push(Math.round(accSample * 100) / 100);

      // Integrate forward by dtOut using sub-steps
      for (let s = 0; s < subSteps; s++) {
        const t = tOut + s * dt;
        if (t < 0 || landed) {
          if (shockRemaining > 0) shockRemaining = Math.max(0, shockRemaining - dt);
          continue;
        }

        const rho = Physics ? Physics.getAirDensity(Math.max(0, h)) : 1.225;
        const mNow = t < burnTime
          ? mDry + mProp * Math.max(0, 1 - t / burnTime)
          : mDry;
        const thrust = t < burnTime ? avgThrust : 0.0;

        // Check deployment triggers
        if (deployMode === 'early' && !drogueOut && t >= earlyDeployTime) {
          drogueOut = true;
          shockRemaining = 0.45;
          shockValue = earlyShockAccel;
          // Immediate momentum loss from violent high-speed opening before canopy shreds
          v = v * 0.42;
        }

        if (t > burnTime && v <= 0 && !apogeeReached) {
          apogeeReached = true;
          if (deployMode === 'apogee' && !drogueOut && drogueCdA > 0) {
            drogueOut = true;
            shockRemaining = 0.35;
            shockValue = 36.0;
          }
        }

        if (apogeeReached && deployMode === 'apogee' && !mainOut && mainCdA > 0 && h <= mainAltM) {
          mainOut = true;
          shockRemaining = 0.45;
          shockValue = 48.0;
        }

        let dragArea = (t < burnTime ? cdBoost : cdCoast) * refArea;
        if (mainOut && mainCdA > 0) dragArea = mainCdA;
        else if (drogueOut && drogueCdA > 0) dragArea = drogueCdA;

        const drag = -0.5 * rho * v * Math.abs(v) * dragArea;
        const aSub = (thrust + drag) / mNow - G0;

        v += aSub * dt;
        h += v * dt;

        if (shockRemaining > 0) {
          shockRemaining = Math.max(0, shockRemaining - dt);
        }

        if (t > burnTime && h <= 0) {
          const impactSpeed = Math.abs(v);
          h = 0.0;
          v = 0.0;
          landed = true;
          if (impactSpeed > 25) {
            shockRemaining = 0.35;
            shockValue = Math.min(260.0, impactSpeed * 2.4);
          }
        }
      }
    }

    return {
      time_s,
      altitude_baro_m,
      altitude_m: altitude_baro_m.slice(),
      altitude_gps_m,
      velocity_z_m_s,
      accel_z_m_s2
    };
  }

  // 1. NOMINAL L-CLASS DUAL DEPLOYMENT
  function createNominalDualDeploy() {
    const base = {
      tStart: -2.0,
      tEnd: 145.0,
      dtOut: 0.2,
      dryMassKg: 4.20,
      propMassKg: 2.65,
      burnTimeS: 2.4,
      refAreaM2: Math.PI * Math.pow(0.098 / 2, 2),
      drogueCdA: 0.145,
      mainCdA: 2.25,
      mainAltM: 250.0,
      deployMode: 'apogee'
    };

    const sim = simulateTrajectory(Object.assign({}, base, {
      thrustN: 755.0,
      cdBoost: 0.46,
      cdCoast: 0.46,
      noiseAlt: 0,
      noiseGps: 0,
      noiseAcc: 0
    }));

    const act = simulateTrajectory(Object.assign({}, base, {
      thrustN: 750.0,
      cdBoost: 0.465,
      cdCoast: 0.465,
      noiseAlt: 0.8,
      noiseGps: 2.0,
      noiseAcc: 0.9,
      seed: 1001
    }));

    const targetApogee = Math.round(Math.max(...sim.altitude_m));

    return {
      id: 'benchmark-nominal-dual-deploy',
      name: 'Nominal L-Class Dual Deployment',
      category: 'NOMINAL',
      rocket: '98 mm Fiberglass Airframe',
      motor: 'Commercial L1000-class (2.4 s burn)',
      apogeeTargetM: targetApogee,
      description: 'Reference dual-deployment flight with actual telemetry tracking the nominal OpenRocket prediction within ~1%. Drogue deploys at apogee and main deploys at 250 m AGL.',
      metadata: {
        dry_mass_kg: 4.20,
        liftoff_mass_kg: 6.85,
        length_m: 2.45,
        diameter_m: 0.098,
        target_apogee_m: targetApogee,
        recovery: 'Dual-deploy (drogue at apogee, main at 250 m AGL)'
      },
      actual: act,
      sim: sim
    };
  }

  // 2. PATHOLOGY: EARLY HIGH-SPEED EJECTION SHOCK
  function createEarlyEjection() {
    const base = {
      tStart: -2.0,
      tEnd: 46.0,
      dtOut: 0.2,
      dryMassKg: 1.65,
      propMassKg: 0.80,
      burnTimeS: 1.8,
      thrustN: 265.0,
      refAreaM2: Math.PI * Math.pow(0.075 / 2, 2),
      cdBoost: 0.48,
      cdCoast: 0.48
    };

    const sim = simulateTrajectory(Object.assign({}, base, {
      deployMode: 'apogee',
      drogueCdA: 0.62,
      mainCdA: 0,
      noiseAlt: 0,
      noiseGps: 0,
      noiseAcc: 0
    }));

    const act = simulateTrajectory(Object.assign({}, base, {
      deployMode: 'early',
      earlyDeployTimeS: 6.8,
      earlyShockAccel: -182.0,
      // Shredded canopy leaves minimal residual drag (~32 m/s descent)
      drogueCdA: 0.028,
      mainCdA: 0,
      noiseAlt: 1.1,
      noiseGps: 2.4,
      noiseAcc: 1.4,
      seed: 2002
    }));

    const targetApogee = Math.round(Math.max(...sim.altitude_m));

    return {
      id: 'pathology-early-ejection-high-speed',
      name: 'Early High-Speed Ejection Shock',
      category: 'ANOMALY',
      rocket: '75 mm Phenolic Airframe',
      motor: 'Commercial J380-class (short delay)',
      apogeeTargetM: targetApogee,
      description: 'Recovery charge fired 5.0 s after burnout while still ascending at high speed. High dynamic pressure shredded the parachute canopy, producing a severe axial shock and rapid descent.',
      metadata: {
        dry_mass_kg: 1.65,
        liftoff_mass_kg: 2.45,
        length_m: 1.65,
        diameter_m: 0.075,
        target_apogee_m: targetApogee,
        recovery: 'Single-deploy motor ejection'
      },
      actual: act,
      sim: sim
    };
  }

  // 3. PATHOLOGY: BALLISTIC NO-DEPLOYMENT (LAWN DART)
  function createLawnDart() {
    const base = {
      tStart: -2.0,
      tEnd: 40.0,
      dtOut: 0.2,
      dryMassKg: 0.85,
      propMassKg: 0.30,
      burnTimeS: 1.6,
      thrustN: 120.0,
      refAreaM2: Math.PI * Math.pow(0.054 / 2, 2),
      cdBoost: 0.45,
      cdCoast: 0.45
    };

    const sim = simulateTrajectory(Object.assign({}, base, {
      deployMode: 'apogee',
      drogueCdA: 0.40,
      mainCdA: 0,
      noiseAlt: 0,
      noiseGps: 0,
      noiseAcc: 0
    }));

    const act = simulateTrajectory(Object.assign({}, base, {
      deployMode: 'none',
      drogueCdA: 0,
      mainCdA: 0,
      noiseAlt: 0.9,
      noiseGps: 2.2,
      noiseAcc: 1.1,
      seed: 3003
    }));

    const targetApogee = Math.round(Math.max(...sim.altitude_m));

    return {
      id: 'pathology-lawn-dart-no-deploy',
      name: 'Ballistic Descent (No Recovery Deployment)',
      category: 'ANOMALY',
      rocket: '54 mm Cardboard/Fiberglass Airframe',
      motor: 'Commercial H128-class (1.6 s burn)',
      apogeeTargetM: targetApogee,
      description: 'Nominal boost and coast to apogee followed by complete failure of recovery deployment. Vehicle descended ballistically without parachute deceleration until ground impact.',
      metadata: {
        dry_mass_kg: 0.85,
        liftoff_mass_kg: 1.15,
        length_m: 1.20,
        diameter_m: 0.054,
        target_apogee_m: targetApogee,
        recovery: 'Single-deploy at apogee (failed)'
      },
      actual: act,
      sim: sim
    };
  }

  // 4. PATHOLOGY: BOOST-PHASE IMPULSE DEFICIT (MOTOR UNDERBURN)
  function createMotorUnderburn() {
    const base = {
      tStart: -2.0,
      tEnd: 85.0,
      dtOut: 0.2,
      dryMassKg: 1.10,
      propMassKg: 0.35,
      burnTimeS: 1.5,
      refAreaM2: Math.PI * Math.pow(0.068 / 2, 2),
      cdBoost: 0.48,
      cdCoast: 0.48,
      deployMode: 'apogee',
      drogueCdA: 0.38,
      mainCdA: 0
    };

    const sim = simulateTrajectory(Object.assign({}, base, {
      thrustN: 125.0,
      noiseAlt: 0,
      noiseGps: 0,
      noiseAcc: 0
    }));

    const act = simulateTrajectory(Object.assign({}, base, {
      thrustN: 96.0, // -23% delivered thrust / impulse
      noiseAlt: 0.6,
      noiseGps: 1.8,
      noiseAcc: 0.8,
      seed: 4004
    }));

    const targetApogee = Math.round(Math.max(...sim.altitude_m));

    return {
      id: 'pathology-motor-underburn',
      name: 'Boost-Phase Velocity Deficit (-23% Impulse)',
      category: 'ANOMALY',
      rocket: '68 mm Fiberglass Airframe',
      motor: 'Commercial H150-class (1.5 s burn)',
      apogeeTargetM: targetApogee,
      description: 'Velocity diverges from simulation immediately during the powered boost phase. Coast deceleration matches simulation closely, isolating the deficit to boost propulsion or liftoff mass.',
      metadata: {
        dry_mass_kg: 1.10,
        liftoff_mass_kg: 1.45,
        length_m: 1.40,
        diameter_m: 0.068,
        target_apogee_m: targetApogee,
        recovery: 'Single-deploy at apogee'
      },
      actual: act,
      sim: sim
    };
  }

  // 5. PATHOLOGY: TRANSONIC STATIC PORT MACH DIP
  function createTransonicMachDip() {
    const base = {
      tStart: -2.0,
      tEnd: 195.0,
      dtOut: 0.2,
      dryMassKg: 1.95,
      propMassKg: 1.35,
      burnTimeS: 2.2,
      thrustN: 515.0,
      refAreaM2: Math.PI * Math.pow(0.054 / 2, 2),
      cdBoost: 0.46,
      cdCoast: 0.48,
      deployMode: 'apogee',
      drogueCdA: 0.052,
      mainCdA: 1.10,
      mainAltM: 250.0
    };

    const sim = simulateTrajectory(Object.assign({}, base, {
      noiseAlt: 0,
      noiseGps: 0,
      noiseAcc: 0
    }));

    const act = simulateTrajectory(Object.assign({}, base, {
      machDipPeakM: 75.0, // Localized +75 m barometric spike at Mach ~1.0
      noiseAlt: 1.0,
      noiseGps: 2.5,
      noiseAcc: 1.4,
      seed: 5005
    }));

    const targetApogee = Math.round(Math.max(...sim.altitude_m));

    return {
      id: 'pathology-baro-mach-dip',
      name: 'Transonic Static Port Barometric Artifact (Mach Dip)',
      category: 'ANOMALY',
      rocket: '54 mm Carbon Minimum-Diameter Airframe',
      motor: 'Commercial K550-class (supersonic boost)',
      apogeeTargetM: targetApogee,
      description: 'Transonic flight exceeding Mach 1.1. GPS altitude tracks the simulation continuously while the barometric sensor exhibits a localized +75 m false altitude spike across the transonic boundary.',
      metadata: {
        dry_mass_kg: 1.95,
        liftoff_mass_kg: 3.30,
        length_m: 1.85,
        diameter_m: 0.054,
        target_apogee_m: targetApogee,
        recovery: 'Dual-deploy (drogue at apogee, main at 250 m AGL)'
      },
      actual: act,
      sim: sim
    };
  }

  // 6. PATHOLOGY: COAST-PHASE AERODYNAMIC DRAG EXCESS
  function createFinFlutterDrag() {
    const base = {
      tStart: -2.0,
      tEnd: 130.0,
      dtOut: 0.2,
      dryMassKg: 1.85,
      propMassKg: 0.80,
      burnTimeS: 2.0,
      thrustN: 345.0,
      refAreaM2: Math.PI * Math.pow(0.075 / 2, 2),
      cdBoost: 0.45,
      deployMode: 'apogee',
      drogueCdA: 0.14,
      mainCdA: 1.05,
      mainAltM: 200.0
    };

    const sim = simulateTrajectory(Object.assign({}, base, {
      cdCoast: 0.45,
      noiseAlt: 0,
      noiseGps: 0,
      noiseAcc: 0
    }));

    const act = simulateTrajectory(Object.assign({}, base, {
      cdCoast: 0.88, // Elevated coast drag (e.g. fin flutter / surface roughness / angle of attack)
      noiseAlt: 0.8,
      noiseGps: 2.0,
      noiseAcc: 1.1,
      seed: 6006
    }));

    const targetApogee = Math.round(Math.max(...sim.altitude_m));

    return {
      id: 'pathology-high-coast-drag-fin-flutter',
      name: 'Coast-Phase Aerodynamic Drag Excess',
      category: 'ANOMALY',
      rocket: '75 mm Fiberglass Airframe',
      motor: 'Commercial J420-class (2.0 s burn)',
      apogeeTargetM: targetApogee,
      description: 'Boost velocity matches simulation closely, but deceleration after burnout is systematically higher than modeled, reducing apogee significantly relative to prediction.',
      metadata: {
        dry_mass_kg: 1.85,
        liftoff_mass_kg: 2.65,
        length_m: 1.75,
        diameter_m: 0.075,
        target_apogee_m: targetApogee,
        recovery: 'Dual-deploy (drogue at apogee, main at 200 m AGL)'
      },
      actual: act,
      sim: sim
    };
  }

  const catalog = [
    createNominalDualDeploy(),
    createEarlyEjection(),
    createLawnDart(),
    createMotorUnderburn(),
    createTransonicMachDip(),
    createFinFlutterDrag()
  ];

  function getAllFlights() {
    return catalog;
  }

  function getFlightById(id) {
    return catalog.find(f => f.id === id) || catalog[0];
  }

  return {
    getAllFlights,
    getFlightById,
    simulateTrajectory
  };
});
