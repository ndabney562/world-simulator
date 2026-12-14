//! WebAssembly boundary for the web front end (ADR 0044): commands in, snapshots out.
//!
//! The page drives one [`PlanetSimulation`] through numeric exports and reads snapshots
//! from buffers in linear memory. The pure helpers ([`nearest_city`], [`Session`]) carry
//! the logic and are tested natively; the `ws_*` exports are thin wrappers.
#![allow(unsafe_code)] // Only `#[unsafe(no_mangle)]` on exports; no pointer dereferences.

use std::cell::RefCell;

pub mod micro;
pub mod save;
pub mod streets;

use save::{LoadFailure, Op, Save};
use ws_sim::SimTime;
use ws_sim::campaign::{Campaign, MAX_POINTS, Power, Side};
use ws_sim::pathogen::Pathogen;
use ws_sim::planet::{DisasterKind, PlanetIntervention, PlanetSimulation};

/// Snapshot header values, in order:
/// day, total population, total infected, total dead, world status (0..=3), global order,
/// active pandemics, active disasters, city count, corridor count, event count,
/// goals completed, goals total, temperature anomaly (millidegrees C).
pub const HEADER_LEN: usize = 14;
/// Per city: id, lat, lon, population, infected, dead, disaster days left,
/// disaster kind (0 = none), order score, immune days left, pathogen tag (0 virus, 1 bacterium,
/// 2 fungus, 3 prion; ADR 0048).
pub const CITY_STRIDE: usize = 11;
/// Per corridor: from city id, to city id, daily trade index, carrying (1 when exactly one
/// end is infected, so the outbreak can cross it).
pub const CORRIDOR_STRIDE: usize = 4;
/// Outbreak length for a cast, in days (the planet tier's pandemic duration).
pub const OUTBREAK_DAYS: u32 = 120;
/// Campaign state values, in order (all 0 when no campaign runs, ADR 0045):
/// side (0 none, 1 Order, 2 Disorder), outcome (0 playing, 1 won, 2 lost), points, max points,
/// days to next point, cure permille, day limit, days played, next hazard day (Order),
/// days to eradication (Disorder, -1 when not counting down), outbreak cost, disaster cost, aid cost.
pub const CAMPAIGN_LEN: usize = 13;
/// [`Session::campaign_cast`] refusal: no campaign is running.
pub const CAST_NO_CAMPAIGN: i32 = -4;
/// [`Session::campaign_cast`] refusal: unknown power tag.
pub const CAST_BAD_POWER: i32 = -5;

/// Great-circle distance between two points in kilometres.
#[must_use]
pub fn great_circle_km(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let (r1, r2) = (lat1.to_radians(), lat2.to_radians());
    let dlat = (lat2 - lat1).to_radians();
    let dlon = (lon2 - lon1).to_radians();
    let a = (dlat * 0.5).sin().powi(2) + r1.cos() * r2.cos() * (dlon * 0.5).sin().powi(2);
    6_371.0 * 2.0 * a.sqrt().atan2((1.0 - a).sqrt())
}

/// The modeled city nearest to a tap, as `(city id, distance km)`. Ties keep the lower id.
#[must_use]
pub fn nearest_city(sim: &PlanetSimulation, lat: f64, lon: f64) -> (u32, f64) {
    let mut best = (1, f64::INFINITY);
    for c in sim.cities() {
        let d = great_circle_km(lat, lon, c.lat_deg, c.lon_deg);
        if d < best.1 {
            best = (c.id, d);
        }
    }
    best
}

/// One page's simulation plus its output buffers.
#[derive(Debug)]
pub struct Session {
    seed: u64,
    sim: PlanetSimulation,
    campaign: Option<Campaign>,
    snapshot: Vec<f64>,
    campaign_state: Vec<f64>,
    text: Vec<u8>,
    /// Every command so far: the save is this plus the seed (ADR 0047).
    log: Vec<Op>,
    /// Encoded save written by [`Session::write_save`], and the buffer a load is read from.
    save_buf: Vec<u8>,
    load_buf: Vec<u8>,
}

impl Session {
    /// A fresh planet from `seed`.
    #[must_use]
    pub fn new(seed: u64) -> Self {
        Self {
            seed,
            sim: PlanetSimulation::new(seed, SimTime::EPOCH),
            campaign: None,
            snapshot: Vec::new(),
            campaign_state: Vec::new(),
            text: Vec::new(),
            log: Vec::new(),
            save_buf: Vec::new(),
            load_buf: Vec::new(),
        }
    }

    /// The simulation (read-only).
    #[must_use]
    pub fn sim(&self) -> &PlanetSimulation {
        &self.sim
    }

    /// Applies a power to a city, through the campaign rules when one runs, and records it.
    /// Returns the refusal code (`-(CastError as i32)`) on failure.
    fn do_cast(&mut self, power: Power, city: u32, kind: u32) -> Result<(), i32> {
        match self.campaign.as_mut() {
            Some(c) => c
                .cast(&mut self.sim, power, city)
                .map(|_| ())
                .map_err(|e| -(e as i32))?,
            None => {
                self.sim.apply(match power {
                    Power::Outbreak => PlanetIntervention::PandemicOf {
                        origin_city: city,
                        duration_days: OUTBREAK_DAYS,
                        pathogen: Pathogen::from_tag(kind),
                    },
                    Power::Disaster => PlanetIntervention::Disaster {
                        city,
                        kind: DisasterKind::from_tag(kind),
                    },
                    Power::Aid => PlanetIntervention::GlobalAid { target_city: city },
                });
            }
        }
        save::push(
            &mut self.log,
            Op::Cast {
                power: power as u8,
                city: city as u8,
                kind: kind as u8,
            },
        );
        Ok(())
    }

    /// Casts an outbreak at a point; returns the city it seeds. While a campaign runs this goes
    /// through its rules and returns 0 when refused.
    pub fn cast_outbreak(&mut self, lat: f64, lon: f64) -> u32 {
        self.cast_outbreak_of(lat, lon, 0)
    }

    /// Like [`Session::cast_outbreak`] with a chosen pathogen tag (0 virus, 1 bacterium, 2 fungus,
    /// 3 prion; ADR 0048). A running campaign always casts the virus, whose numbers its balance
    /// is tuned for.
    pub fn cast_outbreak_of(&mut self, lat: f64, lon: f64, pathogen: u32) -> u32 {
        let (city, _) = nearest_city(&self.sim, lat, lon);
        // The tag rides in the cast's `kind` slot (saved with it); a campaign always casts the virus.
        let pathogen = if self.campaign.is_some() { 0 } else { pathogen };
        self.do_cast(Power::Outbreak, city, pathogen)
            .map_or(0, |()| city)
    }

    /// Strikes a disaster at a point (`kind` 1..=4, anything else picks by climate).
    /// While a campaign runs this goes through its rules (climate picks the kind) and returns 0
    /// when refused.
    pub fn disaster(&mut self, lat: f64, lon: f64, kind: u32) -> u32 {
        let (city, _) = nearest_city(&self.sim, lat, lon);
        let kind = if self.campaign.is_some() { 0 } else { kind };
        self.do_cast(Power::Disaster, city, kind)
            .map_or(0, |()| city)
    }

    /// Sends aid to the city nearest a point. While a campaign runs this goes through its rules
    /// and returns 0 when refused.
    pub fn aid(&mut self, lat: f64, lon: f64) -> u32 {
        let (city, _) = nearest_city(&self.sim, lat, lon);
        self.do_cast(Power::Aid, city, 0).map_or(0, |()| city)
    }

    /// Days of Aid still acting in `city` (micro scales, ADR 0046): [`ws_sim::micro::AID_DAYS`]
    /// after the latest `aid_stabilized` event for that city or for every city, else 0.
    #[must_use]
    pub fn aid_days(&self, city: u32) -> u32 {
        let Some(e) = self.sim.events().iter().rev().find(|e| {
            e.kind == "aid_stabilized" && (e.subject == 0 || e.subject == u64::from(city))
        }) else {
            return 0;
        };
        let today = self.sim.snapshot().day;
        ws_sim::micro::AID_DAYS.saturating_sub(today.saturating_sub(e.day)) as u32
    }

    /// Advances `days` simulated days (capped at 3650 per call).
    pub fn step(&mut self, days: u32) {
        let days = days.min(3_650);
        match self.campaign.as_mut() {
            Some(c) => c.step_days(&mut self.sim, days),
            None => self.sim.step_days(days),
        }
        save::push(&mut self.log, Op::Step(days));
    }

    /// Starts a campaign for side tag `side` (1 Order, 2 Disorder) on the current planet.
    /// Returns false for an unknown side.
    pub fn campaign_start(&mut self, side: u32) -> bool {
        let Some(side) = Side::from_tag(side) else {
            return false;
        };
        let tag = side as u8;
        self.campaign = Some(Campaign::new(self.seed, side, &self.sim));
        save::push(&mut self.log, Op::Start(tag));
        true
    }

    /// Ends the campaign; the planet keeps running as a sandbox.
    pub fn campaign_end(&mut self) {
        if self.campaign.take().is_some() {
            save::push(&mut self.log, Op::End);
        }
    }

    /// The running campaign, if any.
    #[must_use]
    pub fn campaign(&self) -> Option<&Campaign> {
        self.campaign.as_ref()
    }

    /// Spends campaign points on power tag `power` (1 Outbreak, 2 Disaster, 3 Aid) at the city
    /// nearest a point. Returns the city id, or a negative refusal: `-(CastError as i32)`,
    /// [`CAST_NO_CAMPAIGN`] or [`CAST_BAD_POWER`].
    pub fn campaign_cast(&mut self, power: u32, lat: f64, lon: f64) -> i32 {
        if self.campaign.is_none() {
            return CAST_NO_CAMPAIGN;
        }
        let Some(power) = Power::from_tag(power) else {
            return CAST_BAD_POWER;
        };
        let (city, _) = nearest_city(&self.sim, lat, lon);
        match self.do_cast(power, city, 0) {
            Ok(()) => city as i32,
            Err(code) => code,
        }
    }

    /// Writes the campaign state buffer ([`CAMPAIGN_LEN`] values) and returns it.
    pub fn write_campaign_state(&mut self) -> &[f64] {
        let out = &mut self.campaign_state;
        out.clear();
        match self.campaign.as_ref() {
            None => out.resize(CAMPAIGN_LEN, 0.0),
            Some(c) => out.extend_from_slice(&[
                f64::from(c.side() as u8),
                f64::from(c.outcome() as u8),
                f64::from(c.points()),
                f64::from(MAX_POINTS),
                c.days_to_next_point() as f64,
                f64::from(c.cure_permille()),
                c.day_limit() as f64,
                c.days_played(&self.sim) as f64,
                c.next_hazard_day() as f64,
                c.days_to_eradication().map_or(-1.0, |d| d as f64),
                f64::from(Power::Outbreak.cost()),
                f64::from(Power::Disaster.cost()),
                f64::from(Power::Aid.cost()),
            ]),
        }
        &self.campaign_state
    }

    /// Writes the snapshot buffer and returns it.
    pub fn write_snapshot(&mut self) -> &[f64] {
        let s = self.sim.snapshot();
        let cities = self.sim.cities();
        let out = &mut self.snapshot;
        out.clear();
        out.extend_from_slice(&[
            s.day as f64,
            s.total_population as f64,
            s.total_infected as f64,
            s.total_dead as f64,
            f64::from(s.world_status as u8),
            f64::from(s.global_order),
            f64::from(s.active_pandemics),
            f64::from(s.active_disasters),
            f64::from(s.city_count),
            f64::from(s.corridor_count),
            s.event_count as f64,
            f64::from(s.goals_completed),
            f64::from(s.goals_total),
            f64::from(s.temp_anomaly_mdeg_c),
        ]);
        for c in cities {
            out.extend_from_slice(&[
                f64::from(c.id),
                c.lat_deg,
                c.lon_deg,
                c.population as f64,
                c.infected as f64,
                c.dead as f64,
                f64::from(c.disaster_days_remaining),
                c.disaster.map_or(0.0, |k| f64::from(k as u8)),
                f64::from(c.order_score),
                f64::from(c.immune_days_remaining),
                f64::from(c.pathogen as u8),
            ]);
        }
        let infected = |id: u32| cities.iter().any(|c| c.id == id && c.infected > 0);
        for k in self.sim.corridors() {
            let carrying = infected(k.from_city) != infected(k.to_city);
            out.extend_from_slice(&[
                f64::from(k.from_city),
                f64::from(k.to_city),
                f64::from(k.daily_trade_index),
                if carrying { 1.0 } else { 0.0 },
            ]);
        }
        &self.snapshot
    }

    /// Writes event `index` (0-based, oldest first) as `day|kind|subject|detail` UTF-8;
    /// returns its length, or 0 when there is no such event.
    pub fn write_event(&mut self, index: usize) -> usize {
        self.text.clear();
        if let Some(e) = self.sim.events().get(index) {
            self.text.extend_from_slice(
                format!("{}|{}|{}|{}", e.day, e.kind, e.subject, e.detail).as_bytes(),
            );
        }
        self.text.len()
    }
}

impl Session {
    /// Seed this planet runs on.
    #[must_use]
    pub fn seed(&self) -> u64 {
        self.seed
    }

    /// A digest of the campaign (side, outcome, points, cure and clocks); 0 with no campaign.
    fn campaign_fingerprint(&self) -> u64 {
        let Some(c) = self.campaign.as_ref() else {
            return 0;
        };
        let parts = [
            c.side() as u64,
            c.outcome() as u64,
            u64::from(c.points()),
            u64::from(c.cure_permille()),
            c.days_played(&self.sim),
            c.next_hazard_day(),
            c.days_to_next_point(),
            c.days_to_eradication().unwrap_or(u64::MAX),
        ];
        parts.iter().fold(0xcbf2_9ce4_8422_2325, |h, p| {
            (h ^ p).wrapping_mul(0x0000_0100_0000_01b3).rotate_left(5)
        }) | 1
    }

    /// The save of the current state (ADR 0047).
    #[must_use]
    pub fn save(&self) -> Save {
        let snap = self.sim.snapshot();
        Save {
            seed: self.seed,
            day: snap.day,
            hash: snap.state_hash,
            campaign: self.campaign_fingerprint(),
            ops: self.log.clone(),
        }
    }

    /// Writes the encoded save and returns its length. Read it at [`ws_save_ptr`].
    pub fn write_save(&mut self) -> usize {
        self.save_buf = self.save().encode();
        self.save_buf.len()
    }

    /// Replays a save on a fresh planet and, only if it lands on the recorded day and hash,
    /// makes it this session. On failure the session is untouched.
    ///
    /// # Errors
    /// [`LoadFailure`] when the bytes are not a save, are from another version, or do not
    /// replay to the recorded state.
    pub fn load(&mut self, bytes: &[u8]) -> Result<(), LoadFailure> {
        let save = Save::decode(bytes)?;
        // Only steps move the clock: a save whose steps do not add up to its day is damaged, and
        // checking before the replay keeps a forged huge step from running.
        let steps: u64 = save
            .ops
            .iter()
            .map(|op| {
                if let Op::Step(n) = op {
                    u64::from(*n)
                } else {
                    0
                }
            })
            .sum();
        if steps != save.day {
            return Err(LoadFailure::Mismatch);
        }
        let mut fresh = Session::new(save.seed);
        for op in &save.ops {
            match *op {
                Op::Step(days) => {
                    let mut left = days;
                    while left > 0 {
                        let n = left.min(3_650);
                        fresh.step(n);
                        left -= n;
                    }
                }
                Op::Start(side) => {
                    if !fresh.campaign_start(u32::from(side)) {
                        return Err(LoadFailure::Mismatch);
                    }
                }
                Op::End => fresh.campaign_end(),
                Op::Cast { power, city, kind } => {
                    let power = Power::from_tag(u32::from(power)).ok_or(LoadFailure::Mismatch)?;
                    let known = fresh.sim.cities().iter().any(|c| c.id == u32::from(city));
                    if !known
                        || fresh
                            .do_cast(power, u32::from(city), u32::from(kind))
                            .is_err()
                    {
                        return Err(LoadFailure::Mismatch);
                    }
                }
            }
        }
        let snap = fresh.sim.snapshot();
        if snap.day != save.day
            || snap.state_hash != save.hash
            || fresh.campaign_fingerprint() != save.campaign
        {
            return Err(LoadFailure::Mismatch);
        }
        *self = fresh;
        Ok(())
    }

    /// Writes the name of city `id` as UTF-8; returns its length, or 0 for an unknown id.
    pub fn write_city_name(&mut self, id: u32) -> usize {
        self.text.clear();
        if let Some(c) = self.sim.cities().iter().find(|c| c.id == id) {
            self.text.extend_from_slice(c.name.as_bytes());
        }
        self.text.len()
    }
}

thread_local! {
    static SESSION: RefCell<Session> = RefCell::new(Session::new(1));
}

pub(crate) fn with<R>(f: impl FnOnce(&mut Session) -> R) -> R {
    SESSION.with(|s| f(&mut s.borrow_mut()))
}

/// Starts a fresh planet from `seed`.
#[unsafe(no_mangle)]
pub extern "C" fn ws_init(seed: u32) {
    with(|s| *s = Session::new(u64::from(seed)));
}

/// Casts an outbreak at a point; returns the seeded city id.
#[unsafe(no_mangle)]
pub extern "C" fn ws_cast_outbreak(lat: f64, lon: f64) -> u32 {
    with(|s| s.cast_outbreak(lat, lon))
}

/// Casts an outbreak of pathogen `pathogen` (0 virus, 1 bacterium, 2 fungus, 3 prion) at a point;
/// returns the seeded city id.
#[unsafe(no_mangle)]
pub extern "C" fn ws_cast_outbreak_of(lat: f64, lon: f64, pathogen: u32) -> u32 {
    with(|s| s.cast_outbreak_of(lat, lon, pathogen))
}

/// Strikes a disaster at a point; returns the city id.
#[unsafe(no_mangle)]
pub extern "C" fn ws_disaster(lat: f64, lon: f64, kind: u32) -> u32 {
    with(|s| s.disaster(lat, lon, kind))
}

/// Sends aid near a point; returns the city id.
#[unsafe(no_mangle)]
pub extern "C" fn ws_aid(lat: f64, lon: f64) -> u32 {
    with(|s| s.aid(lat, lon))
}

/// Advances `days` simulated days.
#[unsafe(no_mangle)]
pub extern "C" fn ws_step(days: u32) {
    with(|s| s.step(days));
}

/// Writes the snapshot; returns its length in `f64` values. Read it at [`ws_snapshot_ptr`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_snapshot() -> u32 {
    with(|s| s.write_snapshot().len() as u32)
}

/// Address of the snapshot buffer written by the last [`ws_snapshot`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_snapshot_ptr() -> *const f64 {
    with(|s| s.snapshot.as_ptr())
}

/// Writes event `index` as text; returns its byte length. Read it at [`ws_text_ptr`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_event(index: u32) -> u32 {
    with(|s| s.write_event(index as usize) as u32)
}

/// Address of the text buffer written by the last [`ws_event`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_text_ptr() -> *const u8 {
    with(|s| s.text.as_ptr())
}

/// Writes the name of city `id`; returns its byte length. Read it at [`ws_text_ptr`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_city_name(id: u32) -> u32 {
    with(|s| s.write_city_name(id) as u32)
}

/// Starts a campaign (`side` 1 Order, 2 Disorder); returns 1, or 0 for an unknown side.
#[unsafe(no_mangle)]
pub extern "C" fn ws_campaign_start(side: u32) -> u32 {
    with(|s| u32::from(s.campaign_start(side)))
}

/// Ends the campaign and returns to the sandbox.
#[unsafe(no_mangle)]
pub extern "C" fn ws_campaign_end() {
    with(Session::campaign_end);
}

/// Casts a campaign power at a point; returns the city id or a negative refusal code.
#[unsafe(no_mangle)]
pub extern "C" fn ws_campaign_cast(power: u32, lat: f64, lon: f64) -> i32 {
    with(|s| s.campaign_cast(power, lat, lon))
}

/// Writes the campaign state; returns its length in `f64` values. Read it at
/// [`ws_campaign_state_ptr`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_campaign_state() -> u32 {
    with(|s| s.write_campaign_state().len() as u32)
}

/// Address of the campaign state buffer written by the last [`ws_campaign_state`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_campaign_state_ptr() -> *const f64 {
    with(|s| s.campaign_state.as_ptr())
}

/// Writes the save of the current state; returns its length in bytes. Read it at
/// [`ws_save_ptr`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_save() -> u32 {
    with(|s| s.write_save() as u32)
}

/// Address of the encoded save written by the last [`ws_save`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_save_ptr() -> *const u8 {
    with(|s| s.save_buf.as_ptr())
}

/// Reserves `len` bytes for a save to load and returns their address; write the save there,
/// then call [`ws_load`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_load_input(len: u32) -> *mut u8 {
    with(|s| {
        s.load_buf.clear();
        s.load_buf.resize(len as usize, 0);
        s.load_buf.as_mut_ptr()
    })
}

/// Loads the save written at [`ws_load_input`]: 0 on success, or a negative refusal
/// (-1 not a save, -2 another version, -3 does not replay to its recorded state). A refused
/// load leaves the running game untouched.
#[unsafe(no_mangle)]
pub extern "C" fn ws_load() -> i32 {
    with(|s| {
        let bytes = std::mem::take(&mut s.load_buf);
        match s.load(&bytes) {
            Ok(()) => 0,
            Err(e) => e as i32,
        }
    })
}

/// Low 32 bits of the deterministic state hash.
#[unsafe(no_mangle)]
pub extern "C" fn ws_hash_lo() -> u32 {
    with(|s| (s.sim.snapshot().state_hash & 0xffff_ffff) as u32)
}

/// High 32 bits of the deterministic state hash.
#[unsafe(no_mangle)]
pub extern "C" fn ws_hash_hi() -> u32 {
    with(|s| (s.sim.snapshot().state_hash >> 32) as u32)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ws_sim::campaign::CastError;

    #[test]
    fn a_tap_near_a_city_seeds_that_city() {
        let mut s = Session::new(7);
        // Ikeja, a few km north of Lagos.
        let city = s.cast_outbreak(6.60, 3.35);
        let lagos = s
            .sim()
            .cities()
            .iter()
            .find(|c| c.name == "Lagos")
            .unwrap()
            .id;
        assert_eq!(city, lagos);
        assert!(s.sim().cities()[(lagos - 1) as usize].infected > 0);
    }

    #[test]
    fn a_tap_in_open_ocean_still_resolves_to_the_nearest_city() {
        let s = Session::new(7);
        // Mid-Atlantic: far from every city, yet it still picks one.
        let (id, km) = nearest_city(s.sim(), 30.0, -45.0);
        assert!((1..=12).contains(&id));
        assert!(km.is_finite() && km > 1_000.0);
    }

    #[test]
    fn the_outbreak_spreads_beyond_its_origin_over_time() {
        let mut s = Session::new(42);
        s.cast_outbreak(40.63, -74.03);
        s.step(120);
        let hit = s
            .sim()
            .cities()
            .iter()
            .filter(|c| c.infected > 0 || c.dead > 0)
            .count();
        assert!(hit > 1, "outbreak stayed in one city");
    }

    #[test]
    fn snapshot_layout_matches_the_documented_strides() {
        let mut s = Session::new(3);
        s.cast_outbreak(35.66, 139.70);
        s.step(10);
        let (cities, corridors) = (s.sim().cities().len(), s.sim().corridors().len());
        let snap = s.write_snapshot().to_vec();
        assert_eq!(
            snap.len(),
            HEADER_LEN + cities * CITY_STRIDE + corridors * CORRIDOR_STRIDE
        );
        assert_eq!(snap[8] as usize, cities);
        assert_eq!(snap[9] as usize, corridors);
        let infected: f64 = (0..cities)
            .map(|i| snap[HEADER_LEN + i * CITY_STRIDE + 4])
            .sum();
        assert_eq!(infected, snap[2]);
    }

    #[test]
    fn same_seed_and_commands_give_the_same_hash() {
        let run = || {
            let mut s = Session::new(9);
            s.cast_outbreak(51.5, -0.1);
            s.step(30);
            s.disaster(-33.9, 151.2, 0);
            s.step(30);
            s.sim().snapshot().state_hash
        };
        assert_eq!(run(), run());
    }

    #[test]
    fn no_campaign_means_a_zero_state_and_refused_campaign_casts() {
        let mut s = Session::new(4);
        assert_eq!(s.write_campaign_state(), &[0.0; CAMPAIGN_LEN]);
        assert_eq!(s.campaign_cast(3, 0.0, 0.0), CAST_NO_CAMPAIGN);
        assert!(!s.campaign_start(9));
        assert!(s.campaign().is_none());
    }

    #[test]
    fn a_campaign_spends_points_and_refuses_the_wrong_side() {
        let mut s = Session::new(5);
        assert!(s.campaign_start(1));
        let st = s.write_campaign_state().to_vec();
        assert_eq!(st.len(), CAMPAIGN_LEN);
        assert_eq!(&st[..4], &[1.0, 0.0, 5.0, 9.0]);
        assert_eq!(&st[10..], &[3.0, 2.0, 2.0]);
        assert_eq!(s.campaign_cast(1, 6.5, 3.4), -(CastError::WrongSide as i32));
        assert_eq!(s.campaign_cast(7, 6.5, 3.4), CAST_BAD_POWER);
        let lagos = s.campaign_cast(3, 6.5, 3.4);
        assert!(lagos > 0);
        assert_eq!(s.write_campaign_state()[2], 3.0);
        s.aid(6.5, 3.4);
        assert_eq!(s.write_campaign_state()[2], 1.0);
        // The free export goes through the rules too: 1 point left, aid costs 2.
        assert_eq!(s.aid(6.5, 3.4), 0);
        assert_eq!(s.campaign_cast(3, 6.5, 3.4), -(CastError::NoPoints as i32));
    }

    #[test]
    fn stepping_a_campaign_earns_points_and_runs_the_hazards() {
        let mut s = Session::new(6);
        s.campaign_start(1);
        s.step(12);
        let st = s.write_campaign_state().to_vec();
        assert_eq!(st[2], 6.0, "one point per 12 days");
        assert_eq!(st[7], 12.0);
        let strikes = (0..s.sim().events().len())
            .filter(|&i| s.sim().events()[i].kind == "world_strikes")
            .count();
        assert_eq!(strikes, 1, "first hazard on day 6");
    }

    #[test]
    fn idle_order_loses_and_the_state_says_so() {
        let mut s = Session::new(11);
        s.campaign_start(1);
        s.step(365);
        assert_eq!(s.write_campaign_state()[1], 2.0);
        s.campaign_end();
        assert_eq!(s.write_campaign_state()[0], 0.0);
    }

    fn state(s: &Session) -> (u64, u64, usize, Vec<f64>) {
        let snap = s.sim().snapshot();
        let goals = s.campaign().map_or(vec![], |c| {
            vec![
                f64::from(c.points()),
                f64::from(c.cure_permille()),
                c.days_played(s.sim()) as f64,
            ]
        });
        (snap.state_hash, snap.day, s.sim().events().len(), goals)
    }

    #[test]
    fn a_saved_campaign_loads_to_the_same_state_and_plays_on_the_same() {
        let mut a = Session::new(21);
        a.campaign_start(2);
        a.cast_outbreak(35.66, 139.70);
        a.step(40);
        a.disaster(35.66, 139.70, 0);
        a.step(17);
        let bytes = {
            a.write_save();
            a.save_buf.clone()
        };
        let mut b = Session::new(1);
        b.load(&bytes).unwrap();
        assert_eq!(state(&a), state(&b));
        assert_eq!(b.seed(), 21);
        // Both keep playing the same afterwards, including new casts, and save again.
        for s in [&mut a, &mut b] {
            s.cast_outbreak(51.5, -0.1);
            s.step(60);
        }
        assert_eq!(state(&a), state(&b));
        assert_eq!(a.save(), b.save());
    }

    #[test]
    fn a_saved_sandbox_and_an_ended_campaign_load_too() {
        let mut a = Session::new(4);
        a.cast_outbreak(6.5, 3.4);
        a.disaster(-33.9, 151.2, 3);
        a.step(25);
        a.campaign_start(1);
        a.aid(6.5, 3.4);
        a.step(9);
        a.campaign_end();
        a.step(30);
        let mut b = Session::new(1);
        b.write_save();
        a.write_save();
        b.load(&a.save_buf.clone()).unwrap();
        assert_eq!(state(&a), state(&b));
        assert!(b.campaign().is_none());
    }

    #[test]
    fn a_pathogen_choice_is_part_of_the_save() {
        let mut a = Session::new(12);
        a.cast_outbreak_of(35.66, 139.70, 3);
        a.step(30);
        let mut b = Session::new(1);
        b.load(&a.save().encode()).unwrap();
        assert_eq!(state(&a), state(&b));
        let mut virus = Session::new(12);
        virus.cast_outbreak_of(35.66, 139.70, 0);
        virus.step(30);
        assert_ne!(
            state(&a).0,
            state(&virus).0,
            "the pathogen changes the world"
        );
    }

    #[test]
    fn a_refused_load_changes_nothing() {
        let mut a = Session::new(8);
        a.cast_outbreak(6.5, 3.4);
        a.step(5);
        let before = state(&a);
        a.write_save();
        let good = a.save_buf.clone();
        assert_eq!(a.load(&[1, 2, 3]), Err(LoadFailure::Format));
        let mut old = good.clone();
        old[4] = 0;
        assert_eq!(a.load(&old), Err(LoadFailure::Version));
        // A tampered hash is caught by the replay check.
        let mut bad = good.clone();
        bad[14] ^= 0xFF;
        assert_eq!(a.load(&bad), Err(LoadFailure::Mismatch));
        // A cast the rules would refuse (Order cannot outbreak) is a mismatch, not a panic.
        let forged = Save {
            seed: 8,
            day: 0,
            hash: 0,
            campaign: 0,
            ops: vec![
                Op::Start(1),
                Op::Cast {
                    power: 1,
                    city: 1,
                    kind: 0,
                },
            ],
        };
        assert_eq!(a.load(&forged.encode()), Err(LoadFailure::Mismatch));
        assert_eq!(state(&a), before);
        assert!(a.load(&good).is_ok());
    }

    #[test]
    fn a_forged_huge_step_or_side_is_refused_without_running() {
        let huge = Save {
            seed: 1,
            day: 5,
            hash: 0,
            campaign: 0,
            ops: vec![Op::Step(u32::MAX)],
        };
        let mut s = Session::new(1);
        assert_eq!(s.load(&huge.encode()), Err(LoadFailure::Mismatch));
        // Flip the campaign side in an Order save: the planet hash still matches, the campaign does not.
        let mut a = Session::new(3);
        a.campaign_start(1);
        let mut forged = a.save();
        forged.ops[0] = Op::Start(2);
        assert_eq!(s.load(&forged.encode()), Err(LoadFailure::Mismatch));
        assert!(s.load(&a.save().encode()).is_ok());
    }

    #[test]
    fn refused_casts_are_not_saved() {
        let mut a = Session::new(2);
        a.campaign_start(1);
        a.aid(6.5, 3.4);
        a.aid(6.5, 3.4);
        assert_eq!(a.aid(6.5, 3.4), 0, "out of points");
        a.cast_outbreak(6.5, 3.4);
        let casts = a
            .save()
            .ops
            .iter()
            .filter(|o| matches!(o, Op::Cast { .. }))
            .count();
        assert_eq!(casts, 2);
    }

    #[test]
    fn events_are_readable_as_text() {
        let mut s = Session::new(1);
        s.cast_outbreak(48.85, 2.35);
        let n = s.write_event(0);
        let text = String::from_utf8(s.text.clone()).unwrap();
        assert_eq!(n, text.len());
        assert!(text.starts_with("0|pandemic_started|"), "{text}");
        assert_eq!(s.write_event(10_000), 0);
        assert_eq!(s.write_city_name(6), "Lagos".len());
        assert_eq!(s.write_city_name(99), 0);
    }
}
