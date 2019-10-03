/**
 * Rocket Flight Doctor (RFD) Flight Catalog & Benchmarks v2.0.0
 * Curated Telemetry & Simulation Datasets (Nominal + Pathologies)
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./rfd-physics'));
  } else {
    root.RFDCatalog = factory(root.RFDPhysics);
  }
})(typeof self !== 'undefined' ? self : this, function (Physics) {
  'use strict';

  /**
   * Helper to generate synthetic telemetry points
   */
  function buildCurve(tArr, fnAlt, fnVel, fnAcc, noiseAlt = 0.5, noiseAcc = 0.8) {
    const n = tArr.length;
    const altBaro = new Float64Array(n);
    const altGps = new Float64Array(n);
    const velZ = new Float64Array(n);
    const accZ = new Float64Array(n);

    // Simple deterministic pseudo-random for repeatability
    let seed = 12345;
    function rand() {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647) * 2 - 1;
    }

    for (let i = 0; i < n; i++) {
      const t = tArr[i];
      const a = fnAlt(t);
      const v = fnVel(t);
      const acc = fnAcc(t);

      velZ[i] = Math.round(v * 100) / 100;
      accZ[i] = Math.round((acc + rand() * noiseAcc) * 100) / 100;
      altBaro[i] = Math.max(0, Math.round((a + rand() * noiseAlt) * 10) / 10);
      altGps[i] = Math.max(0, Math.round((a + rand() * noiseAlt * 2.5) * 10) / 10);
    }

    return {
      time_s: Array.from(tArr),
      altitude_baro_m: Array.from(altBaro),
      altitude_gps_m: Array.from(altGps),
      velocity_z_m_s: Array.from(velZ),
      accel_z_m_s2: Array.from(accZ)
    };
  }

  // 1. BENCHMARK NOMINAL DUAL DEPLOY (L-Class 1850m)
  function createNominalDualDeploy() {
    const tMax = 120;
    const dt = 0.2;
    const tArr = [];
    for (let t = -2; t <= tMax; t += dt) tArr.push(Math.round(t * 10) / 10);

    // Actual Flight
    const act = buildCurve(tArr, (t) => {
      if (t < 0) return 0;
      if (t <= 2.4) return 0.5 * 115 * t * t; // Boost
      const hBurn = 0.5 * 115 * 2.4 * 2.4; // 331.2m
      const vBurn = 115 * 2.4; // 276 m/s
      if (t <= 16.8) {
        const tc = t - 2.4;
        return hBurn + vBurn * tc - 0.5 * 19.1 * tc * tc; // Coast to apogee ~1845m
      }
      if (t <= 74.5) {
        // Drogue descent at 22.5 m/s
        return Math.max(250, 1845 - 22.5 * (t - 16.8));
      }
      // Main descent at 5.5 m/s
      return Math.max(0, 250 - 5.5 * (t - 74.5));
    }, (t) => {
      if (t < 0) return 0;
      if (t <= 2.4) return 115 * t;
      if (t <= 16.8) return 276 - 19.1 * (t - 2.4);
      if (t <= 74.5) return -22.5;
      if (t <= 118) return -5.5;
      return 0;
    }, (t) => {
      if (t < 0) return 9.81;
      if (t <= 2.4) return 115 + 9.81; // ~12.7 G
      if (t <= 16.8) return -9.3; // Aero drag + gravity
      if (t <= 17.2) return -38.0; // Drogue shock
      if (t <= 74.5) return 9.81; // Terminal descent
      if (t <= 75.2) return 45.0; // Main opening shock
      if (t <= 118) return 9.81;
      return 9.81;
    }, 0.8, 1.2);

    // Simulation Reference
    const sim = buildCurve(tArr, (t) => {
      if (t < 0) return 0;
      if (t <= 2.4) return 0.5 * 116 * t * t;
      const hBurn = 0.5 * 116 * 2.4 * 2.4;
      const vBurn = 116 * 2.4;
      if (t <= 16.8) {
        const tc = t - 2.4;
        return hBurn + vBurn * tc - 0.5 * 18.9 * tc * tc; // Sim apogee 1860m
      }
      if (t <= 74.0) return Math.max(250, 1860 - 22.0 * (t - 16.8));
      return Math.max(0, 250 - 5.3 * (t - 74.0));
    }, (t) => {
      if (t < 0) return 0;
      if (t <= 2.4) return 116 * t;
      if (t <= 16.8) return 278 - 18.9 * (t - 2.4);
      if (t <= 74.0) return -22.0;
      return -5.3;
    }, (t) => {
      if (t < 0) return 9.81;
      if (t <= 2.4) return 116 + 9.81;
      if (t <= 16.8) return -9.1;
      return 9.81;
    }, 0, 0);

    return {
      id: 'benchmark-nominal-dual-deploy',
      name: 'Nominal L-Class Dual Deployment (1850m)',
      category: 'BENCHMARK',
      rocket: 'AeroTech Mirage Pro 98mm',
      motor: 'AeroTech L1000W (Total Impulse 3420 N·s)',
      apogeeTargetM: 1860,
      description: 'Textbook high-power flight. Clean rail exit, supersonic margin check (M=0.82), drogue ejection exactly at apogee, and main deployment at 250m AGL.',
      metadata: {
        dry_mass_kg: 4.20,
        liftoff_mass_kg: 6.85,
        length_m: 2.45,
        diameter_m: 0.098,
        target_apogee_m: 1860
      },
      actual: act,
      sim: sim,
      expected_events: {
        liftoff: 0.0,
        burnout: 2.4,
        apogee: 16.8,
        drogue: 17.0,
        main: 74.5,
        landing: 118.0
      }
    };
  }

  // 2. PATHOLOGY: EARLY EJECTION AT HIGH SPEED
  function createEarlyEjection() {
    const tMax = 35;
    const dt = 0.2;
    const tArr = [];
    for (let t = -2; t <= tMax; t += dt) tArr.push(Math.round(t * 10) / 10);

    const act = buildCurve(tArr, (t) => {
      if (t < 0) return 0;
      if (t <= 1.8) return 0.5 * 85 * t * t; // Boost
      const hBurn = 0.5 * 85 * 1.8 * 1.8; // 137.7m
      const vBurn = 85 * 1.8; // 153 m/s
      if (t <= 8.4) {
        const tc = t - 1.8;
        return hBurn + vBurn * tc - 0.5 * 12.5 * tc * tc; // At t=8.4, h=677m, v=112 m/s
      }
      if (t <= 9.0) {
        // Violently shredded parachute at 112 m/s
        return 677 + 25 * (t - 8.4);
      }
      // Rapid descent at -46 m/s
      return Math.max(0, 692 - 46.0 * (t - 9.0));
    }, (t) => {
      if (t < 0) return 0;
      if (t <= 1.8) return 85 * t;
      if (t <= 8.4) return 153 - 12.5 * (t - 1.8);
      if (t <= 9.0) return 40;
      if (t <= 24.0) return -46.0;
      return 0;
    }, (t) => {
      if (t < 0) return 9.81;
      if (t <= 1.8) return 85 + 9.81;
      if (t < 8.4) return -12.5;
      if (t <= 8.8) return -185.0; // Extreme 19 G deployment shock!
      if (t <= 24.0) return 9.81;
      return 9.81;
    }, 1.2, 2.5);

    const sim = buildCurve(tArr, (t) => {
      if (t < 0) return 0;
      if (t <= 1.8) return 0.5 * 85 * t * t;
      const hBurn = 0.5 * 85 * 1.8 * 1.8;
      const vBurn = 85 * 1.8;
      if (t <= 13.5) {
        const tc = t - 1.8;
        return hBurn + vBurn * tc - 0.5 * 11.2 * tc * tc; // Expected apogee 910m at t=13.5s
      }
      return Math.max(0, 910 - 7.5 * (t - 13.5));
    }, (t) => {
      if (t < 0) return 0;
      if (t <= 1.8) return 85 * t;
      if (t <= 13.5) return 153 - 11.2 * (t - 1.8);
      return -7.5;
    }, (t) => {
      if (t < 0) return 9.81;
      if (t <= 1.8) return 85 + 9.81;
      if (t <= 13.5) return -11.2;
      return 9.81;
    }, 0, 0);

    return {
      id: 'pathology-early-ejection-high-speed',
      name: 'Pathology: High-Speed Early Ejection Shock',
      category: 'PATHOLOGY',
      rocket: 'PML Horizon 75mm',
      motor: 'Cesaroni J380 (5-second short delay grain)',
      apogeeTargetM: 910,
      description: 'Catastrophic premature ejection. Charge fired 5.1s before apogee while ascending at 112 m/s. Dynamic pressure tore shroud lines, inducing a -18.8G shock and hard ground impact.',
      metadata: {
        dry_mass_kg: 1.65,
        liftoff_mass_kg: 2.45,
        length_m: 1.65,
        diameter_m: 0.075,
        target_apogee_m: 910
      },
      actual: act,
      sim: sim,
      expected_events: {
        liftoff: 0.0,
        burnout: 1.8,
        apogee: 8.8,
        drogue: 8.4,
        landing: 24.0
      }
    };
  }

  // 3. PATHOLOGY: LAWN DART NO DEPLOYMENT
  function createLawnDart() {
    const tMax = 30;
    const dt = 0.2;
    const tArr = [];
    for (let t = -2; t <= tMax; t += dt) tArr.push(Math.round(t * 10) / 10);

    const act = buildCurve(tArr, (t) => {
      if (t < 0) return 0;
      if (t <= 1.6) return 0.5 * 78 * t * t;
      const hBurn = 0.5 * 78 * 1.6 * 1.6;
      const vBurn = 78 * 1.6;
      if (t <= 12.2) {
        const tc = t - 1.6;
        return hBurn + vBurn * tc - 0.5 * 11.8 * tc * tc; // Apogee ~815m at t=12.2s
      }
      // Ballistic free-fall with terminal velocity ~125 m/s
      const td = t - 12.2;
      return Math.max(0, 815 - 0.5 * 9.81 * td * td * Math.min(1.0, 125 / (9.81 * td + 1e-4)));
    }, (t) => {
      if (t < 0) return 0;
      if (t <= 1.6) return 78 * t;
      if (t <= 12.2) return 124.8 - 11.8 * (t - 1.6);
      const td = t - 12.2;
      return -Math.min(125, 9.81 * td * 1.8);
    }, (t) => {
      if (t < 0) return 9.81;
      if (t <= 1.6) return 78 + 9.81;
      if (t <= 12.2) return -11.8;
      if (t < 23.8) return -9.81 + 3.0; // Aero drag opposes freefall
      return 250.0; // Terminal ground impact spike
    }, 1.0, 1.5);

    const sim = buildCurve(tArr, (t) => {
      if (t < 0) return 0;
      if (t <= 1.6) return 0.5 * 78 * t * t;
      const hBurn = 0.5 * 78 * 1.6 * 1.6;
      const vBurn = 78 * 1.6;
      if (t <= 12.2) {
        const tc = t - 1.6;
        return hBurn + vBurn * tc - 0.5 * 11.8 * tc * tc;
      }
      return Math.max(0, 815 - 6.0 * (t - 12.2));
    }, (t) => {
      if (t < 0) return 0;
      if (t <= 1.6) return 78 * t;
      if (t <= 12.2) return 124.8 - 11.8 * (t - 1.6);
      return -6.0;
    }, (t) => {
      if (t < 0) return 9.81;
      if (t <= 1.6) return 78 + 9.81;
      return 9.81;
    }, 0, 0);

    return {
      id: 'pathology-lawn-dart-no-deploy',
      name: 'Pathology: Ballistic Lawn Dart (Zero Deployment)',
      category: 'PATHOLOGY',
      rocket: 'Loc Precision Vulcanite',
      motor: 'AeroTech H128W',
      apogeeTargetM: 815,
      description: 'Ejection charge failure. Rocket reached apogee normally at 815m, failed to separate, and tumbled into ballistic terminal free-fall impacting at -125 m/s.',
      metadata: {
        dry_mass_kg: 0.85,
        liftoff_mass_kg: 1.15,
        length_m: 1.20,
        diameter_m: 0.054,
        target_apogee_m: 815
      },
      actual: act,
      sim: sim,
      expected_events: {
        liftoff: 0.0,
        burnout: 1.6,
        apogee: 12.2,
        landing: 23.8
      }
    };
  }

  // 4. PATHOLOGY: MOTOR UNDERBURN
  function createMotorUnderburn() {
    const tMax = 65;
    const dt = 0.2;
    const tArr = [];
    for (let t = -2; t <= tMax; t += dt) tArr.push(Math.round(t * 10) / 10);

    // Actual delivered 240 N·s vs 320 N·s expected (-25% impulse)
    const act = buildCurve(tArr, (t) => {
      if (t < 0) return 0;
      if (t <= 1.5) return 0.5 * 38 * t * t; // Low accel 38 m/s^2 vs 58 m/s^2
      const hBurn = 0.5 * 38 * 1.5 * 1.5; // 42.7m
      const vBurn = 38 * 1.5; // 57 m/s
      if (t <= 8.8) {
        const tc = t - 1.5;
        return hBurn + vBurn * tc - 0.5 * 11.5 * tc * tc; // Apogee ~408m vs 530m
      }
      return Math.max(0, 408 - 7.5 * (t - 8.8));
    }, (t) => {
      if (t < 0) return 0;
      if (t <= 1.5) return 38 * t;
      if (t <= 8.8) return 57 - 11.5 * (t - 1.5);
      return -7.5;
    }, (t) => {
      if (t < 0) return 9.81;
      if (t <= 1.5) return 38 + 9.81;
      if (t <= 8.8) return -11.5;
      return 9.81;
    }, 0.6, 0.8);

    const sim = buildCurve(tArr, (t) => {
      if (t < 0) return 0;
      if (t <= 1.5) return 0.5 * 58 * t * t;
      const hBurn = 0.5 * 58 * 1.5 * 1.5;
      const vBurn = 58 * 1.5; // 87 m/s
      if (t <= 10.2) {
        const tc = t - 1.5;
        return hBurn + vBurn * tc - 0.5 * 11.2 * tc * tc; // Sim apogee 532m
      }
      return Math.max(0, 532 - 7.0 * (t - 10.2));
    }, (t) => {
      if (t < 0) return 0;
      if (t <= 1.5) return 58 * t;
      if (t <= 10.2) return 87 - 11.2 * (t - 1.5);
      return -7.0;
    }, (t) => {
      if (t < 0) return 9.81;
      if (t <= 1.5) return 58 + 9.81;
      if (t <= 10.2) return -11.2;
      return 9.81;
    }, 0, 0);

    return {
      id: 'pathology-motor-underburn',
      name: 'Pathology: Solid Motor Propellant Underburn (-23% Impulse)',
      category: 'PATHOLOGY',
      rocket: 'Madcow Super DX3',
      motor: 'Cesaroni H150 (Sub-nominal chamber pressure)',
      apogeeTargetM: 532,
      description: 'Motor underperformed by 23% in total impulse due to nozzle throat erosion or propellant degradation. Burnout velocity was 57 m/s vs 87 m/s simulated.',
      metadata: {
        dry_mass_kg: 1.10,
        liftoff_mass_kg: 1.45,
        length_m: 1.40,
        diameter_m: 0.068,
        target_apogee_m: 532
      },
      actual: act,
      sim: sim,
      expected_events: {
        liftoff: 0.0,
        burnout: 1.5,
        apogee: 8.8,
        main: 9.0,
        landing: 62.0
      }
    };
  }

  // 5. PATHOLOGY: TRANSONIC STATIC PORT MACH DIP
  function createTransonicMachDip() {
    const tMax = 50;
    const dt = 0.2;
    const tArr = [];
    for (let t = -2; t <= tMax; t += dt) tArr.push(Math.round(t * 10) / 10);

    const act = buildCurve(tArr, (t) => {
      if (t < 0) return 0;
      if (t <= 2.2) return 0.5 * 180 * t * t; // Mach 1.25 boost
      const hBurn = 0.5 * 180 * 2.2 * 2.2; // 435.6m
      const vBurn = 180 * 2.2; // 396 m/s
      if (t <= 14.5) {
        const tc = t - 2.2;
        let base = hBurn + vBurn * tc - 0.5 * 21.0 * tc * tc;
        // Transonic static pressure dip artifact at t=1.8 to 2.8s
        if (t >= 1.8 && t <= 2.8) {
          base += 65.0 * Math.sin((t - 1.8) * Math.PI / 1.0); // +65m false pressure drop
        }
        return base;
      }
      return Math.max(0, 1620 - 15.0 * (t - 14.5));
    }, (t) => {
      if (t < 0) return 0;
      if (t <= 2.2) return 180 * t;
      if (t <= 14.5) return 396 - 21.0 * (t - 2.2);
      return -15.0;
    }, (t) => {
      if (t < 0) return 9.81;
      if (t <= 2.2) return 180 + 9.81;
      return -21.0;
    }, 1.5, 2.0);

    const sim = buildCurve(tArr, (t) => {
      if (t < 0) return 0;
      if (t <= 2.2) return 0.5 * 180 * t * t;
      const hBurn = 0.5 * 180 * 2.2 * 2.2;
      const vBurn = 180 * 2.2;
      if (t <= 14.5) {
        const tc = t - 2.2;
        return hBurn + vBurn * tc - 0.5 * 21.0 * tc * tc;
      }
      return Math.max(0, 1620 - 15.0 * (t - 14.5));
    }, (t) => {
      if (t < 0) return 0;
      if (t <= 2.2) return 180 * t;
      if (t <= 14.5) return 396 - 21.0 * (t - 2.2);
      return -15.0;
    }, (t) => {
      if (t < 0) return 9.81;
      if (t <= 2.2) return 180 + 9.81;
      return -21.0;
    }, 0, 0);

    return {
      id: 'pathology-baro-mach-dip',
      name: 'Pathology: Transonic Mach Dip (Static Port Pressure Artifact)',
      category: 'PATHOLOGY',
      rocket: 'Mach Buster Carbon Dart 54mm',
      motor: 'AeroTech K550W (Max Mach 1.32)',
      apogeeTargetM: 1620,
      description: 'Transonic shockwave detachment over the avionics bay static port caused a false +65m barometric pressure spike near Mach 1.0, risking premature apogee trigger.',
      metadata: {
        dry_mass_kg: 2.10,
        liftoff_mass_kg: 3.45,
        length_m: 1.85,
        diameter_m: 0.054,
        target_apogee_m: 1620
      },
      actual: act,
      sim: sim,
      expected_events: {
        liftoff: 0.0,
        burnout: 2.2,
        apogee: 14.5,
        drogue: 14.8,
        landing: 48.0
      }
    };
  }

  // 6. PATHOLOGY: HIGH COAST DRAG FIN FLUTTER
  function createFinFlutterDrag() {
    const tMax = 60;
    const dt = 0.2;
    const tArr = [];
    for (let t = -2; t <= tMax; t += dt) tArr.push(Math.round(t * 10) / 10);

    const act = buildCurve(tArr, (t) => {
      if (t < 0) return 0;
      if (t <= 2.0) return 0.5 * 110 * t * t; // Boost to 220 m/s
      const hBurn = 0.5 * 110 * 2.0 * 2.0; // 220m
      const vBurn = 110 * 2.0; // 220 m/s
      if (t <= 11.8) {
        const tc = t - 2.0;
        // Flutter causes severe drag (effective g ~ 28.5 m/s^2 vs 16.5)
        return hBurn + vBurn * tc - 0.5 * 28.5 * tc * tc; // Apogee ~885m
      }
      return Math.max(0, 885 - 12.0 * (t - 11.8));
    }, (t) => {
      if (t < 0) return 0;
      if (t <= 2.0) return 110 * t;
      if (t <= 11.8) return 220 - 28.5 * (t - 2.0);
      return -12.0;
    }, (t) => {
      if (t < 0) return 9.81;
      if (t <= 2.0) return 110 + 9.81;
      if (t <= 11.8) return -28.5; // High deceleration from oscillating fins
      return 9.81;
    }, 0.8, 1.4);

    const sim = buildCurve(tArr, (t) => {
      if (t < 0) return 0;
      if (t <= 2.0) return 0.5 * 110 * t * t;
      const hBurn = 0.5 * 110 * 2.0 * 2.0;
      const vBurn = 110 * 2.0;
      if (t <= 14.5) {
        const tc = t - 2.0;
        return hBurn + vBurn * tc - 0.5 * 16.5 * tc * tc; // Expected apogee 1195m
      }
      return Math.max(0, 1195 - 12.0 * (t - 14.5));
    }, (t) => {
      if (t < 0) return 0;
      if (t <= 2.0) return 110 * t;
      if (t <= 14.5) return 220 - 16.5 * (t - 2.0);
      return -12.0;
    }, (t) => {
      if (t < 0) return 9.81;
      if (t <= 2.0) return 110 + 9.81;
      return -16.5;
    }, 0, 0);

    return {
      id: 'pathology-high-coast-drag-fin-flutter',
      name: 'Pathology: High Coast Drag / Aeroelastic Fin Flutter (-26% Apogee)',
      category: 'PATHOLOGY',
      rocket: 'Fiberglass Arrow 75mm',
      motor: 'AeroTech J420R',
      apogeeTargetM: 1195,
      description: 'Aeroelastic fin flutter during coast induced +42% parasitic drag over OpenRocket predictions, collapsing apogee from 1195m to 885m.',
      metadata: {
        dry_mass_kg: 1.85,
        liftoff_mass_kg: 2.65,
        length_m: 1.75,
        diameter_m: 0.075,
        target_apogee_m: 1195
      },
      actual: act,
      sim: sim,
      expected_events: {
        liftoff: 0.0,
        burnout: 2.0,
        apogee: 11.8,
        landing: 58.0
      }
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
    getFlightById
  };
});
