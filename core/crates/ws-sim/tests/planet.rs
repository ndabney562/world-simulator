//! Integration tests for the whole-Earth `PlanetSimulation` (ADR 0041, ADR 0050).

use ws_sim::SimTime;
use ws_sim::pathogen::{ALL, Pathogen};
use ws_sim::places::{CONTINENTS, great_circle_km};
use ws_sim::planet::{
    AID_RADIUS_KM, DisasterKind, PlanetIntervention, PlanetSimulation, WorldStatus,
};

/// Taps far from the 12 street cities land on a real place near the tap, never a far city.
#[test]
fn a_cast_lands_on_the_real_place_nearest_the_tap() {
    let sim = PlanetSimulation::new(1, SimTime::EPOCH);
    let place = |lat, lon| {
        let (id, km) = sim.nearest_place(lat, lon);
        (sim.place(id).unwrap().clone(), km)
    };
    assert_eq!(place(-1.29, 36.82).0.name, "Nairobi");
    assert_eq!(place(-12.05, -77.04).0.name, "Lima");
    let (steppe, km) = place(48.0, 67.0); // rural Kazakhstan
    assert!(km < 150.0, "{km} km");
    assert_eq!(sim.table().countries[usize::from(steppe.country)].a3, "KAZ");
    let (island, km) = place(5.0, -160.0); // mid-Pacific: the nearest island, Hawaii
    assert!(km < 2_500.0, "{km} km");
    assert!(
        (18.0..23.0).contains(&island.lat_deg) && (-161.0..-154.0).contains(&island.lon_deg),
        "{}",
        island.name
    );
    let (fiji, _) = place(-17.0, 179.0);
    assert_eq!(CONTINENTS[usize::from(fiji.continent)], "Oceania");
}

#[test]
fn outbreaks_spread_to_land_neighbours_and_fly_between_hubs() {
    let mut sim = PlanetSimulation::new(9, SimTime::EPOCH);
    let nairobi = sim.nearest_place(-1.29, 36.82).0;
    sim.apply(PlanetIntervention::Pandemic {
        origin: nairobi,
        duration_days: 120,
    });
    let mut land = false;
    for _ in 0..90 {
        sim.step_days(1);
        land |= sim.events().iter().any(|e| e.kind == "pandemic_spread");
    }
    assert!(land, "spreads overland from Nairobi");
    // Every overland spread went to a land neighbour of a place that was infected.
    let table = sim.table();
    for e in sim.events().iter().filter(|e| e.kind == "pandemic_spread") {
        let to = e.subject as usize - 1;
        assert!(!table.land(to).is_empty());
    }
    let flights = sim.flights();
    assert!(!flights.is_empty(), "a big outbreak takes a flight");
    for f in flights {
        let (a, b) = (f.from as usize - 1, f.to as usize - 1);
        assert!(
            table.air(a).contains(&(b as u32)),
            "flights follow air links"
        );
    }
    let s = sim.snapshot();
    assert!(s.places_reached > 20 && s.countries_reached > 3);
}

#[test]
fn aid_treats_the_target_and_the_places_around_it_only() {
    let mut sim = PlanetSimulation::new(4, SimTime::EPOCH);
    let lima = sim.nearest_place(-12.05, -77.04).0;
    let nairobi = sim.nearest_place(-1.29, 36.82).0;
    for origin in [lima, nairobi] {
        sim.apply(PlanetIntervention::Pandemic {
            origin,
            duration_days: 120,
        });
    }
    sim.step_days(40);
    let root = sim.apply(PlanetIntervention::GlobalAid { target: lima });
    let l = sim.place(lima).unwrap().clone();
    for p in sim.places() {
        let km = great_circle_km(l.lat_deg, l.lon_deg, p.lat_deg, p.lon_deg);
        if km <= AID_RADIUS_KM {
            assert_eq!(p.infected, 0, "{} is inside aid's reach", p.name);
        }
    }
    assert!(
        sim.place(nairobi).unwrap().infected > 0,
        "Nairobi is far away"
    );
    assert!(
        sim.consequences(root)
            .iter()
            .any(|e| e.detail.contains("around Lima"))
    );
}

/// The browser build reports the same fresh-planet hashes (tests/web/planet-wasm.test.cjs).
#[test]
fn fresh_planet_hashes_match_the_browser() {
    let hash = |seed| PlanetSimulation::new(seed, SimTime::EPOCH).state_hash();
    assert_eq!(hash(1), 4_944_433_665_854_951_489);
    assert_eq!(hash(9), 1_503_254_016_848_478_403);
}

/// The day tick must stay cheap enough for an iPhone frame budget (measured, printed).
#[test]
#[allow(clippy::disallowed_methods)] // times the test on the host; never simulation logic
fn a_day_tick_over_the_whole_board_is_fast() {
    let mut sim = PlanetSimulation::new(3, SimTime::EPOCH);
    for origin in [1, 2, 3, 50, 400] {
        sim.apply(PlanetIntervention::Pandemic {
            origin,
            duration_days: 120,
        });
    }
    sim.step_days(80); // a world-wide outbreak: the busiest the board gets
    let t = std::time::Instant::now();
    sim.step_days(30);
    let per_day = t.elapsed() / 30;
    println!(
        "day tick: {per_day:?} with {} places, {} infected",
        sim.places().len(),
        sim.snapshot().active_pandemics
    );
    assert!(
        per_day < std::time::Duration::from_millis(20),
        "{per_day:?}"
    );
}

#[test]
fn ten_year_warp_is_deterministic_and_conserves_population() {
    let mut a = PlanetSimulation::new(71449, SimTime::EPOCH);
    let mut b = PlanetSimulation::new(71449, SimTime::EPOCH);

    a.apply(PlanetIntervention::EconomicShock { origin: 1 });
    b.apply(PlanetIntervention::EconomicShock { origin: 1 });

    a.step_days(3650);
    b.step_days(3650);

    a.assert_conservation().unwrap();
    b.assert_conservation().unwrap();
    assert_eq!(a.snapshot().day, 3650);
    assert_eq!(a.snapshot().state_hash, b.snapshot().state_hash);
}

#[test]
fn pandemic_spread_aid_heatwave_and_goals_work_causally() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    assert_eq!(sim.places().len(), sim.table().places.len());
    assert!(sim.places().len() >= 2_000);

    let (origin_order, near) = (sim.places()[0].order_score, sim.table().land(0)[0] as usize);
    let near_order = sim.places()[near].order_score;
    let shock_root = sim.apply(PlanetIntervention::EconomicShock { origin: 1 });
    assert!(
        sim.consequences(shock_root)
            .iter()
            .any(|e| e.kind == "shock_contagion")
    );
    assert_eq!(sim.places()[0].order_score, origin_order - 22);
    assert_eq!(
        sim.places()[near].order_score,
        near_order - 10,
        "a land neighbour feels it"
    );

    let pan_root = sim.apply(PlanetIntervention::Pandemic {
        origin: 2,
        duration_days: 60,
    });
    sim.apply(PlanetIntervention::EconomicShock { origin: 8 });
    for _ in 0..3 {
        sim.apply(PlanetIntervention::GlobalHeatwave {
            delta_mdeg_c: 100,
            duration_days: 10,
        });
    }
    sim.step_days(40);
    assert!(
        sim.consequences(pan_root)
            .iter()
            .any(|e| e.kind == "pandemic_spread")
    );
    assert!(sim.goals()[1].completed); // Planetary Crisis

    sim.apply(PlanetIntervention::GlobalAid { target: 0 });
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
fn outbreak_counts_infected_and_dead_and_sweeps_the_world_then_burns_out() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    assert_eq!(sim.snapshot().world_status, WorldStatus::Stable);
    assert_eq!(sim.snapshot().total_infected, 0);

    let root = sim.apply(PlanetIntervention::Pandemic {
        origin: 2,
        duration_days: 30,
    });
    let start = sim.snapshot();
    assert!(start.total_infected > 0, "patient zero is a real count");
    assert_eq!(start.world_status, WorldStatus::Alert);
    assert_eq!(
        (
            start.places_reached,
            start.countries_reached,
            start.continents_reached
        ),
        (1, 1, 1)
    );

    let mut peak_infected = start.total_infected;
    let mut peak_places = 1;
    let mut day = 0;
    while day < 1_000 && (day < 30 || sim.snapshot().total_infected > 0) {
        sim.step_days(1);
        day += 1;
        let s = sim.snapshot();
        peak_infected = peak_infected.max(s.total_infected);
        peak_places = peak_places.max(s.active_pandemics);
        if day % 10 == 0 {
            sim.assert_conservation().unwrap();
        }
    }
    let end = sim.snapshot();
    assert!(peak_infected > start.total_infected * 50, "outbreak grows");
    assert!(
        peak_places >= 100,
        "outbreak reaches many places at once, got {peak_places}"
    );
    assert!(
        end.countries_reached >= 100 && end.continents_reached >= 5,
        "an unchecked outbreak crosses the world: {end:?}"
    );
    assert!(end.total_dead > 0);
    assert_eq!(end.total_infected, 0, "outbreak burns out, day {day}");
    assert!(day < 1_000);
    let kinds: Vec<_> = sim.consequences(root).iter().map(|e| e.kind).collect();
    assert!(kinds.contains(&"pandemic_spread"));
    assert!(kinds.contains(&"pandemic_ended"));
    // A recovered city is immune, so a burned-out outbreak cannot ping-pong forever.
    assert!(sim.places().iter().any(|c| c.immune_days_remaining > 0));
}

#[test]
fn outbreak_spread_is_deterministic_and_seed_dependent() {
    let run = |seed| {
        let mut sim = PlanetSimulation::new(seed, SimTime::EPOCH);
        sim.apply(PlanetIntervention::Pandemic {
            origin: 1,
            duration_days: 30,
        });
        sim.step_days(45);
        (
            sim.snapshot().state_hash,
            sim.places().iter().map(|c| c.infected).collect::<Vec<_>>(),
        )
    };
    assert_eq!(run(7), run(7));
    assert_ne!(run(7).0, run(8).0);
}

#[test]
fn aid_cures_the_infected_but_not_the_dead() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    sim.apply(PlanetIntervention::Pandemic {
        origin: 3,
        duration_days: 60,
    });
    sim.step_days(20);
    let before = sim.snapshot();
    assert!(before.total_infected > 0 && before.total_dead > 0);
    sim.apply(PlanetIntervention::GlobalAid { target: 0 });
    let after = sim.snapshot();
    assert_eq!(after.total_infected, 0);
    assert_eq!(after.total_dead, before.total_dead);
    sim.assert_conservation().unwrap();
}

#[test]
fn long_unchecked_outbreak_collapses_civilization_and_it_latches() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    let root = sim.apply(PlanetIntervention::Pandemic {
        origin: 2,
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
    sim.apply(PlanetIntervention::GlobalAid { target: 0 });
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
    let before: Vec<u64> = sim.places().iter().map(|c| c.population).collect();
    let climate = sim.places()[3].climate;
    let root = sim.apply(PlanetIntervention::Disaster {
        place: 4,
        kind: None,
    });
    let c = &sim.places()[3];
    assert_eq!(c.disaster, Some(DisasterKind::for_climate(climate)));
    assert!(c.dead > 0 && c.disaster_days_remaining > 0);
    assert!(c.population < before[3] - c.dead + 1, "refugees leave too");
    let moved_in: u64 = sim
        .places()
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
            place: 1,
            kind: Some(kind),
        });
        sim.places()[0].dead
    };
    assert!(toll(DisasterKind::Earthquake) > toll(DisasterKind::Wildfire));

    let mut sim = PlanetSimulation::new(5, SimTime::EPOCH);
    sim.apply(PlanetIntervention::Pandemic {
        origin: 1,
        duration_days: 30,
    });
    sim.apply(PlanetIntervention::Disaster {
        place: 1,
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
    sim.apply(PlanetIntervention::EconomicShock { origin: 2 });
    sim.apply(PlanetIntervention::Pandemic {
        origin: 2,
        duration_days: 400,
    });
    for _ in 0..400 {
        sim.step_days(1);
        sim.assert_conservation().unwrap();
        for c in sim.places() {
            assert!(
                c.infected <= c.population,
                "city {} infected > population",
                c.id
            );
        }
    }
}

#[test]
fn a_recovered_place_resists_reinfection_for_the_full_immunity_window() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    sim.apply(PlanetIntervention::Pandemic {
        origin: 1,
        duration_days: 1,
    });
    sim.step_days(1);
    assert!(sim.events().iter().any(|e| e.kind == "pandemic_ended"));
    // Burned out today: 150 protected days still ahead, none spent yet.
    assert_eq!(sim.places()[0].immune_days_remaining, 150);
    sim.step_days(149);
    assert_eq!(
        sim.places()[0].immune_days_remaining,
        1,
        "still protected on day 150"
    );
    sim.step_days(1);
    assert_eq!(sim.places()[0].immune_days_remaining, 0);
}

#[test]
fn an_out_of_range_disaster_place_names_the_place_it_actually_hits() {
    let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
    let root = sim.apply(PlanetIntervention::Disaster {
        place: 99_999,
        kind: Some(DisasterKind::Earthquake),
    });
    let root_event = sim.events().iter().find(|e| e.seq == root).unwrap();
    assert_eq!(root_event.subject, u64::from(sim.places()[0].id));
    assert!(sim.places()[0].dead > 0);
}

fn outbreak(seed: u64, pathogen: Pathogen, days: u32) -> PlanetSimulation {
    let mut sim = PlanetSimulation::new(seed, SimTime::EPOCH);
    sim.apply(PlanetIntervention::PandemicOf {
        origin: 1,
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
        origin: 1,
        duration_days: 120,
    });
    a.step_days(90);
    let b = outbreak(42, Pathogen::Virus, 90);
    assert_eq!(a.snapshot().state_hash, b.snapshot().state_hash);
    assert!(a.places().iter().all(|c| c.pathogen == Pathogen::Virus));
}

#[test]
fn pathogens_spread_and_kill_differently() {
    // After 20 days in the origin city the pathogens line up by growth rate.
    let infected = |p| outbreak(7, p, 20).places()[0].infected;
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
        let c = &sim.places()[0];
        c.dead as f64 / (c.dead + c.infected).max(1) as f64
    };
    assert!(rate(Pathogen::Prion) > rate(Pathogen::Bacterium));
    assert!(rate(Pathogen::Bacterium) > rate(Pathogen::Virus));
}

#[test]
fn a_pathogen_travels_with_the_outbreak_and_resets_when_it_ends() {
    let sim = outbreak(11, Pathogen::Bacterium, 60);
    let hit: Vec<_> = sim.places().iter().filter(|c| c.infected > 0).collect();
    assert!(hit.len() > 1, "the outbreak stayed in one city");
    assert!(
        hit.iter().all(|c| c.pathogen == Pathogen::Bacterium),
        "every infected city has the bacterium"
    );
    let mut sim = outbreak(11, Pathogen::Fungus, 2);
    sim.apply(PlanetIntervention::GlobalAid { target: 0 });
    assert!(sim.places().iter().all(|c| c.pathogen == Pathogen::Virus));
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

#[test]
fn zero_day_step_is_a_noop_for_time_and_hash() {
    let mut sim = PlanetSimulation::new(17, SimTime::EPOCH);
    let before = sim.snapshot();
    sim.step_days(0);
    let after = sim.snapshot();
    assert_eq!(after.day, before.day);
    assert_eq!(after.state_hash, before.state_hash);
    sim.assert_conservation().unwrap();
}

#[test]
fn extreme_heatwave_climate_accord_and_economic_shock_clamp_cleanly() {
    let mut sim = PlanetSimulation::new(99, SimTime::EPOCH);

    // Extreme heatwave values and zero duration clamp cleanly without overflow.
    for _ in 0..5 {
        sim.apply(PlanetIntervention::GlobalHeatwave {
            delta_mdeg_c: i32::MAX,
            duration_days: 0,
        });
    }
    assert!((-2_000..=6_000).contains(&sim.snapshot().temp_anomaly_mdeg_c));
    assert_eq!(sim.snapshot().temp_anomaly_mdeg_c, 6_000);
    // duration_days: 0 clamps to 1 day and ends cleanly after one tick.
    sim.step_days(1);
    assert!(sim.events().iter().any(|e| e.kind == "heatwave_ended"));

    // Negative extreme heatwave and repeated ClimateAccord saturate at bounds.
    sim.apply(PlanetIntervention::GlobalHeatwave {
        delta_mdeg_c: i32::MIN,
        duration_days: 1,
    });
    for _ in 0..40 {
        sim.apply(PlanetIntervention::ClimateAccord);
    }
    let cooled = sim.snapshot();
    assert_eq!(cooled.temp_anomaly_mdeg_c, -2_000);
    assert!(sim.places().iter().all(|p| p.climate_stress == 0));
    assert!(
        sim.places()
            .iter()
            .all(|p| (-100..=100).contains(&p.order_score))
    );

    // Repeated EconomicShock floors GDP at 500 and order_score at -100.
    for _ in 0..40 {
        sim.apply(PlanetIntervention::EconomicShock { origin: 1 });
    }
    let origin = sim.place(1).unwrap();
    assert!(origin.gdp_per_capita_usd >= 500);
    assert_eq!(origin.order_score, -100);
    sim.step_days(10);
    sim.assert_conservation().unwrap();
}

#[test]
fn non_finite_and_extreme_planet_environment_inputs_stay_finite_and_deterministic() {
    let run = |seed| {
        let mut sim = PlanetSimulation::new(seed, SimTime::EPOCH);
        for (g, rho) in [
            (f64::NAN, f64::INFINITY),
            (f64::NEG_INFINITY, f64::NAN),
            (-10.0, 0.0),
            (999.0, 999.0),
        ] {
            sim.set_planet_environment(g, rho);
            let env = sim.planet_environment();
            assert!(env.g_earth.is_finite() && env.rho_air.is_finite());
        }
        sim.apply(PlanetIntervention::Pandemic {
            origin: 1,
            duration_days: 20,
        });
        sim.step_days(15);
        sim.assert_conservation().unwrap();
        sim.snapshot().state_hash
    };

    assert_eq!(run(123), run(123));
    assert_ne!(run(123), run(124));
}

#[test]
fn antipodal_great_circle_and_non_finite_nearest_place_stay_safe() {
    for (lat1, lon1, lat2, lon2) in [
        (0.0, 0.0, 0.0, 180.0),
        (37.7749, -122.4194, -37.7749, 57.5806),
        (90.0, 0.0, -90.0, 0.0),
    ] {
        let km = great_circle_km(lat1, lon1, lat2, lon2);
        assert!(km.is_finite() && km > 20_000.0 && km < 20_050.0, "{km}");
    }

    let sim = PlanetSimulation::new(5, SimTime::EPOCH);
    let (id, _) = sim.nearest_place(f64::NAN, f64::INFINITY);
    assert!(sim.place(id).is_some());
}

#[test]
fn multi_intervention_replay_is_bit_identical_and_conserves_population() {
    let run = |seed| {
        let mut sim = PlanetSimulation::new(seed, SimTime::EPOCH);
        let mut checkpoints = Vec::new();

        sim.set_planet_environment(1.4, 0.9);
        sim.apply(PlanetIntervention::GlobalHeatwave {
            delta_mdeg_c: 650,
            duration_days: 12,
        });
        sim.step_days(5);
        sim.assert_conservation().unwrap();
        checkpoints.push(sim.snapshot().state_hash);

        sim.apply(PlanetIntervention::EconomicShock { origin: 1 });
        sim.apply(PlanetIntervention::Disaster {
            place: 2,
            kind: Some(DisasterKind::Flood),
        });
        sim.apply(PlanetIntervention::PandemicOf {
            origin: 3,
            duration_days: 45,
            pathogen: Pathogen::Bacterium,
        });
        sim.step_days(25);
        sim.assert_conservation().unwrap();
        checkpoints.push(sim.snapshot().state_hash);

        sim.apply(PlanetIntervention::ClimateAccord);
        sim.apply(PlanetIntervention::GlobalAid { target: 3 });
        sim.step_days(30);
        sim.assert_conservation().unwrap();
        checkpoints.push(sim.snapshot().state_hash);

        (checkpoints, sim.snapshot())
    };

    let (a_hashes, a_snap) = run(2027);
    let (b_hashes, b_snap) = run(2027);
    assert_eq!(a_hashes, b_hashes);
    assert_eq!(a_snap.day, b_snap.day);
    assert_eq!(a_snap.temp_anomaly_mdeg_c, b_snap.temp_anomaly_mdeg_c);
    assert_eq!(a_snap.total_dead, b_snap.total_dead);

    let (c_hashes, _) = run(2028);
    assert_ne!(a_hashes.last(), c_hashes.last());
}
