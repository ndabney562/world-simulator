//! Integration tests for Phase 5 Keplerian `SolarSystemSimulation`.

use ws_sim::SimTime;
use ws_sim::solar_system::{CelestialIntervention, SolarSystemSimulation};

#[test]
fn earth_completes_orbital_year_and_century_warp_is_deterministic() {
    let mut a = SolarSystemSimulation::new(71449, SimTime::EPOCH);
    let mut b = SolarSystemSimulation::new(71449, SimTime::EPOCH);

    assert_eq!(a.bodies().len(), 10);
    let earth0 = a.bodies()[3].clone();
    assert!((0.98..=1.02).contains(&earth0.distance_sun_au));

    a.step_days(365);
    let earth1 = a.bodies()[3].clone();
    let dx = earth1.x_au - earth0.x_au;
    let dy = earth1.y_au - earth0.y_au;
    let dz = earth1.z_au - earth0.z_au;
    let return_dist = (dx * dx + dy * dy + dz * dz).sqrt();
    assert!(return_dist < 0.025, "return_dist={return_dist}");

    a.step_days(36_135);
    b.step_days(36_500);
    assert_eq!(a.snapshot().day, 36_500);
    assert_eq!(a.snapshot().state_hash, b.snapshot().state_hash);
}

#[test]
fn celestial_interventions_emit_causal_events_and_decay() {
    let mut sim = SolarSystemSimulation::new(42, SimTime::EPOCH);

    let flare_root = sim.apply(CelestialIntervention::SolarFlare { magnitude: 5 });
    assert!(sim.snapshot().geomagnetic_storm_active);
    assert!(
        sim.consequences(flare_root)
            .iter()
            .any(|e| e.kind == "earth_geomagnetic_storm")
    );

    let flyby_root = sim.apply(CelestialIntervention::AsteroidFlyby {
        target_body: 3,
        miss_distance_km: 42_000,
    });
    assert!(sim.snapshot().threat_alert_active);
    assert!(
        sim.consequences(flyby_root)
            .iter()
            .any(|e| e.kind == "orbital_deflection_alert")
    );

    sim.step_days(14);
    assert!(!sim.snapshot().geomagnetic_storm_active);
    assert!(!sim.snapshot().threat_alert_active);
    assert!(
        sim.consequences(flare_root)
            .iter()
            .any(|e| e.kind == "geomagnetic_storm_ended")
    );
    assert!(
        sim.consequences(flyby_root)
            .iter()
            .any(|e| e.kind == "threat_passed")
    );

    let dim_root = sim.apply(CelestialIntervention::SolarDimming { delta_ppm: -10_000 });
    assert!(sim.snapshot().earth_temp_delta_mdeg_c < 0);
    assert!(
        sim.consequences(dim_root)
            .iter()
            .any(|e| e.kind == "irradiance_shift")
    );

    let def_root = sim.apply(CelestialIntervention::DeflectThreat);
    assert!(
        sim.consequences(def_root)
            .iter()
            .any(|e| e.kind == "planet_relief")
    );
}
