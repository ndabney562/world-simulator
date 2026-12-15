//! Campaign balance harness (ADR 0045): scripted players play both sides over many seeds and
//! the win rates and game lengths guard the tuning.
//!
//! `cargo test -p ws-sim --test campaign_balance -- --ignored --nocapture` prints the table.

use ws_sim::SimTime;
use ws_sim::campaign::{Campaign, Outcome, Power, START_POINTS, Side};
use ws_sim::planet::PlanetSimulation;

const SEEDS: u64 = 40;

type Strategy = fn(&Campaign, &PlanetSimulation) -> Option<(Power, u32)>;

struct Result {
    won: bool,
    days: u64,
}

fn play(seed: u64, side: Side, strategy: Strategy) -> Result {
    let seed = seed.wrapping_mul(0x9E37_79B9).wrapping_add(17);
    let mut sim = PlanetSimulation::new(seed, SimTime::EPOCH);
    let mut c = Campaign::new(seed, side, &sim);
    while c.outcome() == Outcome::Playing {
        // A player thinks about once every three days, not every tick.
        if c.days_played(&sim).is_multiple_of(3) {
            while let Some((power, city)) = strategy(&c, &sim) {
                if c.cast(&mut sim, power, city).is_err() {
                    break;
                }
            }
        }
        c.step_days(&mut sim, 1);
    }
    Result {
        won: c.outcome() == Outcome::Won,
        days: c.days_played(&sim),
    }
}

fn idle(_: &Campaign, _: &PlanetSimulation) -> Option<(Power, u32)> {
    None
}

/// Order, greedy: aid the first infected place on the list the moment Aid is affordable.
fn order_greedy(c: &Campaign, sim: &PlanetSimulation) -> Option<(Power, u32)> {
    if c.points() < Power::Aid.cost() {
        return None;
    }
    sim.places()
        .iter()
        .find(|x| x.infected > 0)
        .map(|x| (Power::Aid, x.id))
}

/// Order, sensible: aid the worst-hit place, but not a trickle, and keep a point in reserve
/// for a bigger fire.
fn order_sensible(c: &Campaign, sim: &PlanetSimulation) -> Option<(Power, u32)> {
    if c.points() < Power::Aid.cost() {
        return None;
    }
    sim.places()
        .iter()
        .filter(|x| x.infected > 0)
        .max_by_key(|x| x.infected + x.population * u64::from(x.disaster_days_remaining > 0) / 50)
        .map(|x| (Power::Aid, x.id))
}

/// Disorder, lazy: one outbreak in the biggest place on day 0, then nothing.
fn disorder_one_shot(c: &Campaign, sim: &PlanetSimulation) -> Option<(Power, u32)> {
    if c.days_played(sim) > 0 || c.points() < START_POINTS {
        return None;
    }
    sim.places()
        .iter()
        .max_by_key(|x| x.population)
        .map(|x| (Power::Outbreak, x.id))
}

/// Disorder, greedy: an outbreak in the biggest healthy place, again and again, never a disaster.
fn disorder_greedy(c: &Campaign, sim: &PlanetSimulation) -> Option<(Power, u32)> {
    if c.points() < Power::Outbreak.cost() {
        return None;
    }
    sim.places()
        .iter()
        .filter(|x| x.infected == 0 && x.immune_days_remaining == 0)
        .max_by_key(|x| x.population)
        .map(|x| (Power::Outbreak, x.id))
}

/// Disorder, sensible: a disaster on a burning place speeds it up; otherwise a new outbreak in
/// the biggest place that can catch it.
fn disorder_sensible(c: &Campaign, sim: &PlanetSimulation) -> Option<(Power, u32)> {
    if c.points() >= Power::Disaster.cost()
        && let Some(x) = sim
            .places()
            .iter()
            .filter(|x| x.infected * 50 > x.population && x.disaster_days_remaining == 0)
            .max_by_key(|x| x.infected)
    {
        return Some((Power::Disaster, x.id));
    }
    disorder_greedy(c, sim)
}

struct Row {
    side: &'static str,
    name: &'static str,
    win_pct: u64,
    avg_days: u64,
    min_days: u64,
    max_days: u64,
}

fn measure(side: Side, name: &'static str, strategy: Strategy) -> Row {
    let results: Vec<Result> = (0..SEEDS).map(|s| play(s, side, strategy)).collect();
    let wins = results.iter().filter(|r| r.won).count() as u64;
    let days: Vec<u64> = results.iter().map(|r| r.days).collect();
    Row {
        side: if side == Side::Order {
            "Order"
        } else {
            "Disorder"
        },
        name,
        win_pct: wins * 100 / SEEDS,
        avg_days: days.iter().sum::<u64>() / SEEDS,
        min_days: *days.iter().min().unwrap(),
        max_days: *days.iter().max().unwrap(),
    }
}

fn table() -> Vec<Row> {
    vec![
        measure(Side::Order, "idle", idle),
        measure(Side::Order, "greedy", order_greedy),
        measure(Side::Order, "sensible", order_sensible),
        measure(Side::Disorder, "idle", idle),
        measure(Side::Disorder, "one-shot", disorder_one_shot),
        measure(Side::Disorder, "greedy", disorder_greedy),
        measure(Side::Disorder, "sensible", disorder_sensible),
    ]
}

#[test]
#[ignore = "prints the balance table"]
fn print_balance_table() {
    println!("| side | player | win % | avg days | min | max |");
    for r in table() {
        println!(
            "| {} | {} | {} | {} | {} | {} |",
            r.side, r.name, r.win_pct, r.avg_days, r.min_days, r.max_days
        );
    }
}

fn row<'a>(rows: &'a [Row], side: &str, name: &str) -> &'a Row {
    rows.iter()
        .find(|r| r.side == side && r.name == name)
        .unwrap()
}

#[test]
fn balance_holds() {
    let rows = table();
    for side in ["Order", "Disorder"] {
        let sensible = row(&rows, side, "sensible");
        let idle = row(&rows, side, "idle");
        assert!(
            sensible.win_pct >= 60,
            "{side}: sensible wins {}%, want >= 60",
            sensible.win_pct
        );
        // Fun: no side is trivially won.
        assert!(
            sensible.win_pct <= 98,
            "{side}: sensible wins {}%, want <= 98",
            sensible.win_pct
        );
        assert!(
            idle.win_pct <= 20,
            "{side}: idle wins {}%, want <= 20",
            idle.win_pct
        );
        assert!(sensible.win_pct > idle.win_pct + 40);
        // A game lasts a few minutes at 4 days a second: about 40 s to 3 min.
        assert!(
            (150..=730).contains(&sensible.avg_days),
            "{side}: sensible games average {} days",
            sensible.avg_days
        );
    }
    // A careless player does worse than a careful one.
    assert!(row(&rows, "Order", "greedy").win_pct <= row(&rows, "Order", "sensible").win_pct);
}
