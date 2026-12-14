use super::*;

/// The real Bay Ridge street graph the web front end loads (OpenStreetMap, ODbL).
fn bay_ridge() -> StreetGraph {
    let doc = include_str!("../../../../../web/prototype/streets/1.json");
    let array = |key: &str| -> Vec<i32> {
        let start = doc.find(&format!("\"{key}\":[")).expect(key) + key.len() + 4;
        let end = start + doc[start..].find(']').expect("array end");
        doc[start..end]
            .split(',')
            .map(|v| v.parse().expect("int"))
            .collect()
    };
    StreetGraph::from_flat(&array("nodes"), &array("edges")).expect("valid graph")
}

/// A 5 x 5 grid of 100 m blocks centred on the origin, plus one unreachable node.
fn grid() -> StreetGraph {
    let mut nodes = Vec::new();
    for y in 0..5 {
        for x in 0..5 {
            nodes.extend([(x - 2) * 1000, (y - 2) * 1000]);
        }
    }
    nodes.extend([9000, 9000]);
    let mut edges = Vec::new();
    for y in 0..5 {
        for x in 0..5 {
            let i = y * 5 + x;
            if x < 4 {
                edges.extend([i, i + 1, 0]);
            }
            if y < 4 {
                edges.extend([i, i + 5, 1]);
            }
        }
    }
    StreetGraph::from_flat(&nodes, &edges).unwrap()
}

#[test]
fn malformed_graphs_are_rejected() {
    assert_eq!(
        StreetGraph::from_flat(&[], &[0, 1, 0]),
        Err(StreetError::BadNodes)
    );
    assert_eq!(
        StreetGraph::from_flat(&[0, 0, 10], &[0, 1, 0]),
        Err(StreetError::BadNodes)
    );
    assert_eq!(
        StreetGraph::from_flat(&[0, 0, 10, 0], &[0, 2, 0]),
        Err(StreetError::BadEdges)
    );
    assert_eq!(
        StreetGraph::from_flat(&[0, 0, 10, 0], &[0, 0, 0]),
        Err(StreetError::BadEdges)
    );
    assert_eq!(
        StreetGraph::from_flat(&[0, 0, 0, 0], &[0, 1, 0]),
        Err(StreetError::BadEdges)
    );
    assert_eq!(
        StreetGraph::from_flat(&[0, 0, 10, 0], &[0, 1]),
        Err(StreetError::BadEdges)
    );
    assert!(StreetSimulation::new(1, grid(), 0, 1).is_err());
    assert!(StreetSimulation::new(1, grid(), MAX_RESIDENTS + 1, 1).is_err());
}

#[test]
fn routes_follow_the_streets_and_take_the_shortest_way() {
    let g = grid();
    let p = g.route(0, 24).unwrap();
    assert_eq!(p.first(), Some(&0));
    assert_eq!(p.last(), Some(&24));
    assert_eq!(p.len(), 9, "8 blocks corner to corner");
    for w in p.windows(2) {
        assert!(
            g.edge_between(w[0], w[1]).is_some(),
            "path jumps off the network"
        );
    }
    assert_eq!(g.route(0, 25), None, "the lone node cannot be reached");
    assert_eq!(g.route(7, 7), Some(vec![7]));
}

#[test]
fn shown_count_uses_the_square_root_of_the_city_share() {
    assert_eq!(shown_count(0, 240), 0);
    assert_eq!(
        shown_count(1, 240),
        1,
        "any outbreak shows at least one sick resident"
    );
    assert_eq!(
        shown_count(10_000, 240),
        24,
        "1 % of the city shows as 10 % on the street"
    );
    assert_eq!(shown_count(250_000, 240), 120);
    assert_eq!(shown_count(1_000_000, 240), 240);
    assert_eq!(shown_count(5_000_000, 240), 240);
}

#[test]
fn residents_walk_on_the_real_pavements_and_the_street_is_busy() {
    let mut s = StreetSimulation::new(1, bay_ridge(), 240, 7).unwrap();
    let start: Vec<[f64; 2]> = s.residents().iter().map(|r| [r.east, r.north]).collect();
    for minute in 0..10 {
        s.step(60_000);
        let c = s.counts();
        assert!(c.moving >= 60, "minute {minute}: only {} walking", c.moving);
        for r in s.residents().iter().filter(|r| r.activity.moving()) {
            let d = s.graph().distance_to_network([r.east, r.north]);
            assert!(
                d <= PAVEMENT_M + 1e-6,
                "resident {} is {d:.2} m off the street",
                r.id
            );
            let len = (r.dir[0] * r.dir[0] + r.dir[1] * r.dir[1]).sqrt();
            assert!((len - 1.0).abs() < 1e-9);
        }
    }
    let moved = s
        .residents()
        .iter()
        .zip(&start)
        .filter(|(r, p)| dist([r.east, r.north], **p) > 20.0)
        .count();
    assert!(
        moved > 150,
        "only {moved} of 240 residents went anywhere in 10 minutes"
    );
    assert!(s.residents().iter().any(|r| r.activity == Activity::AtWork));
    assert!(s.residents().iter().any(|r| r.activity.indoors()));
}

#[test]
fn walking_speed_is_realistic() {
    let mut s = StreetSimulation::new(1, grid(), 1, 3).unwrap();
    s.step(60_000);
    // A resident walks at most 1.35 m/s: never more than about 81 m between two samples a minute apart.
    let mut before = [s.residents()[0].east, s.residents()[0].north];
    for _ in 0..20 {
        s.step(10_000);
        let r = &s.residents()[0];
        let now = [r.east, r.north];
        assert!(dist(before, now) <= WALK_MPS * 10.0 + 2.0 * PAVEMENT_M + 1e-6);
        before = now;
    }
}

#[test]
fn the_same_seed_and_commands_give_the_same_hash() {
    let run = |seed| {
        let mut s = StreetSimulation::new(1, bay_ridge(), 200, seed).unwrap();
        s.step(30_000);
        s.set_conditions(StreetConditions {
            infected_ppm: 40_000,
            ..Default::default()
        });
        s.step(45_100);
        s.set_conditions(StreetConditions {
            infected_ppm: 90_000,
            dead_ppm: 2_000,
            disaster_kind: 1,
            disaster_days: 3,
        });
        s.step(20_000);
        s.state_hash()
    };
    assert_eq!(run(11), run(11));
    assert_ne!(run(11), run(12));
    // Splitting the same time into odd pieces changes nothing.
    let mut a = StreetSimulation::new(1, grid(), 50, 5).unwrap();
    let mut b = a.clone();
    a.step(10_000);
    for ms in [70, 130, 4_800, 5_000] {
        b.step(ms);
    }
    assert_eq!(a.state_hash(), b.state_hash());
}

#[test]
fn an_outbreak_makes_residents_sick_and_aid_makes_them_well() {
    let mut s = StreetSimulation::new(1, bay_ridge(), 240, 9).unwrap();
    s.step(20_000);
    s.set_conditions(StreetConditions {
        infected_ppm: 10_000,
        ..Default::default()
    });
    assert_eq!(s.counts().sick, 24);
    let sick: Vec<u32> = s
        .residents()
        .iter()
        .filter(|r| r.health == Health::Sick)
        .map(|r| r.id)
        .collect();
    s.set_conditions(StreetConditions {
        infected_ppm: 40_000,
        ..Default::default()
    });
    assert_eq!(s.counts().sick, 48);
    assert!(
        sick.iter()
            .all(|&id| s.residents()[id as usize].health == Health::Sick),
        "the first sick stay sick"
    );
    s.step(120_000);
    let descr = s.describe(sick[0]).unwrap();
    assert!(descr.contains("|sick|"), "{descr}");
    // Aid cures the city: everyone recovers.
    s.set_conditions(StreetConditions::default());
    assert_eq!(s.counts().sick, 0);
}

#[test]
fn deaths_leave_residents_lying_in_the_street() {
    let mut s = StreetSimulation::new(1, bay_ridge(), 240, 2).unwrap();
    s.step(30_000);
    s.set_conditions(StreetConditions {
        infected_ppm: 100_000,
        dead_ppm: 1_000,
        ..Default::default()
    });
    let c = s.counts();
    assert_eq!(
        c.dead, 8,
        "0.1 % of the city dead shows as about 3 % of the street"
    );
    let dead: Vec<(u32, f64, f64)> = s
        .residents()
        .iter()
        .filter(|r| r.health == Health::Dead)
        .map(|r| (r.id, r.east, r.north))
        .collect();
    s.step(60_000);
    for (id, e, n) in &dead {
        let r = &s.residents()[*id as usize];
        assert_eq!(
            (r.activity, r.east, r.north),
            (Activity::Dead, *e, *n),
            "the dead do not move"
        );
        assert!(!r.activity.indoors());
    }
    // The dead stay dead when the infected share falls.
    s.set_conditions(StreetConditions {
        dead_ppm: 1_000,
        ..Default::default()
    });
    assert_eq!(s.counts().dead, 8);
}

#[test]
fn a_disaster_damages_the_streets_and_everyone_runs_until_it_ends() {
    let mut s = StreetSimulation::new(1, bay_ridge(), 240, 4).unwrap();
    s.step(30_000);
    s.set_conditions(StreetConditions {
        disaster_kind: 1,
        disaster_days: 5,
        ..Default::default()
    });
    assert!(s.disaster_active());
    assert!(!s.damage().is_empty() && s.damage().len() <= 7);
    assert!(s.damage().iter().all(|d| d.kind == 1 && d.radius >= 8.0));
    let c = s.counts();
    assert!(c.fleeing >= 230, "only {} of 240 fled", c.fleeing);
    // Runners are faster than walkers and end up sheltering at the edge of the area.
    s.step(300_000);
    let sheltering = s
        .residents()
        .iter()
        .filter(|r| r.activity == Activity::Sheltering)
        .count();
    assert!(sheltering > 150, "only {sheltering} reached shelter");
    // Disaster deaths fall nearest the epicentre.
    s.set_conditions(StreetConditions {
        dead_ppm: 400,
        disaster_kind: 1,
        disaster_days: 4,
        ..Default::default()
    });
    assert_eq!(s.counts().dead, 5);
    // It ends: nobody flees any more, people head home, the damage stays.
    s.set_conditions(StreetConditions {
        dead_ppm: 400,
        ..Default::default()
    });
    assert!(!s.disaster_active());
    assert_eq!(s.counts().fleeing, 0);
    assert!(s.residents().iter().any(|r| r.activity == Activity::ToHome));
    assert!(!s.damage().is_empty());
}

#[test]
fn residents_have_names_ages_and_jobs_from_their_city() {
    let s = StreetSimulation::new(2, grid(), 40, 1).unwrap();
    let card = s.describe(0).unwrap();
    let fields: Vec<&str> = card.split('|').collect();
    assert_eq!(fields.len(), 8, "{card}");
    let age: u8 = fields[1].parse().unwrap();
    assert!((6..=88).contains(&age));
    assert!(s.describe(40).is_none());
    // Tokyo puts the family name first.
    let r = &s.residents()[0];
    assert_eq!(fields[0], names::full_name(2, r.given, r.family));
    assert!(
        fields[0].starts_with(
            names::full_name(2, r.given, r.family)
                .split(' ')
                .next()
                .unwrap()
        )
    );
    // Sex follows the given name, and a street has both.
    assert_eq!(fields[7] == "female", names::is_female(r.given), "{card}");
    let sexes: Vec<bool> = s
        .residents()
        .iter()
        .map(|r| names::is_female(r.given))
        .collect();
    assert!(sexes.contains(&true) && sexes.contains(&false));
    let ages: Vec<u8> = s.residents().iter().map(|r| r.age).collect();
    assert!(ages.iter().any(|&a| a < 18) && ages.iter().any(|&a| a > 30));
    for r in s.residents() {
        match r.age {
            0..=17 => assert_eq!(names::JOBS[r.job as usize], "school pupil"),
            66.. => assert_eq!(names::JOBS[r.job as usize], "retired"),
            _ => {}
        }
    }
}

#[test]
fn rerouting_for_a_disaster_keeps_walkers_on_their_edge() {
    // Codex review of #224: a disaster used to snap walkers to their next corner.
    let max_step = RUN_MPS * 0.2 + 2.0 * PAVEMENT_M + 1e-6;
    for disaster_kind in [1, 2] {
        let mut s = StreetSimulation::new(1, bay_ridge(), 240, 3).unwrap();
        s.step(15_000);
        let before: Vec<[f64; 2]> = s.residents().iter().map(|r| [r.east, r.north]).collect();
        s.set_conditions(StreetConditions {
            disaster_kind,
            disaster_days: 3,
            ..Default::default()
        });
        s.step(200);
        for (r, b) in s.residents().iter().zip(&before) {
            let moved = dist(*b, [r.east, r.north]);
            assert!(moved <= max_step, "resident {} jumped {moved:.1} m", r.id);
        }
        // And again when it ends.
        s.step(20_000);
        let before: Vec<[f64; 2]> = s.residents().iter().map(|r| [r.east, r.north]).collect();
        s.set_conditions(StreetConditions::default());
        s.step(200);
        for (r, b) in s.residents().iter().zip(&before) {
            let moved = dist(*b, [r.east, r.north]);
            assert!(
                moved <= max_step,
                "resident {} jumped {moved:.1} m at the end",
                r.id
            );
        }
    }
}
