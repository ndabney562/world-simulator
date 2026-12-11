//! Integration tests for L4–L6 continuous globe `PlanetSimulation`.

use ws_sim::SimTime;
use ws_sim::planet::{PlanetIntervention, PlanetSimulation};

#[test]
fn ten_year_warp_is_deterministic_and_conserves_population() {
    let mut a = PlanetSimulation::new(71449, SimTime::EPOCH);
    let mut b = PlanetSimulation::new(71449, SimTime::EPOCH);

    a.apply(PlanetIntervention::EconomicShock { origin_city: 1 });
    b.apply(PlanetIntervention::EconomicShock { origin_city: 1 });

    a.step_days(3650);
    b.step_days(3650);

    a.assert_conservation().unwrap();
    b.assert_conservation().unwrap();
    assert_eq!(a.snapshot().day, 3650);
    assert_eq!(a.snapshot().state_hash, b.snapshot().state_hash);
}

#[test]
fn pandemic_corridor_spread_aid_heatwave_and_goals_work_causally() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    assert_eq!(sim.cities().len(), 12);
    assert_eq!(sim.corridors().len(), 18);

    let shock_root = sim.apply(PlanetIntervention::EconomicShock { origin_city: 1 });
    assert!(
        sim.consequences(shock_root)
            .iter()
            .any(|e| e.kind == "shock_contagion")
    );
    assert!(sim.snapshot().global_order < 0);

    let pan_root = sim.apply(PlanetIntervention::Pandemic {
        origin_city: 2,
        duration_days: 30,
    });
    sim.apply(PlanetIntervention::EconomicShock { origin_city: 8 });
    sim.apply(PlanetIntervention::GlobalHeatwave {
        delta_mdeg_c: 300,
        duration_days: 10,
    });
    sim.step_days(14);
    assert!(
        sim.consequences(pan_root)
            .iter()
            .any(|e| e.kind == "pandemic_spread")
    );
    assert!(sim.goals()[1].completed); // Planetary Crisis

    sim.apply(PlanetIntervention::GlobalAid { target_city: 0 });
    assert_eq!(sim.snapshot().active_pandemics, 0);
    assert!(sim.goals()[2].completed); // Pandemic Contained

    let heat_root = sim.apply(PlanetIntervention::GlobalHeatwave {
        delta_mdeg_c: 400,
        duration_days: 10,
    });
    sim.step_days(10);
    assert!(
        sim.consequences(heat_root)
            .iter()
            .any(|e| e.kind == "heatwave_ended")
    );

    sim.apply(PlanetIntervention::ClimateAccord);
    sim.apply(PlanetIntervention::ClimateAccord);
    sim.apply(PlanetIntervention::ClimateAccord);
    assert!(sim.snapshot().temp_anomaly_mdeg_c <= 1000);
    assert!(sim.goals()[3].completed); // Climate Stabilized
    assert!(sim.goals()[0].completed); // Global Stability
    sim.assert_conservation().unwrap();
}
