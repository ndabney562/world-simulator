//! Integration tests for multi-city L0–L3 `RegionSimulation`.

use std::path::PathBuf;
use ws_sim::SimTime;
use ws_sim::region::{RegionCamera, RegionIntervention, RegionSimulation};
use ws_world::region::RegionTile;

fn load_starter(file: &str) -> RegionTile {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../data/regions")
        .join(file);
    let raw = std::fs::read_to_string(path).unwrap();
    RegionTile::from_json(&raw).unwrap()
}

#[test]
fn all_starter_cities_simulate_24h_with_camera_lod_and_exact_conservation() {
    for file in [
        "us-nyc-bay-ridge.tile.json",
        "jp-tokyo-shibuya.tile.json",
        "gb-london-soho.tile.json",
    ] {
        let tile = load_starter(file);
        let mut sim_a = RegionSimulation::new(tile.clone(), 71449, SimTime::EPOCH).unwrap();
        let mut sim_b = RegionSimulation::new(tile, 71449, SimTime::EPOCH).unwrap();

        sim_a.assert_conservation().unwrap();
        for t in 0..1440 {
            if t % 120 == 0 {
                let cam = RegionCamera {
                    east_m: ((t as f64) * 0.25) % 90.0 - 45.0,
                    north_m: 15.0,
                    l1_radius_m: 60.0,
                };
                sim_a.set_camera(cam);
                sim_b.set_camera(cam);
                sim_a.assert_conservation().unwrap();
            }
            sim_a.step();
            sim_b.step();
        }
        sim_a.assert_conservation().unwrap();
        assert_eq!(
            sim_a.snapshot().state_hash,
            sim_b.snapshot().state_hash,
            "{file}"
        );
        assert_eq!(sim_a.snapshot().tick, 1440);
    }
}

#[test]
fn grounded_interventions_record_causal_consequences_and_shift_order() {
    let tile = load_starter("jp-tokyo-shibuya.tile.json");
    let target = tile
        .buildings
        .iter()
        .find(|b| b.residential_units > 0)
        .unwrap()
        .source_id;
    let mut sim = RegionSimulation::new(tile, 42, SimTime::EPOCH).unwrap();
    assert_eq!(sim.snapshot().order_score, 0);

    let outbreak_root = sim.apply(RegionIntervention::Outbreak {
        target_building: target,
        duration_ticks: 180,
    });
    assert!(sim.snapshot().sick_count > 0);
    assert!(sim.snapshot().order_score < 0);
    assert!(sim.consequences(outbreak_root).len() >= 2);

    let outage_root = sim.apply(RegionIntervention::PowerOutage {
        target_building: target,
        duration_ticks: 30,
    });
    assert!(sim.consequences(outage_root).len() >= 2);

    let storm_root = sim.apply(RegionIntervention::Storm { duration_ticks: 20 });
    assert!(sim.snapshot().storm_active);
    assert!(sim.consequences(storm_root).len() >= 2);

    let aid_root = sim.apply(RegionIntervention::DeliverAid {
        target_building: target,
    });
    assert!(sim.consequences(aid_root).len() >= 2);
    assert_eq!(sim.snapshot().sick_count, 0);

    for _ in 0..30 {
        sim.step();
    }
    sim.assert_conservation().unwrap();
    assert!(!sim.snapshot().storm_active);
    assert!(
        sim.consequences(storm_root)
            .iter()
            .any(|e| e.kind == "storm_ended"),
        "storm completion must stay causally linked to storm_root"
    );
    assert!(
        sim.consequences(outage_root)
            .iter()
            .any(|e| e.kind == "power_restored"),
        "power restoration must stay causally linked to outage_root"
    );

    let mut short_storm = RegionSimulation::new(
        load_starter("jp-tokyo-shibuya.tile.json"),
        42,
        SimTime::EPOCH,
    )
    .unwrap();
    let mut long_storm = short_storm.clone();
    short_storm.apply(RegionIntervention::Storm { duration_ticks: 10 });
    long_storm.apply(RegionIntervention::Storm { duration_ticks: 30 });
    assert_ne!(
        short_storm.snapshot().state_hash,
        long_storm.snapshot().state_hash
    );
}

#[test]
fn calm_disrupt_and_societal_goals_complete_deterministically() {
    let tile = load_starter("gb-london-soho.tile.json");
    let targets: Vec<u64> = tile
        .buildings
        .iter()
        .filter(|b| b.residential_units > 0)
        .map(|b| b.source_id)
        .collect();
    assert!(!targets.is_empty());

    let mut order_sim = RegionSimulation::new(tile.clone(), 99, SimTime::EPOCH).unwrap();
    let initial_stats = order_sim.society_stats();
    assert!(initial_stats.household_count > 0);
    assert_eq!(initial_stats.goals_total, 4);
    assert_eq!(initial_stats.goals_completed, 0);

    for _ in 0..3 {
        for &bid in &targets {
            let root = order_sim.apply(RegionIntervention::Calm {
                target_building: bid,
            });
            assert!(
                order_sim
                    .consequences(root)
                    .iter()
                    .any(|e| e.kind == "residents_calmed")
            );
        }
    }
    assert!(order_sim.snapshot().order_score >= 20);
    assert!(order_sim.goals()[0].completed);
    assert!(
        order_sim
            .events()
            .iter()
            .any(|e| e.kind == "goal_completed" && e.subject == 1)
    );

    order_sim.apply(RegionIntervention::DeliverAid {
        target_building: targets[0],
    });
    assert!(order_sim.goals()[2].completed);

    order_sim.apply(RegionIntervention::Storm { duration_ticks: 5 });
    for _ in 0..5 {
        order_sim.step();
    }
    assert!(order_sim.goals()[3].completed);

    let mut disorder_sim = RegionSimulation::new(tile, 99, SimTime::EPOCH).unwrap();
    for _ in 0..3 {
        for &bid in &targets {
            let root = disorder_sim.apply(RegionIntervention::Disrupt {
                target_building: bid,
            });
            assert!(
                disorder_sim
                    .consequences(root)
                    .iter()
                    .any(|e| e.kind == "residents_disrupted")
            );
        }
    }
    assert!(disorder_sim.snapshot().order_score <= -15);
    assert!(disorder_sim.goals()[1].completed);
    assert!(
        disorder_sim
            .events()
            .iter()
            .any(|e| e.kind == "goal_completed" && e.subject == 2)
    );
}

#[test]
fn daily_household_budget_settles_at_midnight() {
    let tile = load_starter("us-nyc-bay-ridge.tile.json");
    let mut sim = RegionSimulation::new(tile, 1234, SimTime::EPOCH).unwrap();
    let before: Vec<i64> = sim.households().iter().map(|h| h.savings_cents).collect();
    for _ in 0..1440 {
        sim.step();
    }
    let after: Vec<i64> = sim.households().iter().map(|h| h.savings_cents).collect();
    assert_ne!(before, after);
    sim.assert_conservation().unwrap();
}
