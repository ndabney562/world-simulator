//! Micro scales through the WebAssembly boundary (issue #227, ADR 0046): the page opens the
//! micro sim for one street resident, sends that resident's health and the city's infected
//! share each time they change (Aid comes from the planet's own event log), steps it, and reads
//! a flat snapshot of virions and antibodies. Commands in, snapshots out.

use std::cell::RefCell;

use ws_sim::micro::{MicroConditions, MicroSimulation, pick_host};
use ws_sim::pathogen::Pathogen;
use ws_sim::streets::Health;

/// Micro snapshot header values, in order: resident, health (0 well, 1 sick, 2 dead), live
/// virions, bound virions, neutralising virions, antibodies, Aid days left, target virion count,
/// elapsed seconds, virions neutralised since it opened, pathogen tag (0 virus, 1 bacterium,
/// 2 fungus, 3 prion).
pub const MICRO_HEADER_LEN: usize = 11;
/// Per virion: x, y, z (micrometres from the cell's centre), state (0 free, 1 bound,
/// 2 neutralised), fade (0..1 once neutralised).
pub const VIRION_STRIDE: usize = 5;
/// Per antibody: x, y, z (micrometres), hunting (0/1).
pub const ANTIBODY_STRIDE: usize = 4;

/// One page's micro sim plus its snapshot buffer.
#[derive(Debug, Default)]
pub struct MicroSession {
    sim: Option<MicroSimulation>,
    snapshot: Vec<f64>,
}

fn health(code: u32) -> Health {
    match code {
        1 => Health::Sick,
        2 => Health::Dead,
        _ => Health::Well,
    }
}

impl MicroSession {
    /// Opens the micro sim of `resident` under the given conditions (replacing any other).
    pub fn open(&mut self, resident: u32, seed: u64, cond: MicroConditions) {
        self.open_of(resident, seed, cond, Pathogen::Virus);
    }

    /// Like [`MicroSession::open`] for a chosen pathogen (ADR 0048).
    pub fn open_of(&mut self, resident: u32, seed: u64, cond: MicroConditions, pathogen: Pathogen) {
        self.sim = Some(MicroSimulation::with_pathogen(
            resident, seed, cond, pathogen,
        ));
    }

    /// Closes it.
    pub fn close(&mut self) {
        self.sim = None;
    }

    /// The open micro sim, if any.
    #[must_use]
    pub fn sim(&self) -> Option<&MicroSimulation> {
        self.sim.as_ref()
    }

    /// Applies new conditions.
    pub fn conditions(&mut self, cond: MicroConditions) {
        if let Some(s) = &mut self.sim {
            s.set_conditions(cond);
        }
    }

    /// Advances `ms` milliseconds (capped at one minute per call).
    pub fn step(&mut self, ms: u32) {
        if let Some(s) = &mut self.sim {
            s.step(u64::from(ms.min(60_000)));
        }
    }

    /// Writes the snapshot buffer and returns it (empty when nothing is open).
    pub fn write_snapshot(&mut self) -> &[f64] {
        self.snapshot.clear();
        let Some(s) = &self.sim else {
            return &self.snapshot;
        };
        let c = s.counts();
        let cond = s.conditions();
        self.snapshot.extend_from_slice(&[
            f64::from(s.resident()),
            f64::from(cond.health as u8),
            f64::from(c.live),
            f64::from(c.bound),
            f64::from(c.neutralising),
            f64::from(c.antibodies),
            f64::from(cond.aid_days),
            s.target() as f64,
            s.elapsed_ms() as f64 / 1000.0,
            f64::from(c.neutralised_total),
            f64::from(s.pathogen() as u8),
        ]);
        for v in s.virions() {
            let fade = v.fade_ms as f64 / ws_sim::micro::NEUTRALISE_MS as f64;
            self.snapshot.extend_from_slice(&[
                v.pos[0],
                v.pos[1],
                v.pos[2],
                f64::from(v.state as u8),
                fade,
            ]);
        }
        for a in s.antibodies() {
            let hunting = if a.target.is_some() { 1.0 } else { 0.0 };
            self.snapshot
                .extend_from_slice(&[a.pos[0], a.pos[1], a.pos[2], hunting]);
        }
        &self.snapshot
    }
}

thread_local! {
    static MICRO: RefCell<MicroSession> = RefCell::new(MicroSession::default());
}

fn with<R>(f: impl FnOnce(&mut MicroSession) -> R) -> R {
    MICRO.with(|s| f(&mut s.borrow_mut()))
}

fn conditions(health_code: u32, infected_ppm: u32, city: u32) -> MicroConditions {
    MicroConditions {
        health: health(health_code),
        infected_ppm: infected_ppm.min(1_000_000),
        aid_days: crate::with(|s| s.aid_days(city)),
    }
}

/// Opens the micro sim of street resident `resident` (health 0 well, 1 sick, 2 dead; the city's
/// infected share in parts per million; the planet city id, for Aid).
#[unsafe(no_mangle)]
pub extern "C" fn ws_micro_open(
    resident: u32,
    seed: u32,
    health_code: u32,
    infected_ppm: u32,
    city: u32,
) {
    let cond = conditions(health_code, infected_ppm, city);
    with(|s| s.open(resident, u64::from(seed), cond));
}

/// Like [`ws_micro_open`] for a pathogen (0 virus, 1 bacterium, 2 fungus, 3 prion; ADR 0048).
#[unsafe(no_mangle)]
pub extern "C" fn ws_micro_open_of(
    resident: u32,
    seed: u32,
    health_code: u32,
    infected_ppm: u32,
    city: u32,
    pathogen: u32,
) {
    let cond = conditions(health_code, infected_ppm, city);
    with(|s| {
        s.open_of(
            resident,
            u64::from(seed),
            cond,
            Pathogen::from_tag(pathogen),
        )
    });
}

/// Picks a plausible resident for a place without living streets (ADR 0048), from the nearest
/// city's infected and dead shares (parts per million): returns `resident << 2 | health`
/// (health 0 well, 1 sick, 2 dead). `key` says which pick this is (city and count).
#[unsafe(no_mangle)]
pub extern "C" fn ws_micro_pick(seed: u32, key: u32, infected_ppm: u32, dead_ppm: u32) -> u32 {
    let h = pick_host(u64::from(seed), u64::from(key), infected_ppm, dead_ppm);
    (h.resident << 2) | h.health as u32
}

/// Closes the micro sim.
#[unsafe(no_mangle)]
pub extern "C" fn ws_micro_close() {
    with(MicroSession::close);
}

/// Sends the host's health and the city's infected share; Aid days are read from the planet.
#[unsafe(no_mangle)]
pub extern "C" fn ws_micro_conditions(health_code: u32, infected_ppm: u32, city: u32) {
    let cond = conditions(health_code, infected_ppm, city);
    with(|s| s.conditions(cond));
}

/// Advances the micro sim `ms` milliseconds.
#[unsafe(no_mangle)]
pub extern "C" fn ws_micro_step(ms: u32) {
    with(|s| s.step(ms));
}

/// Writes the micro snapshot; returns its length in `f64` values (0 when nothing is open).
#[unsafe(no_mangle)]
pub extern "C" fn ws_micro_snapshot() -> u32 {
    with(|s| s.write_snapshot().len() as u32)
}

/// Address of the micro snapshot buffer.
#[unsafe(no_mangle)]
pub extern "C" fn ws_micro_snapshot_ptr() -> *const f64 {
    with(|s| s.snapshot.as_ptr())
}

/// Low 32 bits of the micro state hash (0 when nothing is open).
#[unsafe(no_mangle)]
pub extern "C" fn ws_micro_hash_lo() -> u32 {
    with(|s| s.sim().map_or(0, |x| (x.state_hash() & 0xffff_ffff) as u32))
}

/// High 32 bits of the micro state hash (0 when nothing is open).
#[unsafe(no_mangle)]
pub extern "C" fn ws_micro_hash_hi() -> u32 {
    with(|s| s.sim().map_or(0, |x| (x.state_hash() >> 32) as u32))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Session;

    #[test]
    fn the_snapshot_has_the_documented_strides() {
        let mut m = MicroSession::default();
        assert!(m.write_snapshot().is_empty(), "nothing open, no snapshot");
        m.open(
            7,
            3,
            MicroConditions {
                health: Health::Sick,
                infected_ppm: 50_000,
                aid_days: 0,
            },
        );
        m.step(2_000);
        let snap = m.write_snapshot().to_vec();
        let n = snap[2] as usize + snap[4] as usize;
        let ab = snap[5] as usize;
        assert_eq!(
            snap.len(),
            MICRO_HEADER_LEN + n * VIRION_STRIDE + ab * ANTIBODY_STRIDE
        );
        assert_eq!((snap[0], snap[1], snap[7], snap[8]), (7.0, 1.0, 36.0, 2.0));
        assert_eq!(snap[10], 0.0, "the virus is tag 0");
        m.close();
        assert!(m.write_snapshot().is_empty());
        m.open_of(
            7,
            3,
            MicroConditions {
                health: Health::Sick,
                infected_ppm: 50_000,
                aid_days: 0,
            },
            Pathogen::Fungus,
        );
        assert_eq!(m.write_snapshot()[10], 2.0);
    }

    #[test]
    fn picking_a_host_packs_resident_and_health() {
        let v = ws_micro_pick(1, 4, 1_000_000, 0);
        assert_eq!(v & 3, 1, "an all-sick city picks a sick host");
        assert!(v >> 2 >= 1);
        assert_eq!(ws_micro_pick(1, 4, 0, 0) & 3, 0);
    }

    #[test]
    fn aid_days_come_from_the_planets_aid_event() {
        let mut s = Session::new(20_261_213);
        assert_eq!(s.aid_days(1), 0);
        let place = s.aid(40.63, -74.02);
        assert_eq!(s.aid_days(place), 20);
        // Aid reaches the places around the target (Philadelphia, 130 km), not across the world.
        let philly = s.nearest_place(39.95, -75.17).0;
        assert_ne!(philly, place);
        assert_eq!(s.aid_days(philly), 20, "a neighbour inside the aid radius");
        let sydney = s.nearest_place(-33.87, 151.21).0;
        assert_eq!(s.aid_days(sydney), 0, "only the places it reached");
        assert_eq!(s.aid_days(99_999), 0);
        s.step(5);
        assert_eq!(s.aid_days(place), 15);
        s.step(30);
        assert_eq!(s.aid_days(place), 0);
    }

    #[test]
    fn the_micro_hash_matches_the_browser() {
        // The same scenario runs in tests/web/micro-wasm.test.cjs through the WebAssembly build.
        let mut m = MicroSession::default();
        m.open(
            12,
            77,
            MicroConditions {
                health: Health::Sick,
                infected_ppm: 40_000,
                aid_days: 0,
            },
        );
        m.step(15_000);
        m.conditions(MicroConditions {
            health: Health::Well,
            infected_ppm: 0,
            aid_days: 20,
        });
        m.step(20_000);
        assert_eq!(
            m.sim().map(MicroSimulation::state_hash),
            Some(3_043_693_475_725_938_005)
        );
    }
}
