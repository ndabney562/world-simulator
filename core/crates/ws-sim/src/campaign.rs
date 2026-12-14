//! Campaign rules on top of the planet simulation (ADR 0045): pick a side, spend points on
//! powers, and win or lose against a world that pushes back.
//!
//! * **Order:** hold civilization together for [`ORDER_DAYS`] days. The world strikes on its own
//!   (a seeded schedule of outbreaks and disasters); the player answers with Aid.
//! * **Disorder:** bring civilization to collapse. The player casts outbreaks and disasters;
//!   responders treat the worst-hit city and researchers race to a cure.
//!
//! Points refill over time, so a power is a choice, not a spam button. Everything here is
//! deterministic: hazards come from a counter-based hash of the seed, never the wall clock.
//! The campaign owns no planet state; it reads and commands a [`PlanetSimulation`] passed in.

use crate::planet::{PlanetIntervention, PlanetSimulation, WorldStatus};

/// Days the Order side must hold out.
pub const ORDER_DAYS: u64 = 365;
/// Days the Disorder side has before the world recovers for good.
pub const DISORDER_DAYS: u64 = 730;
/// Points at the start of a campaign.
pub const START_POINTS: u32 = 5;
/// The most points a player can bank.
pub const MAX_POINTS: u32 = 9;
/// One point is earned every this many days.
pub const POINT_EVERY_DAYS: u64 = 12;
/// Outbreak length for a cast or a hazard, in days.
pub const OUTBREAK_DAYS: u32 = 120;
/// Order: first hazard strikes on this day.
pub const FIRST_HAZARD_DAY: u64 = 6;
/// Order: days between hazards, `MIN..=MAX`.
pub const HAZARD_GAP_DAYS: (u64, u64) = (25, 45);
/// Order: from this campaign day on, hazards come twice as often.
pub const ESCALATE_DAY: u64 = 180;
/// Disorder: responders treat the worst-hit city every this many days.
pub const RESPONSE_EVERY_DAYS: u64 = 45;
/// Disorder: cure research per day while anyone is infected, in permille: base plus a share per
/// infected city.
pub const CURE_BASE_PERMILLE: u32 = 2;
/// See [`CURE_BASE_PERMILLE`].
pub const CURE_PER_CITY_PERMILLE: u32 = 1;
/// Disorder: the outbreak counts as wiped out after this many days with nobody infected.
pub const ERADICATED_AFTER_DAYS: u64 = 45;

/// Which way the player pushes the world.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Side {
    /// Keep civilization standing.
    Order = 1,
    /// Bring it down.
    Disorder = 2,
}

impl Side {
    /// From the boundary tag (`1` = Order, `2` = Disorder).
    #[must_use]
    pub fn from_tag(tag: u32) -> Option<Self> {
        match tag {
            1 => Some(Self::Order),
            2 => Some(Self::Disorder),
            _ => None,
        }
    }
}

/// A player power.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Power {
    /// Seed an outbreak in a city.
    Outbreak = 1,
    /// Strike a city with the disaster that suits its climate.
    Disaster = 2,
    /// Treat a city: ends its outbreak and lifts its order.
    Aid = 3,
}

impl Power {
    /// From the boundary tag (`1` = Outbreak, `2` = Disaster, `3` = Aid).
    #[must_use]
    pub fn from_tag(tag: u32) -> Option<Self> {
        match tag {
            1 => Some(Self::Outbreak),
            2 => Some(Self::Disaster),
            3 => Some(Self::Aid),
            _ => None,
        }
    }

    /// Point cost.
    #[must_use]
    pub fn cost(self) -> u32 {
        match self {
            Self::Outbreak => 3,
            Self::Disaster | Self::Aid => 2,
        }
    }

    /// Whether `side` may use this power.
    #[must_use]
    pub fn allowed_for(self, side: Side) -> bool {
        match side {
            Side::Order => self == Self::Aid,
            Side::Disorder => self != Self::Aid,
        }
    }
}

/// How the campaign stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Outcome {
    /// Still being played.
    Playing = 0,
    /// The player's side won.
    Won = 1,
    /// The player's side lost.
    Lost = 2,
}

/// Why a cast was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum CastError {
    /// The campaign is over.
    Finished = 1,
    /// This side cannot use that power.
    WrongSide = 2,
    /// Not enough points.
    NoPoints = 3,
}

/// One campaign: the side, the points and the world's response.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Campaign {
    seed: u64,
    side: Side,
    points: u32,
    point_progress_days: u64,
    cure_permille: u32,
    next_hazard_day: u64,
    hazards: u64,
    next_response_day: u64,
    outcome: Outcome,
    start_day: u64,
    /// Campaign day the outcome was decided (`None` while playing); the clock freezes there.
    end_day: Option<u64>,
    /// Disorder: days in a row with nobody infected since the first cast (`None` before it).
    clean_days: Option<u64>,
}

impl Campaign {
    /// A campaign for `side`, starting on the planet's current day.
    #[must_use]
    pub fn new(seed: u64, side: Side, sim: &PlanetSimulation) -> Self {
        let day = sim.snapshot().day;
        Self {
            seed,
            side,
            points: START_POINTS,
            point_progress_days: 0,
            cure_permille: 0,
            next_hazard_day: day + FIRST_HAZARD_DAY,
            hazards: 0,
            next_response_day: day + RESPONSE_EVERY_DAYS,
            outcome: Outcome::Playing,
            start_day: day,
            end_day: None,
            clean_days: None,
        }
    }

    /// The player's side.
    #[must_use]
    pub fn side(&self) -> Side {
        self.side
    }

    /// Points available to spend.
    #[must_use]
    pub fn points(&self) -> u32 {
        self.points
    }

    /// Days until the next point (0 when the bank is full).
    #[must_use]
    pub fn days_to_next_point(&self) -> u64 {
        if self.points >= MAX_POINTS {
            0
        } else {
            POINT_EVERY_DAYS - self.point_progress_days
        }
    }

    /// Disorder: whether the outbreak has been wiped out (nobody infected for
    /// [`ERADICATED_AFTER_DAYS`] days after the first cast).
    #[must_use]
    pub fn eradicated(&self) -> bool {
        self.clean_days.is_some_and(|d| d >= ERADICATED_AFTER_DAYS)
    }

    /// Disorder: days left before an outbreak-free world counts as wiped out (`None` while
    /// someone is infected or before the first cast).
    #[must_use]
    pub fn days_to_eradication(&self) -> Option<u64> {
        self.clean_days
            .filter(|d| *d > 0)
            .map(|d| ERADICATED_AFTER_DAYS.saturating_sub(d))
    }

    /// Cure research, `0..=1000` (Disorder only; stays 0 for Order).
    #[must_use]
    pub fn cure_permille(&self) -> u32 {
        self.cure_permille
    }

    /// Campaign days played, frozen at the day the outcome was decided.
    #[must_use]
    pub fn days_played(&self, sim: &PlanetSimulation) -> u64 {
        self.end_day
            .unwrap_or_else(|| sim.snapshot().day - self.start_day)
    }

    /// Days the side must reach (Order wins there, Disorder loses there).
    #[must_use]
    pub fn day_limit(&self) -> u64 {
        match self.side {
            Side::Order => ORDER_DAYS,
            Side::Disorder => DISORDER_DAYS,
        }
    }

    /// Order: the day the next hazard strikes (0 for Disorder).
    #[must_use]
    pub fn next_hazard_day(&self) -> u64 {
        match self.side {
            Side::Order => self.next_hazard_day - self.start_day,
            Side::Disorder => 0,
        }
    }

    /// How the campaign stands.
    #[must_use]
    pub fn outcome(&self) -> Outcome {
        self.outcome
    }

    /// Spends points on `power` against `city`. Returns the root event sequence number.
    ///
    /// # Errors
    /// [`CastError`] when the campaign is over, the side cannot use the power, or points are short.
    pub fn cast(
        &mut self,
        sim: &mut PlanetSimulation,
        power: Power,
        city: u32,
    ) -> Result<u64, CastError> {
        if self.outcome != Outcome::Playing {
            return Err(CastError::Finished);
        }
        if !power.allowed_for(self.side) {
            return Err(CastError::WrongSide);
        }
        if self.points < power.cost() {
            return Err(CastError::NoPoints);
        }
        self.points -= power.cost();
        let seq = sim.apply(intervention(power, city));
        if self.side == Side::Disorder && power == Power::Outbreak {
            self.clean_days = Some(0);
        }
        self.judge(sim);
        Ok(seq)
    }

    /// Advances the planet `days` days, running the world's response each day.
    pub fn step_days(&mut self, sim: &mut PlanetSimulation, days: u32) {
        for _ in 0..days {
            if self.outcome != Outcome::Playing {
                sim.step_days(1);
                continue;
            }
            sim.step_days(1);
            let day = sim.snapshot().day;
            self.earn_points();
            match self.side {
                Side::Order => self.strike_if_due(sim, day),
                Side::Disorder => self.respond(sim, day),
            }
            self.judge(sim);
        }
    }

    fn earn_points(&mut self) {
        if self.points >= MAX_POINTS {
            self.point_progress_days = 0;
            return;
        }
        self.point_progress_days += 1;
        if self.point_progress_days >= POINT_EVERY_DAYS {
            self.point_progress_days = 0;
            self.points += 1;
        }
    }

    /// Order: the world strikes on a seeded schedule, 7 in 10 times with an outbreak.
    fn strike_if_due(&mut self, sim: &mut PlanetSimulation, day: u64) {
        if day < self.next_hazard_day {
            return;
        }
        self.hazards += 1;
        let roll = mix(self.seed, self.hazards);
        let cities = sim.cities();
        let target = &cities[(roll % cities.len() as u64) as usize];
        let (city, name) = (target.id, target.name);
        let power = if (roll >> 16) % 10 < 7 {
            Power::Outbreak
        } else {
            Power::Disaster
        };
        let what = match power {
            Power::Disaster => "a disaster",
            _ => "an outbreak",
        };
        let root = sim.record_event(
            "world_strikes",
            u64::from(city),
            None,
            format!("the world strikes {name} with {what}"),
        );
        sim.apply_caused_by(intervention(power, city), Some(root));
        let (lo, hi) = HAZARD_GAP_DAYS;
        let mut gap = lo + (roll >> 32) % (hi - lo + 1);
        if day - self.start_day >= ESCALATE_DAY {
            gap /= 2;
        }
        self.next_hazard_day = day + gap;
    }

    /// Disorder: responders treat the worst-hit city on a fixed beat, and the cure advances while
    /// anyone is infected. A finished cure treats every city.
    fn respond(&mut self, sim: &mut PlanetSimulation, day: u64) {
        let (infected_cities, worst) = {
            let cities = sim.cities();
            let infected = cities.iter().filter(|c| c.infected > 0).count() as u32;
            let worst = cities
                .iter()
                .filter(|c| c.infected > 0)
                .max_by_key(|c| (c.infected, std::cmp::Reverse(c.id)))
                .map(|c| (c.id, c.name));
            (infected, worst)
        };
        if day >= self.next_response_day {
            self.next_response_day = day + RESPONSE_EVERY_DAYS;
            if let Some((city, name)) = worst {
                let root = sim.record_event(
                    "responders_deployed",
                    u64::from(city),
                    None,
                    format!("responders treat the sick in {name}"),
                );
                sim.apply_caused_by(
                    PlanetIntervention::GlobalAid { target_city: city },
                    Some(root),
                );
            }
        }
        if let Some(clean) = self.clean_days.as_mut() {
            *clean = if infected_cities == 0 { *clean + 1 } else { 0 };
        }
        if infected_cities > 0 && self.cure_permille < 1_000 {
            self.cure_permille = (self.cure_permille
                + CURE_BASE_PERMILLE
                + CURE_PER_CITY_PERMILLE * infected_cities)
                .min(1_000);
            if self.cure_permille == 1_000 {
                let root = sim.record_event(
                    "cure_deployed",
                    0,
                    None,
                    "a cure reaches every city".to_owned(),
                );
                sim.apply_caused_by(PlanetIntervention::GlobalAid { target_city: 0 }, Some(root));
            }
        }
    }

    fn judge(&mut self, sim: &mut PlanetSimulation) {
        if self.outcome != Outcome::Playing {
            return;
        }
        let collapsed = sim.world_status() == WorldStatus::Collapse;
        let played = self.days_played(sim);
        let outcome = match self.side {
            Side::Order if collapsed => Outcome::Lost,
            Side::Order if played >= ORDER_DAYS => Outcome::Won,
            Side::Disorder if collapsed => Outcome::Won,
            Side::Disorder
                if self.cure_permille >= 1_000 || self.eradicated() || played >= DISORDER_DAYS =>
            {
                Outcome::Lost
            }
            _ => Outcome::Playing,
        };
        if outcome != Outcome::Playing {
            self.outcome = outcome;
            self.end_day = Some(played);
            let (kind, detail) = match (self.side, outcome) {
                (Side::Order, Outcome::Won) => ("campaign_won", "civilization held for a year"),
                (Side::Order, _) => ("campaign_lost", "civilization collapsed"),
                (Side::Disorder, Outcome::Won) => ("campaign_won", "civilization collapsed"),
                (Side::Disorder, _) if self.cure_permille >= 1_000 => {
                    ("campaign_lost", "the cure saved the world")
                }
                (Side::Disorder, _) if self.eradicated() => {
                    ("campaign_lost", "the outbreak was wiped out")
                }
                (Side::Disorder, _) => ("campaign_lost", "the world outlasted you"),
            };
            sim.record_event(kind, self.side as u64, None, detail.to_owned());
        }
    }
}

fn intervention(power: Power, city: u32) -> PlanetIntervention {
    match power {
        Power::Outbreak => PlanetIntervention::Pandemic {
            origin_city: city,
            duration_days: OUTBREAK_DAYS,
        },
        Power::Disaster => PlanetIntervention::Disaster { city, kind: None },
        Power::Aid => PlanetIntervention::GlobalAid { target_city: city },
    }
}

/// Counter-based 64-bit mix (splitmix64 finalizer) of the seed and a stable counter.
fn mix(seed: u64, counter: u64) -> u64 {
    let mut z = seed ^ counter.wrapping_mul(0x9E37_79B9_7F4A_7C15);
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::SimTime;

    const SEEDS: [u64; 6] = [1, 7, 42, 2024, 20_261_213, 99_999];

    fn play(
        seed: u64,
        side: Side,
        strategy: impl Fn(&Campaign, &PlanetSimulation) -> Option<(Power, u32)>,
    ) -> (Outcome, u64) {
        let mut sim = PlanetSimulation::new(seed, SimTime::EPOCH);
        let mut c = Campaign::new(seed, side, &sim);
        while c.outcome() == Outcome::Playing {
            while let Some((power, city)) = strategy(&c, &sim) {
                if c.cast(&mut sim, power, city).is_err() {
                    break;
                }
            }
            c.step_days(&mut sim, 1);
        }
        (c.outcome(), c.days_played(&sim))
    }

    /// Order, doing nothing.
    fn idle(_: &Campaign, _: &PlanetSimulation) -> Option<(Power, u32)> {
        None
    }

    /// Order, sensible: treat the worst-hit city whenever Aid is affordable.
    fn medic(c: &Campaign, sim: &PlanetSimulation) -> Option<(Power, u32)> {
        if c.points() < Power::Aid.cost() {
            return None;
        }
        sim.cities()
            .iter()
            .filter(|x| x.infected > 0)
            .max_by_key(|x| x.infected)
            .map(|x| (Power::Aid, x.id))
    }

    /// Disorder, lazy: one outbreak in the biggest city on day 0, then nothing.
    fn one_shot(c: &Campaign, sim: &PlanetSimulation) -> Option<(Power, u32)> {
        if c.days_played(sim) > 0 || c.points() < START_POINTS {
            return None;
        }
        sim.cities()
            .iter()
            .max_by_key(|x| x.population)
            .map(|x| (Power::Outbreak, x.id))
    }

    /// Disorder, sensible: seed an outbreak in the biggest city that can catch it whenever
    /// affordable.
    fn plague(c: &Campaign, sim: &PlanetSimulation) -> Option<(Power, u32)> {
        // Strike a burning city with a disaster to speed it up; otherwise seed a new outbreak.
        if c.points() >= Power::Disaster.cost()
            && let Some(x) = sim
                .cities()
                .iter()
                .filter(|x| x.infected * 50 > x.population && x.disaster_days_remaining == 0)
                .max_by_key(|x| x.infected)
        {
            return Some((Power::Disaster, x.id));
        }
        if c.points() < Power::Outbreak.cost() {
            return None;
        }
        sim.cities()
            .iter()
            .filter(|x| x.infected == 0 && x.immune_days_remaining == 0)
            .max_by_key(|x| x.population)
            .map(|x| (Power::Outbreak, x.id))
    }

    #[test]
    #[ignore = "prints balance curves for tuning"]
    fn print_curves() {
        for seed in SEEDS {
            for (name, side, strat) in [
                (
                    "medic",
                    Side::Order,
                    medic as fn(&Campaign, &PlanetSimulation) -> Option<(Power, u32)>,
                ),
                ("idle", Side::Order, idle),
                ("plague", Side::Disorder, plague),
                ("one", Side::Disorder, one_shot),
            ] {
                let mut sim = PlanetSimulation::new(seed, SimTime::EPOCH);
                let mut c = Campaign::new(seed, side, &sim);
                let mut line = format!("{seed} {name}:");
                while c.outcome() == Outcome::Playing {
                    while let Some((p, city)) = strat(&c, &sim) {
                        if c.cast(&mut sim, p, city).is_err() {
                            break;
                        }
                    }
                    c.step_days(&mut sim, 1);
                    let d = c.days_played(&sim);
                    if d.is_multiple_of(15) {
                        let s = sim.snapshot();
                        line += &format!(
                            " {d}:dead{}bp/inf{}c/cure{}/pts{}",
                            s.total_dead * 10_000 / s.total_population.max(1),
                            sim.cities().iter().filter(|x| x.infected > 0).count(),
                            c.cure_permille(),
                            c.points()
                        );
                    }
                }
                println!("{line} => {:?} day {}", c.outcome(), c.days_played(&sim));
            }
        }
    }

    #[test]
    fn order_doing_nothing_loses() {
        for seed in SEEDS {
            let (o, days) = play(seed, Side::Order, idle);
            assert_eq!(
                o,
                Outcome::Lost,
                "seed {seed}: idle Order ended {o:?} on day {days}"
            );
        }
    }

    #[test]
    fn order_treating_the_worst_city_wins() {
        for seed in SEEDS {
            let (o, days) = play(seed, Side::Order, medic);
            assert_eq!(
                o,
                Outcome::Won,
                "seed {seed}: medic Order ended {o:?} on day {days}"
            );
        }
    }

    #[test]
    fn disorder_with_one_outbreak_loses() {
        for seed in SEEDS {
            let (o, days) = play(seed, Side::Disorder, one_shot);
            assert_eq!(
                o,
                Outcome::Lost,
                "seed {seed}: one-shot Disorder ended {o:?} on day {days}"
            );
        }
    }

    #[test]
    fn disorder_that_keeps_seeding_wins() {
        for seed in SEEDS {
            let (o, days) = play(seed, Side::Disorder, plague);
            assert_eq!(
                o,
                Outcome::Won,
                "seed {seed}: plague Disorder ended {o:?} on day {days}"
            );
        }
    }

    #[test]
    fn powers_cost_points_and_respect_sides() {
        let mut sim = PlanetSimulation::new(3, SimTime::EPOCH);
        let mut order = Campaign::new(3, Side::Order, &sim);
        assert_eq!(
            order.cast(&mut sim, Power::Outbreak, 1),
            Err(CastError::WrongSide)
        );
        assert!(order.cast(&mut sim, Power::Aid, 1).is_ok());
        assert_eq!(order.points(), START_POINTS - Power::Aid.cost());
        assert!(order.cast(&mut sim, Power::Aid, 1).is_ok());
        assert_eq!(
            order.cast(&mut sim, Power::Aid, 1),
            Err(CastError::NoPoints)
        );
        order.step_days(&mut sim, POINT_EVERY_DAYS as u32);
        assert_eq!(order.points(), START_POINTS - 2 * Power::Aid.cost() + 1);
    }

    #[test]
    fn the_campaign_clock_stops_when_the_run_ends() {
        // One big step runs far past the loss; the days played stay at the deciding day.
        let mut sim = PlanetSimulation::new(7, SimTime::EPOCH);
        let mut c = Campaign::new(7, Side::Disorder, &sim);
        let mut step = sim.clone();
        let mut one = c.clone();
        c.cast(&mut sim, Power::Outbreak, 1).unwrap();
        one.cast(&mut step, Power::Outbreak, 1).unwrap();
        while one.outcome() == Outcome::Playing {
            one.step_days(&mut step, 1);
        }
        let ended = one.days_played(&step);
        c.step_days(&mut sim, 800);
        assert_ne!(c.outcome(), Outcome::Playing);
        assert!(
            ended < 800,
            "run should end well before day 800, ended {ended}"
        );
        assert_eq!(c.days_played(&sim), ended);
    }

    #[test]
    fn campaign_events_lead_to_the_interventions_they_trigger() {
        let mut sim = PlanetSimulation::new(7, SimTime::EPOCH);
        let mut order = Campaign::new(7, Side::Order, &sim);
        order.step_days(&mut sim, FIRST_HAZARD_DAY as u32);
        let strike = sim
            .events()
            .iter()
            .find(|e| e.kind == "world_strikes")
            .unwrap()
            .seq;
        let kinds: Vec<_> = sim.consequences(strike).iter().map(|e| e.kind).collect();
        assert!(
            kinds.contains(&"pandemic_started") || kinds.contains(&"disaster_struck"),
            "world_strikes should lead to its intervention, got {kinds:?}"
        );

        let mut sim = PlanetSimulation::new(7, SimTime::EPOCH);
        let mut chaos = Campaign::new(7, Side::Disorder, &sim);
        chaos.cast(&mut sim, Power::Outbreak, 1).unwrap();
        chaos.step_days(&mut sim, RESPONSE_EVERY_DAYS as u32);
        let resp = sim
            .events()
            .iter()
            .find(|e| e.kind == "responders_deployed")
            .unwrap()
            .seq;
        let kinds: Vec<_> = sim.consequences(resp).iter().map(|e| e.kind).collect();
        assert!(
            kinds.contains(&"global_aid"),
            "responders should lead to aid, got {kinds:?}"
        );
    }

    #[test]
    fn same_seed_and_casts_give_the_same_campaign() {
        let run = || {
            let mut sim = PlanetSimulation::new(11, SimTime::EPOCH);
            let mut c = Campaign::new(11, Side::Disorder, &sim);
            c.cast(&mut sim, Power::Outbreak, 5).unwrap();
            c.step_days(&mut sim, 90);
            (c.clone(), sim.snapshot().state_hash)
        };
        assert_eq!(run(), run());
    }
}
