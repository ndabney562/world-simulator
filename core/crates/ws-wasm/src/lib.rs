//! WebAssembly boundary for the web front end (ADR 0044): commands in, snapshots out.
//!
//! The page drives one [`PlanetSimulation`] through numeric exports and reads snapshots
//! from buffers in linear memory. [`Session`] carries the logic and is tested natively; the
//! `ws_*` exports are thin wrappers.
//!
//! The board is the whole Earth's places (ADR 0050): a static table ([`Session::write_places`],
//! read once) plus a dynamic per-place block in every snapshot.
#![allow(unsafe_code)] // Only `#[unsafe(no_mangle)]` on exports; no pointer dereferences.

use std::cell::RefCell;

pub mod micro;
pub mod save;
pub mod streets;

use save::{LoadFailure, Op, Save};
use ws_exo::{
    PlanetCoupling, REFERENCE_FLYER, air_density_at_elevation_m, evaluate_flyer,
    evaluate_planet_coupling,
};
use ws_sim::SimTime;
use ws_sim::campaign::{Campaign, MAX_POINTS, Power, Side};
use ws_sim::pathogen::Pathogen;
use ws_sim::planet::{DisasterKind, PlanetIntervention, PlanetSimulation};

/// Snapshot header values, in order:
/// day, total population, total infected, total dead, world status (0..=3), global order,
/// active pandemics, active disasters, place count, flight count, event count,
/// goals completed, goals total, temperature anomaly (millidegrees C), places reached,
/// countries reached, continents reached, country count, land link count, air link count.
pub const HEADER_LEN: usize = 20;
/// Per place, in id order (id = index + 1): population, infected, dead, disaster days left,
/// flags (bits 0-2 disaster kind, 0 = none; bit 3 immune; bit 4 reached), pathogen tag
/// (0 virus, 1 bacterium, 2 fungus, 3 prion; ADR 0048).
pub const PLACE_STRIDE: usize = 6;
/// Per recent air spread (oldest first, after the places): day, from place id, to place id.
pub const FLIGHT_STRIDE: usize = 3;
/// Static per-place values from [`Session::write_places`], in id order: lat, lon, metro
/// population, country index, continent tag (0 Africa .. 6 Antarctica), climate tag.
pub const PLACE_INFO_STRIDE: usize = 6;
/// Flag bit: the place has natural immunity left.
pub const FLAG_IMMUNE: u32 = 1 << 3;
/// Flag bit: an outbreak has reached the place at some point.
pub const FLAG_REACHED: u32 = 1 << 4;
/// Outbreak length for a cast, in days (the planet tier's pandemic duration).
pub const OUTBREAK_DAYS: u32 = 120;
/// Campaign state values, in order (all 0 when no campaign runs, ADR 0045):
/// side (0 none, 1 Order, 2 Disorder), outcome (0 playing, 1 won, 2 lost), points, max points,
/// days to next point, cure permille, day limit, days played, next hazard day (Order),
/// days to eradication (Disorder, -1 when not counting down), outbreak cost, disaster cost, aid cost.
pub const CAMPAIGN_LEN: usize = 13;
/// Length of the exoplanet flyer & planet-coupling buffer written by [`Session::write_exo_eval`],
/// [`Session::set_planet_env`], and [`Session::write_planet_env`]:
/// verdict tag (0 airborne, 1 power_exceeded, 2 stall_exceeded, 3 both_exceeded),
/// `v_min_ms`, `p_req_w`, `wing_loading_nm2`, `g_clamped`, `rho_clamped`,
/// `air_spread_permille` (1000 = Earth 1.0x), `habitability_tag` (0..=3).
pub const EXO_LEN: usize = 8;
/// [`Session::campaign_cast`] refusal: no campaign is running.
pub const CAST_NO_CAMPAIGN: i32 = -4;
/// [`Session::campaign_cast`] refusal: unknown power tag.
pub const CAST_BAD_POWER: i32 = -5;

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
    /// Static place table written by [`Session::write_places`].
    places_buf: Vec<f64>,
    /// Last exoplanet Biome Flyer evaluation snapshot written by [`Session::write_exo_eval`].
    exo_buf: [f64; EXO_LEN],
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
            places_buf: Vec::new(),
            exo_buf: [0.0; EXO_LEN],
        }
    }

    /// The simulation (read-only).
    #[must_use]
    pub fn sim(&self) -> &PlanetSimulation {
        &self.sim
    }

    /// The real place nearest a tap, as `(place id, distance km)`; on open ocean the nearest coast
    /// or island place, never a far city (ADR 0050).
    #[must_use]
    pub fn nearest_place(&self, lat: f64, lon: f64) -> (u32, f64) {
        self.sim.nearest_place(lat, lon)
    }

    /// Applies a power to a place, through the campaign rules when one runs, and records it.
    /// Returns the refusal code (`-(CastError as i32)`) on failure.
    fn do_cast(&mut self, power: Power, place: u32, kind: u32) -> Result<(), i32> {
        let saved = u16::try_from(place).map_err(|_| CAST_BAD_POWER)?;
        match self.campaign.as_mut() {
            Some(c) => c
                .cast(&mut self.sim, power, place)
                .map(|_| ())
                .map_err(|e| -(e as i32))?,
            None => {
                self.sim.apply(match power {
                    Power::Outbreak => PlanetIntervention::PandemicOf {
                        origin: place,
                        duration_days: OUTBREAK_DAYS,
                        pathogen: Pathogen::from_tag(kind),
                    },
                    Power::Disaster => PlanetIntervention::Disaster {
                        place,
                        kind: DisasterKind::from_tag(kind),
                    },
                    Power::Aid => PlanetIntervention::GlobalAid { target: place },
                });
            }
        }
        save::push(
            &mut self.log,
            Op::Cast {
                power: power as u8,
                place: saved,
                kind: kind as u8,
            },
        );
        Ok(())
    }

    /// Casts an outbreak at a point; returns the place it seeds. While a campaign runs this goes
    /// through its rules and returns 0 when refused.
    pub fn cast_outbreak(&mut self, lat: f64, lon: f64) -> u32 {
        self.cast_outbreak_of(lat, lon, 0)
    }

    /// Like [`Session::cast_outbreak`] with a chosen pathogen tag (0 virus, 1 bacterium, 2 fungus,
    /// 3 prion; ADR 0048). A running campaign always casts the virus, whose numbers its balance
    /// is tuned for.
    pub fn cast_outbreak_of(&mut self, lat: f64, lon: f64, pathogen: u32) -> u32 {
        let (place, _) = self.nearest_place(lat, lon);
        // The tag rides in the cast's `kind` slot (saved with it); a campaign always casts the virus.
        let pathogen = if self.campaign.is_some() { 0 } else { pathogen };
        self.do_cast(Power::Outbreak, place, pathogen)
            .map_or(0, |()| place)
    }

    /// Strikes a disaster at a point (`kind` 1..=4, anything else picks by climate).
    /// While a campaign runs this goes through its rules (climate picks the kind) and returns 0
    /// when refused.
    pub fn disaster(&mut self, lat: f64, lon: f64, kind: u32) -> u32 {
        let (place, _) = self.nearest_place(lat, lon);
        let kind = if self.campaign.is_some() { 0 } else { kind };
        self.do_cast(Power::Disaster, place, kind)
            .map_or(0, |()| place)
    }

    /// Sends aid to the place nearest a point (it reaches the places around it too). While a
    /// campaign runs this goes through its rules and returns 0 when refused.
    pub fn aid(&mut self, lat: f64, lon: f64) -> u32 {
        let (place, _) = self.nearest_place(lat, lon);
        self.do_cast(Power::Aid, place, 0).map_or(0, |()| place)
    }

    /// Days of Aid still acting in `place` (micro scales, ADR 0046): [`ws_sim::micro::AID_DAYS`]
    /// after the latest `aid_stabilized` event whose reach covers that place (every place for a
    /// global one), else 0.
    #[must_use]
    pub fn aid_days(&self, place: u32) -> u32 {
        if self.sim.place(place).is_none() {
            return 0;
        }
        let Some(e) = self.sim.events().iter().rev().find(|e| {
            e.kind == "aid_stabilized"
                && (e.subject == 0
                    || u32::try_from(e.subject).is_ok_and(|c| {
                        self.sim.place(c).is_some() && self.sim.within_aid_radius(c, place)
                    }))
        }) else {
            return 0;
        };
        let today = self.sim.day();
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

    /// Starts a campaign for side tag `side` (1 Order, 2 Disorder) on the current planet,
    /// resetting custom sandbox planet physics back to Earth baseline so campaign balance holds.
    /// Returns false for an unknown side.
    pub fn campaign_start(&mut self, side: u32) -> bool {
        let Some(side) = Side::from_tag(side) else {
            return false;
        };
        if !self.sim.planet_environment().is_earth_baseline() {
            self.sim
                .set_planet_environment(ws_exo::EARTH_G, ws_exo::RHO0_KGM3);
        }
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

    /// Spends campaign points on power tag `power` (1 Outbreak, 2 Disaster, 3 Aid) at the place
    /// nearest a point. Returns the place id, or a negative refusal: `-(CastError as i32)`,
    /// [`CAST_NO_CAMPAIGN`] or [`CAST_BAD_POWER`].
    pub fn campaign_cast(&mut self, power: u32, lat: f64, lon: f64) -> i32 {
        if self.campaign.is_none() {
            return CAST_NO_CAMPAIGN;
        }
        let Some(power) = Power::from_tag(power) else {
            return CAST_BAD_POWER;
        };
        let (place, _) = self.nearest_place(lat, lon);
        match self.do_cast(power, place, 0) {
            Ok(()) => place as i32,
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

    /// Writes the static place table ([`PLACE_INFO_STRIDE`] values per place, id order) and
    /// returns it. It never changes, so the page reads it once.
    pub fn write_places(&mut self) -> &[f64] {
        let t = self.sim.table();
        let out = &mut self.places_buf;
        out.clear();
        out.reserve(t.places.len() * PLACE_INFO_STRIDE);
        for (i, p) in t.places.iter().enumerate() {
            out.extend_from_slice(&[
                p.lat_deg,
                p.lon_deg,
                p.metro as f64,
                f64::from(p.country),
                f64::from(t.continent(i)),
                f64::from(p.climate as u8),
            ]);
        }
        &self.places_buf
    }

    fn pack_coupling(&mut self, c: PlanetCoupling) -> &[f64] {
        self.exo_buf = [
            f64::from(c.flyer.verdict as u8),
            c.flyer.v_min_ms,
            c.flyer.p_req_w,
            c.flyer.wing_loading_nm2,
            c.flyer.g_clamped,
            c.flyer.rho_clamped,
            f64::from(c.air_spread_permille),
            f64::from(c.habitability as u8),
        ];
        &self.exo_buf
    }

    /// Evaluates the calibrated reference flyer and planetary coupling at `(g_earth, rho_air)`
    /// without mutating the running world simulation.
    pub fn write_exo_eval(&mut self, g_earth: f64, rho_air: f64) -> &[f64] {
        let out = evaluate_flyer(REFERENCE_FLYER, g_earth, rho_air);
        let coupling = evaluate_planet_coupling(out.g_clamped, out.rho_clamped);
        self.exo_buf = [
            f64::from(out.verdict as u8),
            out.v_min_ms,
            out.p_req_w,
            out.wing_loading_nm2,
            out.g_clamped,
            out.rho_clamped,
            f64::from(coupling.air_spread_permille),
            f64::from(coupling.habitability as u8),
        ];
        &self.exo_buf
    }

    /// Updates the running planet's gravity and sea-level air density, logs it for save/load
    /// replay, and writes the coupled [`EXO_LEN`] buffer. Ignored while an Order/Disorder campaign
    /// runs so campaign balance cannot be bypassed.
    pub fn set_planet_env(&mut self, g_earth: f64, rho_air: f64) -> &[f64] {
        if self.campaign.is_some() {
            return self.write_planet_env();
        }
        let raw = evaluate_planet_coupling(g_earth, rho_air).env;
        let g_milli = raw.g_milli();
        let rho_milli = raw.rho_milli();
        let coupling = self
            .sim
            .set_planet_environment(f64::from(g_milli) / 1_000.0, f64::from(rho_milli) / 1_000.0);
        save::push(&mut self.log, Op::SetEnv { g_milli, rho_milli });
        self.pack_coupling(coupling)
    }

    /// Writes the running planet's current environment coupling into `exo_buf`.
    pub fn write_planet_env(&mut self) -> &[f64] {
        let coupling = self.sim.planet_coupling();
        self.pack_coupling(coupling)
    }

    /// Writes the name of country index `index` as UTF-8; returns its length, or 0 when unknown.
    pub fn write_country_name(&mut self, index: u32) -> usize {
        self.text.clear();
        if let Some(c) = self.sim.table().countries.get(index as usize) {
            self.text.extend_from_slice(c.name.as_bytes());
        }
        self.text.len()
    }

    /// Writes the snapshot buffer and returns it.
    pub fn write_snapshot(&mut self) -> &[f64] {
        let s = self.sim.snapshot();
        let places = self.sim.places();
        let flights = self.sim.flights();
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
            f64::from(s.place_count),
            flights.len() as f64,
            s.event_count as f64,
            f64::from(s.goals_completed),
            f64::from(s.goals_total),
            f64::from(s.temp_anomaly_mdeg_c),
            f64::from(s.places_reached),
            f64::from(s.countries_reached),
            f64::from(s.continents_reached),
            self.sim.table().countries.len() as f64,
            f64::from(s.land_link_count),
            f64::from(s.air_link_count),
        ]);
        out.reserve(places.len() * PLACE_STRIDE + flights.len() * FLIGHT_STRIDE);
        for p in places {
            let mut flags = p.disaster.map_or(0, |k| u32::from(k as u8));
            if p.immune_days_remaining > 0 {
                flags |= FLAG_IMMUNE;
            }
            if p.reached {
                flags |= FLAG_REACHED;
            }
            out.extend_from_slice(&[
                p.population as f64,
                p.infected as f64,
                p.dead as f64,
                f64::from(p.disaster_days_remaining),
                f64::from(flags),
                f64::from(p.pathogen as u8),
            ]);
        }
        for f in flights {
            out.extend_from_slice(&[f.day as f64, f64::from(f.from), f64::from(f.to)]);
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
                Op::Cast { power, place, kind } => {
                    let power = Power::from_tag(u32::from(power)).ok_or(LoadFailure::Mismatch)?;
                    let known = fresh.sim.place(u32::from(place)).is_some();
                    if !known
                        || fresh
                            .do_cast(power, u32::from(place), u32::from(kind))
                            .is_err()
                    {
                        return Err(LoadFailure::Mismatch);
                    }
                }
                Op::SetEnv { g_milli, rho_milli } => {
                    fresh.set_planet_env(
                        f64::from(g_milli) / 1_000.0,
                        f64::from(rho_milli) / 1_000.0,
                    );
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

    /// Writes the name of place `id` as UTF-8; returns its length, or 0 for an unknown id.
    pub fn write_place_name(&mut self, id: u32) -> usize {
        self.text.clear();
        if let Some(p) = self.sim.place(id) {
            self.text.extend_from_slice(p.name.as_bytes());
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

/// Casts an outbreak at a point; returns the seeded place id.
#[unsafe(no_mangle)]
pub extern "C" fn ws_cast_outbreak(lat: f64, lon: f64) -> u32 {
    with(|s| s.cast_outbreak(lat, lon))
}

/// Casts an outbreak of pathogen `pathogen` (0 virus, 1 bacterium, 2 fungus, 3 prion) at a point;
/// returns the seeded place id.
#[unsafe(no_mangle)]
pub extern "C" fn ws_cast_outbreak_of(lat: f64, lon: f64, pathogen: u32) -> u32 {
    with(|s| s.cast_outbreak_of(lat, lon, pathogen))
}

/// Strikes a disaster at a point; returns the place id.
#[unsafe(no_mangle)]
pub extern "C" fn ws_disaster(lat: f64, lon: f64, kind: u32) -> u32 {
    with(|s| s.disaster(lat, lon, kind))
}

/// Sends aid near a point; returns the place id.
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

/// Writes the name of place `id`; returns its byte length. Read it at [`ws_text_ptr`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_place_name(id: u32) -> u32 {
    with(|s| s.write_place_name(id) as u32)
}

/// Old name of [`ws_place_name`], kept so older page code keeps working.
#[unsafe(no_mangle)]
pub extern "C" fn ws_city_name(id: u32) -> u32 {
    ws_place_name(id)
}

/// Writes the name of country index `index`; returns its byte length. Read it at
/// [`ws_text_ptr`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_country_name(index: u32) -> u32 {
    with(|s| s.write_country_name(index) as u32)
}

/// Writes the static place table; returns its length in `f64` values. Read it at
/// [`ws_places_ptr`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_places() -> u32 {
    with(|s| s.write_places().len() as u32)
}

/// Address of the place table written by the last [`ws_places`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_places_ptr() -> *const f64 {
    with(|s| s.places_buf.as_ptr())
}

/// The real place nearest a point (on open ocean the nearest coast or island place).
#[unsafe(no_mangle)]
pub extern "C" fn ws_nearest_place(lat: f64, lon: f64) -> u32 {
    with(|s| s.nearest_place(lat, lon).0)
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

/// Casts a campaign power at a point; returns the place id or a negative refusal code.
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

/// Evaluates the calibrated Biome Flyer & coupling at `(g_earth, rho_air)` without mutating
/// the running world, writing [`EXO_LEN`] `f64` values readable at [`ws_exo_ptr`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_exo_eval(g_earth: f64, rho_air: f64) -> u32 {
    with(|s| s.write_exo_eval(g_earth, rho_air).len() as u32)
}

/// Applies `(g_earth, rho_air)` to the running planet simulation and writes [`EXO_LEN`] `f64`
/// values readable at [`ws_exo_ptr`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_set_planet_env(g_earth: f64, rho_air: f64) -> u32 {
    with(|s| s.set_planet_env(g_earth, rho_air).len() as u32)
}

/// Writes the running planet simulation's current environment coupling into [`ws_exo_ptr`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_planet_env() -> u32 {
    with(|s| s.write_planet_env().len() as u32)
}

/// Barometric atmospheric density (`kg/m³`) at `elevation_m` meters above sea level.
#[unsafe(no_mangle)]
pub extern "C" fn ws_air_density_at_elev(sea_level_rho: f64, elevation_m: f64) -> f64 {
    air_density_at_elevation_m(sea_level_rho, elevation_m)
}

/// Address of the Biome Flyer evaluation buffer written by the last [`ws_exo_eval`],
/// [`ws_set_planet_env`], or [`ws_planet_env`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_exo_ptr() -> *const f64 {
    with(|s| s.exo_buf.as_ptr())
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
    fn a_tap_seeds_the_real_place_under_it() {
        let mut s = Session::new(7);
        for (lat, lon, name) in [
            (6.45, 3.39, "Lagos"),
            (-1.29, 36.82, "Nairobi"),
            (-12.05, -77.04, "Lima"),
        ] {
            let id = s.cast_outbreak(lat, lon);
            let p = s.sim().place(id).unwrap();
            assert_eq!(p.name, name);
            assert!(p.infected > 0);
        }
        // A rural tap lands on a nearby town, not on the nearest big city.
        let (id, km) = s.nearest_place(48.0, 67.0);
        assert!(km < 150.0, "{km}");
        assert_eq!(
            s.sim().table().countries[usize::from(s.sim().place(id).unwrap().country)].a3,
            "KAZ"
        );
    }

    #[test]
    fn a_tap_in_open_ocean_lands_on_the_nearest_coast_or_island() {
        let s = Session::new(7);
        // Mid-Pacific: the nearest island place (Hawaii), not a far mainland city.
        let (id, km) = s.nearest_place(5.0, -160.0);
        let p = s.sim().place(id).unwrap();
        assert!((18.0..23.0).contains(&p.lat_deg), "{}", p.name);
        assert!(km < 2_500.0);
        // Mid-Atlantic still resolves to some real place.
        let (id, km) = s.nearest_place(30.0, -45.0);
        assert!(s.sim().place(id).is_some() && km.is_finite());
    }

    #[test]
    fn the_outbreak_spreads_beyond_its_origin_over_time() {
        let mut s = Session::new(42);
        s.cast_outbreak(-1.29, 36.82);
        s.step(60);
        let hit = s
            .sim()
            .places()
            .iter()
            .filter(|p| p.infected > 0 || p.dead > 0)
            .count();
        assert!(hit > 5, "outbreak stayed in {hit} places");
    }

    #[test]
    fn snapshot_layout_matches_the_documented_strides() {
        let mut s = Session::new(3);
        s.cast_outbreak(35.66, 139.70);
        s.step(40);
        let (places, flights) = (s.sim().places().len(), s.sim().flights().len());
        assert!(flights > 0, "Tokyo is a hub: something flew in 40 days");
        let snap = s.write_snapshot().to_vec();
        assert_eq!(
            snap.len(),
            HEADER_LEN + places * PLACE_STRIDE + flights * FLIGHT_STRIDE
        );
        assert_eq!(snap[8] as usize, places);
        assert_eq!(snap[9] as usize, flights);
        let at = |i: usize, k: usize| snap[HEADER_LEN + i * PLACE_STRIDE + k];
        let infected: f64 = (0..places).map(|i| at(i, 1)).sum();
        assert_eq!(infected, snap[2]);
        let reached = (0..places)
            .filter(|&i| at(i, 4) as u32 & FLAG_REACHED != 0)
            .count();
        assert_eq!(reached as f64, snap[14]);
        assert!(snap[15] >= 1.0 && snap[16] >= 1.0);
        let tail = HEADER_LEN + places * PLACE_STRIDE;
        let f = s.sim().flights()[0];
        assert_eq!(
            &snap[tail..tail + 3],
            &[f.day as f64, f64::from(f.from), f64::from(f.to)]
        );
        // The static table lines up with the places, in id order.
        let info = s.write_places().to_vec();
        assert_eq!(info.len(), places * PLACE_INFO_STRIDE);
        let tokyo = s.nearest_place(35.66, 139.70).0 as usize - 1;
        assert!((info[tokyo * PLACE_INFO_STRIDE] - 35.66).abs() < 0.5);
        assert_eq!(info[tokyo * PLACE_INFO_STRIDE + 4], 1.0, "Asia");
        let japan = info[tokyo * PLACE_INFO_STRIDE + 3] as u32;
        s.write_country_name(japan);
        assert_eq!(s.text, b"Japan");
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
                    place: 1,
                    kind: 0,
                },
            ],
        };
        assert_eq!(a.load(&forged.encode()), Err(LoadFailure::Mismatch));
        // A cast at a place id off the board is a mismatch too.
        let off_board = Save {
            seed: 8,
            day: 0,
            hash: 0,
            campaign: 0,
            ops: vec![Op::Cast {
                power: 1,
                place: 60_000,
                kind: 0,
            }],
        };
        assert_eq!(a.load(&off_board.encode()), Err(LoadFailure::Mismatch));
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
        let paris = s.nearest_place(48.85, 2.35).0;
        assert_eq!(s.write_place_name(paris), "Paris".len());
        assert_eq!(s.write_place_name(99_999), 0);
        assert_eq!(s.write_place_name(0), 0);
    }

    #[test]
    fn exo_eval_writes_expected_buffer_and_clamps_invalid_inputs() {
        let mut s = Session::new(1);
        let earth = s.write_exo_eval(1.0, 1.225);
        assert_eq!(earth.len(), EXO_LEN);
        assert_eq!(earth[0], 0.0);
        assert!((earth[2] - 20.0).abs() < 1e-9);
        assert!((earth[1] - 7.5618).abs() < 1e-3);

        let high_g = s.write_exo_eval(2.0, 1.225);
        assert_eq!(high_g[0], 1.0);
        assert!((high_g[2] - 56.5685).abs() < 1e-3);

        let bad = s.write_exo_eval(f64::NAN, -1.0);
        assert!(bad.iter().all(|v| v.is_finite()));
        assert_eq!(bad[4], 2.0);
        assert_eq!(bad[5], 0.05);
    }

    #[test]
    fn planet_env_couples_into_sim_and_round_trips_through_save_load() {
        let mut a = Session::new(9);
        a.set_planet_env(2.0, 1.225);
        a.set_planet_env(0.38, 0.05); // consecutive SetEnv ops merge
        let env = a.write_planet_env();
        assert_eq!(env.len(), EXO_LEN);
        assert_eq!(env[6], 0.0, "Mars thin air grounds flights");
        assert_eq!(env[7], 3.0, "Mars is Hostile");

        a.cast_outbreak(-1.29, 36.82);
        a.step(40);
        assert!(a.sim().flights().is_empty(), "grounded flights stay 0");

        let bytes = a.save().encode();
        let mut b = Session::new(1);
        assert!(b.load(&bytes).is_ok());
        assert_eq!(b.sim().snapshot().state_hash, a.sim().snapshot().state_hash);
        let restored = b.write_planet_env();
        assert!((restored[4] - 0.38).abs() < 1e-6);
        assert!((restored[5] - 0.05).abs() < 1e-6);
        assert_eq!(restored[6], 0.0);

        // Order/Disorder campaigns lock planet physics to Earth baseline and refuse env mutations.
        let mut c = Session::new(9);
        c.set_planet_env(0.38, 0.05);
        assert!(c.campaign_start(1));
        assert_eq!(c.write_planet_env()[6], 1000.0);
        let ignored = c.set_planet_env(0.38, 0.05);
        assert_eq!(ignored[4], 1.0);
        assert_eq!(ignored[6], 1000.0);
    }
}
