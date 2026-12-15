//! Campaign rules on top of the planet simulation (ADR 0045): pick a side, spend points on
//! powers, and win or lose against a world that pushes back.
//!
//! * **Order:** hold civilization together for [`ORDER_DAYS`] days. The world strikes on its own
//!   (a seeded schedule of outbreaks and disasters); the player answers with Aid.
//! * **Disorder:** bring civilization to collapse. The player casts outbreaks and disasters;
//!   responders treat the worst-hit place and researchers race to a cure.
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
pub const HAZARD_GAP_DAYS: (u64, u64) = (18, 34);
/// Order: from this campaign day on, hazards come twice as often.
pub const ESCALATE_DAY: u64 = 180;
/// Disorder: responders treat the worst-hit place every this many days at first (the first
/// beat is at this many days; the world then wakes up and the beat shortens, see
/// [`response_gap`]).
pub const RESPONSE_EVERY_DAYS: u64 = 37;
/// Disorder: the beat never gets shorter than this.
pub const RESPONSE_MIN_DAYS: u64 = 20;
/// Disorder: the beat shortens by one day every this many days of the campaign.
pub const RESPONSE_TIGHTEN_DAYS: u64 = 30;
/// Disorder: cure research per day while anyone is infected, in permille: base plus a share per
/// every [`CURE_PLACES_PER_PERMILLE`] infected places.
pub const CURE_BASE_PERMILLE: u32 = 1;
/// See [`CURE_BASE_PERMILLE`]: the wider it spreads, the harder the world works on a cure.
pub const CURE_PLACES_PER_PERMILLE: u32 = 300;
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
    /// Seed an outbreak in a place.
    Outbreak = 1,
    /// Strike a place with the disaster that suits its climate.
    Disaster = 2,
    /// Treat a place and the places around it: ends their outbreaks and lifts their order.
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
        let day = sim.day();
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
        self.end_day.unwrap_or_else(|| sim.day() - self.start_day)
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

    /// Spends points on `power` against place `place`. Returns the root event sequence number.
    ///
    /// # Errors
    /// [`CastError`] when the campaign is over, the side cannot use the power, or points are short.
    pub fn cast(
        &mut self,
        sim: &mut PlanetSimulation,
        power: Power,
        place: u32,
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
        let seq = sim.apply(intervention(power, place));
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
            let day = sim.day();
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

    /// Order: the world strikes on a seeded schedule, 7 in 10 times with an outbreak, at a place
    /// picked in proportion to its people (anywhere on Earth, big cities more often).
    fn strike_if_due(&mut self, sim: &mut PlanetSimulation, day: u64) {
        if day < self.next_hazard_day {
            return;
        }
        self.hazards += 1;
        let roll = mix(self.seed, self.hazards);
        let (city, name) = weighted_place(sim, mix(roll, 0x5eed));
        let power = if (roll >> 16) % 10 < 7 {
            Power::Outbreak
        } else {
            Power::Disaster
        };
        let what = match power {
            Power::Disaster => "a disaster",
            _ => "an outbreak",
        };
        // An outbreak is found late: it has already reached one of the place's land neighbours,
        // which may lie beyond one Aid's reach.
        let hidden = (power == Power::Outbreak)
            .then(|| {
                let near = sim.table().land(city as usize - 1);
                (!near.is_empty()).then(|| near[((roll >> 40) % near.len() as u64) as usize] + 1)
            })
            .flatten();
        let detail = match hidden.and_then(|h| sim.place(h)) {
            Some(h) => format!(
                "the world strikes {name} with {what}, already in {}",
                h.name
            ),
            None => format!("the world strikes {name} with {what}"),
        };
        let root = sim.record_event("world_strikes", u64::from(city), None, detail);
        sim.apply_caused_by(intervention(power, city), Some(root));
        if let Some(h) = hidden {
            sim.apply_caused_by(intervention(power, h), Some(root));
        }
        let (lo, hi) = HAZARD_GAP_DAYS;
        let mut gap = lo + (roll >> 32) % (hi - lo + 1);
        if day - self.start_day >= ESCALATE_DAY {
            gap /= 2;
        }
        self.next_hazard_day = day + gap;
    }

    /// Disorder: responders treat the worst-hit place (and the places around it) on a fixed beat,
    /// and the cure advances while anyone is infected. A finished cure treats every place.
    fn respond(&mut self, sim: &mut PlanetSimulation, day: u64) {
        let (infected_places, worst) = {
            let places = sim.places();
            let infected = places.iter().filter(|c| c.infected > 0).count() as u32;
            let worst = places
                .iter()
                .filter(|c| c.infected > 0)
                .max_by_key(|c| (c.infected, std::cmp::Reverse(c.id)))
                .map(|c| (c.id, c.name));
            (infected, worst)
        };
        if day >= self.next_response_day {
            self.next_response_day = day + response_gap(day - self.start_day);
            if let Some((city, name)) = worst {
                let root = sim.record_event(
                    "responders_deployed",
                    u64::from(city),
                    None,
                    format!("responders treat the sick in {name}"),
                );
                sim.apply_caused_by(PlanetIntervention::GlobalAid { target: city }, Some(root));
            }
        }
        if let Some(clean) = self.clean_days.as_mut() {
            *clean = if infected_places == 0 { *clean + 1 } else { 0 };
        }
        if infected_places > 0 && self.cure_permille < 1_000 {
            self.cure_permille = (self.cure_permille
                + CURE_BASE_PERMILLE
                + infected_places / CURE_PLACES_PER_PERMILLE)
                .min(1_000);
            if self.cure_permille == 1_000 {
                let root = sim.record_event(
                    "cure_deployed",
                    0,
                    None,
                    "a cure reaches every place".to_owned(),
                );
                sim.apply_caused_by(PlanetIntervention::GlobalAid { target: 0 }, Some(root));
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

/// Days between responder visits once `played` days of the campaign have gone by.
#[must_use]
pub fn response_gap(played: u64) -> u64 {
    RESPONSE_EVERY_DAYS
        .saturating_sub(played / RESPONSE_TIGHTEN_DAYS)
        .max(RESPONSE_MIN_DAYS)
}

fn intervention(power: Power, place: u32) -> PlanetIntervention {
    match power {
        Power::Outbreak => PlanetIntervention::Pandemic {
            origin: place,
            duration_days: OUTBREAK_DAYS,
        },
        Power::Disaster => PlanetIntervention::Disaster { place, kind: None },
        Power::Aid => PlanetIntervention::GlobalAid { target: place },
    }
}

/// A place picked in proportion to its living people by `roll` (id order, so deterministic).
fn weighted_place(sim: &PlanetSimulation, roll: u64) -> (u32, &'static str) {
    let places = sim.places();
    let total: u64 = places.iter().map(|p| p.population).sum();
    let mut left = roll % total.max(1);
    for p in places {
        if left < p.population {
            return (p.id, p.name);
        }
        left -= p.population;
    }
    (places[0].id, places[0].name)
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
