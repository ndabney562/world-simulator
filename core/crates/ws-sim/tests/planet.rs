//! Integration tests for L4–L6 continuous globe `PlanetSimulation`.

use ws_sim::SimTime;
use ws_sim::pathogen::{ALL, Pathogen};
use ws_sim::planet::{DisasterKind, PlanetIntervention, PlanetSimulation, WorldStatus};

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

#[test]
fn outbreak_counts_infected_and_dead_and_sweeps_cities_then_burns_out() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    assert_eq!(sim.snapshot().world_status, WorldStatus::Stable);
    assert_eq!(sim.snapshot().total_infected, 0);

    let root = sim.apply(PlanetIntervention::Pandemic {
        origin_city: 2,
        duration_days: 30,
    });
    let start = sim.snapshot();
    assert!(start.total_infected > 0, "patient zero is a real count");
    assert_eq!(start.world_status, WorldStatus::Alert);

    let mut peak_infected = start.total_infected;
    let mut peak_cities = 1;
    for _ in 0..120 {
        sim.step_days(1);
        let s = sim.snapshot();
        peak_infected = peak_infected.max(s.total_infected);
        peak_cities = peak_cities.max(s.active_pandemics);
        sim.assert_conservation().unwrap();
    }
    let end = sim.snapshot();
    assert!(peak_infected > start.total_infected * 50, "outbreak grows");
    assert!(
        peak_cities >= 4,
        "outbreak reaches several cities, got {peak_cities}"
    );
    assert!(end.total_dead > 0);
    assert_eq!(end.total_infected, 0, "outbreak burns out");
    assert_eq!(end.world_status, WorldStatus::Stable);
    let kinds: Vec<_> = sim.consequences(root).iter().map(|e| e.kind).collect();
    assert!(kinds.contains(&"pandemic_spread"));
    assert!(kinds.contains(&"pandemic_ended"));
    // A recovered city is immune, so a burned-out outbreak cannot ping-pong forever.
    assert!(sim.cities().iter().any(|c| c.immune_days_remaining > 0));
}

#[test]
fn outbreak_spread_is_deterministic_and_seed_dependent() {
    let run = |seed| {
        let mut sim = PlanetSimulation::new(seed, SimTime::EPOCH);
        sim.apply(PlanetIntervention::Pandemic {
            origin_city: 1,
            duration_days: 30,
        });
        sim.step_days(45);
        (
            sim.snapshot().state_hash,
            sim.cities().iter().map(|c| c.infected).collect::<Vec<_>>(),
        )
    };
    assert_eq!(run(7), run(7));
    assert_ne!(run(7).0, run(8).0);
}

#[test]
fn aid_cures_the_infected_but_not_the_dead() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    sim.apply(PlanetIntervention::Pandemic {
        origin_city: 3,
        duration_days: 60,
    });
    sim.step_days(20);
    let before = sim.snapshot();
    assert!(before.total_infected > 0 && before.total_dead > 0);
    sim.apply(PlanetIntervention::GlobalAid { target_city: 0 });
    let after = sim.snapshot();
    assert_eq!(after.total_infected, 0);
    assert_eq!(after.total_dead, before.total_dead);
    sim.assert_conservation().unwrap();
}

#[test]
fn long_unchecked_outbreak_collapses_civilization_and_it_latches() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    let root = sim.apply(PlanetIntervention::Pandemic {
        origin_city: 2,
        duration_days: 400,
    });
    let mut reached = None;
    for day in 0..400 {
        sim.step_days(1);
        if sim.snapshot().world_status == WorldStatus::Collapse {
            reached = Some(day);
            break;
        }
    }
    assert!(reached.is_some(), "a 400 day outbreak must end the world");
    assert!(
        sim.consequences(root).is_empty()
            || sim
                .events()
                .iter()
                .any(|e| e.kind == "civilization_collapse")
    );
    sim.apply(PlanetIntervention::GlobalAid { target_city: 0 });
    assert_eq!(
        sim.snapshot().world_status,
        WorldStatus::Collapse,
        "collapse latches"
    );
    assert_eq!(
        sim.events()
            .iter()
            .filter(|e| e.kind == "civilization_collapse")
            .count(),
        1
    );
    sim.assert_conservation().unwrap();
}

#[test]
fn disaster_kills_displaces_and_picks_a_kind_from_climate() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    let before: Vec<u64> = sim.cities().iter().map(|c| c.population).collect();
    let climate = sim.cities()[3].climate;
    let root = sim.apply(PlanetIntervention::Disaster {
        city: 4,
        kind: None,
    });
    let c = &sim.cities()[3];
    assert_eq!(c.disaster, Some(DisasterKind::for_climate(climate)));
    assert!(c.dead > 0 && c.disaster_days_remaining > 0);
    assert!(c.population < before[3] - c.dead + 1, "refugees leave too");
    let moved_in: u64 = sim
        .cities()
        .iter()
        .enumerate()
        .filter(|(i, _)| *i != 3)
        .map(|(i, c)| c.population.saturating_sub(before[i]))
        .sum();
    assert!(moved_in > 0, "survivors flee along a corridor");
    let kinds: Vec<_> = sim.consequences(root).iter().map(|e| e.kind).collect();
    assert!(kinds.contains(&"disaster_struck") && kinds.contains(&"disaster_refugees"));
    assert_eq!(sim.snapshot().active_disasters, 1);
    assert_eq!(sim.snapshot().world_status, WorldStatus::Alert);
    sim.assert_conservation().unwrap();
    sim.step_days(30);
    assert_eq!(sim.snapshot().active_disasters, 0);
}

#[test]
fn earthquake_is_deadlier_than_wildfire_and_refugees_can_carry_an_outbreak() {
    let toll = |kind| {
        let mut sim = PlanetSimulation::new(5, SimTime::EPOCH);
        sim.apply(PlanetIntervention::Disaster {
            city: 1,
            kind: Some(kind),
        });
        sim.cities()[0].dead
    };
    assert!(toll(DisasterKind::Earthquake) > toll(DisasterKind::Wildfire));

    let mut sim = PlanetSimulation::new(5, SimTime::EPOCH);
    sim.apply(PlanetIntervention::Pandemic {
        origin_city: 1,
        duration_days: 30,
    });
    sim.apply(PlanetIntervention::Disaster {
        city: 1,
        kind: Some(DisasterKind::Flood),
    });
    assert!(
        sim.events()
            .iter()
            .any(|e| e.kind == "pandemic_spread" && e.detail.contains("refugees")),
        "refugees from an infected city seed the destination"
    );
    sim.assert_conservation().unwrap();
}

#[test]
fn deaths_come_out_of_the_infected_and_migration_keeps_infected_within_population() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    sim.apply(PlanetIntervention::EconomicShock { origin_city: 2 });
    sim.apply(PlanetIntervention::Pandemic {
        origin_city: 2,
        duration_days: 400,
    });
    for _ in 0..400 {
        sim.step_days(1);
        sim.assert_conservation().unwrap();
        for c in sim.cities() {
            assert!(
                c.infected <= c.population,
                "city {} infected > population",
                c.id
            );
        }
    }
}

#[test]
fn a_recovered_city_resists_reinfection_for_the_full_immunity_window() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    sim.apply(PlanetIntervention::Pandemic {
        origin_city: 1,
        duration_days: 1,
    });
    sim.step_days(1);
    assert!(sim.events().iter().any(|e| e.kind == "pandemic_ended"));
    // Burned out today: 150 protected days still ahead, none spent yet.
    assert_eq!(sim.cities()[0].immune_days_remaining, 150);
    sim.step_days(149);
    assert_eq!(
        sim.cities()[0].immune_days_remaining,
        1,
        "still protected on day 150"
    );
    sim.step_days(1);
    assert_eq!(sim.cities()[0].immune_days_remaining, 0);
}

#[test]
fn an_out_of_range_disaster_city_names_the_city_it_actually_hits() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    let root = sim.apply(PlanetIntervention::Disaster {
        city: 99,
        kind: Some(DisasterKind::Earthquake),
    });
    let root_event = sim.events().iter().find(|e| e.seq == root).unwrap();
    assert_eq!(root_event.subject, u64::from(sim.cities()[0].id));
    assert!(sim.cities()[0].dead > 0);
}

fn outbreak(seed: u64, pathogen: Pathogen, days: u32) -> PlanetSimulation {
    let mut sim = PlanetSimulation::new(seed, SimTime::EPOCH);
    sim.apply(PlanetIntervention::PandemicOf {
        origin_city: 1,
        duration_days: 120,
        pathogen,
    });
    sim.step_days(days);
    sim
}

#[test]
fn the_default_pandemic_is_the_virus_down_to_the_hash() {
    let mut a = PlanetSimulation::new(42, SimTime::EPOCH);
    a.apply(PlanetIntervention::Pandemic {
        origin_city: 1,
        duration_days: 120,
    });
    a.step_days(90);
    let b = outbreak(42, Pathogen::Virus, 90);
    assert_eq!(a.snapshot().state_hash, b.snapshot().state_hash);
    assert!(a.cities().iter().all(|c| c.pathogen == Pathogen::Virus));
}

#[test]
fn pathogens_spread_and_kill_differently() {
    // After 20 days in the origin city the pathogens line up by growth rate.
    let infected = |p| outbreak(7, p, 20).cities()[0].infected;
    let (virus, bact, fungus, prion) = (
        infected(Pathogen::Virus),
        infected(Pathogen::Bacterium),
        infected(Pathogen::Fungus),
        infected(Pathogen::Prion),
    );
    assert!(
        virus > bact && bact > fungus && fungus > prion,
        "{virus} {bact} {fungus} {prion}"
    );
    // A day's deaths per infected follow lethality: the prion is deadliest per case.
    let rate = |p: Pathogen| {
        let sim = outbreak(7, p, 20);
        let c = &sim.cities()[0];
        c.dead as f64 / (c.dead + c.infected).max(1) as f64
    };
    assert!(rate(Pathogen::Prion) > rate(Pathogen::Bacterium));
    assert!(rate(Pathogen::Bacterium) > rate(Pathogen::Virus));
}

#[test]
fn a_pathogen_travels_with_the_outbreak_and_resets_when_it_ends() {
    let sim = outbreak(11, Pathogen::Bacterium, 60);
    let hit: Vec<_> = sim.cities().iter().filter(|c| c.infected > 0).collect();
    assert!(hit.len() > 1, "the outbreak stayed in one city");
    assert!(
        hit.iter().all(|c| c.pathogen == Pathogen::Bacterium),
        "every infected city has the bacterium"
    );
    let mut sim = outbreak(11, Pathogen::Fungus, 2);
    sim.apply(PlanetIntervention::GlobalAid { target_city: 0 });
    assert!(sim.cities().iter().all(|c| c.pathogen == Pathogen::Virus));
}

#[test]
fn every_pathogen_runs_deterministically_and_conserves_population() {
    for p in ALL {
        let a = outbreak(3, p, 150);
        let b = outbreak(3, p, 150);
        a.assert_conservation().unwrap();
        assert_eq!(a.snapshot().state_hash, b.snapshot().state_hash, "{p:?}");
    }
    let hashes: Vec<u64> = ALL
        .iter()
        .map(|&p| outbreak(3, p, 40).snapshot().state_hash)
        .collect();
    for i in 0..hashes.len() {
        for j in i + 1..hashes.len() {
            assert_ne!(hashes[i], hashes[j]);
        }
    }
}
