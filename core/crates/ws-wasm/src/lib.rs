//! WebAssembly boundary for the web front end (ADR 0044): commands in, snapshots out.
//!
//! The page drives one [`PlanetSimulation`] through numeric exports and reads snapshots
//! from buffers in linear memory. The pure helpers ([`nearest_city`], [`Session`]) carry
//! the logic and are tested natively; the `ws_*` exports are thin wrappers.
#![allow(unsafe_code)] // Only `#[unsafe(no_mangle)]` on exports; no pointer dereferences.

use std::cell::RefCell;

pub mod streets;

use ws_sim::SimTime;
use ws_sim::planet::{DisasterKind, PlanetIntervention, PlanetSimulation};

/// Snapshot header values, in order:
/// day, total population, total infected, total dead, world status (0..=3), global order,
/// active pandemics, active disasters, city count, corridor count, event count,
/// goals completed, goals total, temperature anomaly (millidegrees C).
pub const HEADER_LEN: usize = 14;
/// Per city: id, lat, lon, population, infected, dead, disaster days left,
/// disaster kind (0 = none), order score, immune days left.
pub const CITY_STRIDE: usize = 10;
/// Per corridor: from city id, to city id, daily trade index, carrying (1 when exactly one
/// end is infected, so the outbreak can cross it).
pub const CORRIDOR_STRIDE: usize = 4;
/// Outbreak length for a cast, in days (the planet tier's pandemic duration).
pub const OUTBREAK_DAYS: u32 = 120;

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
    sim: PlanetSimulation,
    snapshot: Vec<f64>,
    text: Vec<u8>,
}

impl Session {
    /// A fresh planet from `seed`.
    #[must_use]
    pub fn new(seed: u64) -> Self {
        Self {
            sim: PlanetSimulation::new(seed, SimTime::EPOCH),
            snapshot: Vec::new(),
            text: Vec::new(),
        }
    }

    /// The simulation (read-only).
    #[must_use]
    pub fn sim(&self) -> &PlanetSimulation {
        &self.sim
    }

    /// Casts an outbreak at a point; returns the city it seeds.
    pub fn cast_outbreak(&mut self, lat: f64, lon: f64) -> u32 {
        let (city, _) = nearest_city(&self.sim, lat, lon);
        self.sim.apply(PlanetIntervention::Pandemic {
            origin_city: city,
            duration_days: OUTBREAK_DAYS,
        });
        city
    }

    /// Strikes a disaster at a point (`kind` 1..=4, anything else picks by climate).
    pub fn disaster(&mut self, lat: f64, lon: f64, kind: u32) -> u32 {
        let (city, _) = nearest_city(&self.sim, lat, lon);
        self.sim.apply(PlanetIntervention::Disaster {
            city,
            kind: DisasterKind::from_tag(kind),
        });
        city
    }

    /// Sends aid to the city nearest a point.
    pub fn aid(&mut self, lat: f64, lon: f64) -> u32 {
        let (city, _) = nearest_city(&self.sim, lat, lon);
        self.sim
            .apply(PlanetIntervention::GlobalAid { target_city: city });
        city
    }

    /// Advances `days` simulated days (capped at 3650 per call).
    pub fn step(&mut self, days: u32) {
        self.sim.step_days(days.min(3_650));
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

fn with<R>(f: impl FnOnce(&mut Session) -> R) -> R {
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
