//! Micro scales (issue #227, ADR 0046): the virus inside one living-streets resident.
//!
//! Below the street the zoom goes into a person, then their tissue, one cell and the virus.
//! This module is the sim behind that view: the virions around one host cell and the
//! antibodies that hunt them, in micrometres around the cell's centre. What it shows follows
//! the street and the planet:
//!
//! - the host's health from the street sim: a healthy host carries a few free virions, a sick
//!   one many that bind to the cell, a dead one keeps them grey and still;
//! - the city's infected share, through the ADR 0043 count rule [`visible_virus_count`];
//! - Aid reaching the city (the planet's `aid_stabilized` event): antibodies swarm and
//!   neutralise virions until only a healthy host's few are left.
//!
//! Determinism: integer time (fixed [`SUBSTEP_MS`] substeps), counter-based draws keyed by the
//! seed and resident, and only `+ - * /` and `sqrt` on floats, so the same seed and commands
//! give the same state hash natively and in WebAssembly (as in [`crate::streets`]).

use ws_rng::{Purpose, Stream, unit_f64};

use crate::pathogen::Pathogen;
use crate::streets::Health;

/// Length of one movement substep in milliseconds.
pub const SUBSTEP_MS: u64 = 100;
/// Radius of the host cell, micrometres (a 20 µm human cell).
pub const CELL_R_UM: f64 = 10.0;
/// Radius of a virion, micrometres (a 120 nm coronavirus-sized particle).
pub const VIRION_R_UM: f64 = 0.06;
/// Outer edge of the space the sim covers, micrometres from the cell's centre.
pub const SHELL_R_UM: f64 = 40.0;
/// Fewest virions ever shown (ADR 0043).
pub const MIN_VIRIONS: usize = 4;
/// Most virions ever shown (ADR 0043).
pub const MAX_VIRIONS: usize = 36;
/// Most antibodies at once (while Aid is acting).
pub const MAX_ANTIBODIES: usize = 24;
/// Antibodies the body raises by itself when it holds more virions than it should.
pub const NATURAL_ANTIBODIES: usize = 6;
/// How long a neutralised virion stays on screen before it is gone, milliseconds.
pub const NEUTRALISE_MS: u64 = 2_000;
/// Days that Aid keeps acting in a city after it arrives.
pub const AID_DAYS: u64 = 20;
/// A virion closer than this to an antibody is neutralised, micrometres.
pub const CATCH_UM: f64 = 0.4;

const P_MICRO: Purpose = Purpose::new("ws-sim/micro");
const P_PICK: Purpose = Purpose::new("ws-sim/micro-host");

/// A plausible resident for a place without a living street (ADR 0048).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Host {
    /// Resident number, `1..=900_000`; keys the micro sim's draws. Odd numbers are women, even
    /// numbers men (the street sim's rule for names), so the page can draw the right figure.
    pub resident: u32,
    /// Their health, drawn from the city's dead and infected shares.
    pub health: Health,
}

/// Picks a plausible resident of the nearest city, deterministically from `seed` and `key`
/// (the city and which pick this is): dead with the city's dead share, sick with its infected
/// share, otherwise well. Shares are parts per million.
#[must_use]
pub fn pick_host(seed: u64, key: u64, infected_ppm: u32, dead_ppm: u32) -> Host {
    let st = Stream::new(seed, P_PICK, &[key]);
    let resident = 1 + (unit_f64(st.draw(1)) * 899_999.0) as u32;
    let u = unit_f64(st.draw(2)) * 1e6;
    let dead = f64::from(dead_ppm.min(1_000_000));
    let sick = f64::from(infected_ppm.min(1_000_000));
    let health = if u < dead {
        Health::Dead
    } else if u < dead + sick {
        Health::Sick
    } else {
        Health::Well
    };
    Host { resident, health }
}

/// ADR 0043's count rule: how many virions a city's infected share `p` (0..1) shows,
/// `clamp(4 + round(32 * sqrt(clamp01(p * 20))), 4, 36)`: 4 with no outbreak, 36 from 5%.
#[must_use]
pub fn visible_virus_count(p: f64) -> usize {
    let x = (p * 20.0).clamp(0.0, 1.0);
    let n = 4.0 + (32.0 * x.sqrt()).round();
    (n as usize).clamp(MIN_VIRIONS, MAX_VIRIONS)
}

/// The number of virions the host should carry: a healthy host only a few (4 to 8, more as the
/// city around them gets sicker), a sick host many (20 to 36 by the ADR 0043 rule). A dead
/// host keeps whatever it had, so this is only asked for the living.
#[must_use]
pub fn target_virions(health: Health, infected_ppm: u32) -> usize {
    let p = f64::from(infected_ppm.min(1_000_000)) / 1e6;
    match health {
        Health::Sick | Health::Dead => visible_virus_count(p).max(20),
        Health::Well => MIN_VIRIONS + (4.0 * (p * 20.0).clamp(0.0, 1.0).sqrt()).round() as usize,
    }
}

/// What the street and planet say about the host.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MicroConditions {
    /// The host's health from the street sim.
    pub health: Health,
    /// The city's infected share, parts per million.
    pub infected_ppm: u32,
    /// Days of Aid left in the city (0 when none is acting).
    pub aid_days: u32,
}

impl Default for MicroConditions {
    fn default() -> Self {
        Self {
            health: Health::Well,
            infected_ppm: 0,
            aid_days: 0,
        }
    }
}

/// A virion's state.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VirionState {
    /// Drifting in the fluid around the cell.
    Free = 0,
    /// Bound to the cell membrane (a sick host's virions get in).
    Bound = 1,
    /// Caught by an antibody: still, fading out.
    Neutralised = 2,
}

/// One virion, positions in micrometres from the cell's centre.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Virion {
    /// Position, micrometres.
    pub pos: [f64; 3],
    /// Velocity, micrometres per second.
    pub vel: [f64; 3],
    /// State.
    pub state: VirionState,
    /// Milliseconds since it was neutralised (0 otherwise).
    pub fade_ms: u64,
    /// An antibody is already on its way to it.
    pub hunted: bool,
}

/// One antibody.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Antibody {
    /// Position, micrometres.
    pub pos: [f64; 3],
    /// Velocity, micrometres per second.
    pub vel: [f64; 3],
    /// Index of the virion it hunts.
    pub target: Option<usize>,
}

/// Counts the view reads.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct MicroCounts {
    /// Virions not yet neutralised.
    pub live: u32,
    /// Of those, bound to the cell.
    pub bound: u32,
    /// Virions fading after an antibody caught them.
    pub neutralising: u32,
    /// Antibodies.
    pub antibodies: u32,
    /// Virions neutralised since the view opened.
    pub neutralised_total: u32,
}

/// The micro sim of one host.
#[derive(Debug, Clone)]
pub struct MicroSimulation {
    resident: u32,
    stream: Stream,
    draws: u64,
    cond: MicroConditions,
    pathogen: Pathogen,
    elapsed_ms: u64,
    pending_ms: u64,
    spawn_ms: u64,
    virions: Vec<Virion>,
    antibodies: Vec<Antibody>,
    neutralised_total: u32,
}

fn len(v: [f64; 3]) -> f64 {
    (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt()
}
fn scale(v: [f64; 3], k: f64) -> [f64; 3] {
    [v[0] * k, v[1] * k, v[2] * k]
}
fn add(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
fn sub(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn limit(v: [f64; 3], max: f64) -> [f64; 3] {
    let l = len(v);
    if l > max && l > 0.0 {
        scale(v, max / l)
    } else {
        v
    }
}

impl MicroSimulation {
    /// The micro sim of street resident `resident`, filled at once with the virions its
    /// conditions call for (so the view never opens empty).
    #[must_use]
    pub fn new(resident: u32, seed: u64, cond: MicroConditions) -> Self {
        Self::with_pathogen(resident, seed, cond, Pathogen::Virus)
    }

    /// Like [`MicroSimulation::new`] for a chosen [`Pathogen`] (ADR 0048): its particles differ in
    /// size, number and speed. The virus is exactly [`MicroSimulation::new`].
    #[must_use]
    pub fn with_pathogen(
        resident: u32,
        seed: u64,
        cond: MicroConditions,
        pathogen: Pathogen,
    ) -> Self {
        let mut s = Self {
            pathogen,
            resident,
            stream: Stream::new(seed, P_MICRO, &[u64::from(resident)]),
            draws: 0,
            cond,
            elapsed_ms: 0,
            pending_ms: 0,
            spawn_ms: 0,
            virions: Vec::with_capacity(MAX_VIRIONS),
            antibodies: Vec::with_capacity(MAX_ANTIBODIES),
            neutralised_total: 0,
        };
        let n = s.scaled(target_virions(cond.health, cond.infected_ppm));
        for k in 0..n {
            let r = CELL_R_UM + 2.0 + s.unit() * (SHELL_R_UM - CELL_R_UM - 4.0);
            let dir = s.direction();
            let mut v = s.virion(scale(dir, r));
            // A sick (or dead) host already has half of them on the cell.
            if cond.health != Health::Well && k % 2 == 0 {
                v.pos = scale(dir, CELL_R_UM + s.radius());
                v.vel = [0.0; 3];
                v.state = VirionState::Bound;
            }
            s.virions.push(v);
        }
        s
    }

    fn unit(&mut self) -> f64 {
        self.draws += 1;
        unit_f64(self.stream.draw(self.draws))
    }
    /// A random unit vector (a point in the cube, kept if inside the ball, normalised).
    fn direction(&mut self) -> [f64; 3] {
        for _ in 0..16 {
            let v = [
                self.unit() * 2.0 - 1.0,
                self.unit() * 2.0 - 1.0,
                self.unit() * 2.0 - 1.0,
            ];
            let l = len(v);
            if l > 0.05 && l <= 1.0 {
                return scale(v, 1.0 / l);
            }
        }
        [0.0, 0.0, 1.0]
    }
    fn virion(&mut self, pos: [f64; 3]) -> Virion {
        let vel = scale(self.direction(), self.virion_speed() * 0.5);
        Virion {
            pos,
            vel,
            state: VirionState::Free,
            fade_ms: 0,
            hunted: false,
        }
    }
    fn virion_speed(&self) -> f64 {
        let base = if self.cond.health == Health::Sick {
            4.0
        } else {
            2.0
        };
        if self.pathogen == Pathogen::Virus {
            base
        } else {
            base * self.pathogen.speed_pct() / 100.0
        }
    }
    /// Radius of one particle of this pathogen, micrometres.
    fn radius(&self) -> f64 {
        if self.pathogen == Pathogen::Virus {
            VIRION_R_UM
        } else {
            self.pathogen.particle_radius_um()
        }
    }
    /// How close an antibody must get to neutralise a particle (the virus keeps ADR 0046's).
    fn catch_um(&self) -> f64 {
        if self.pathogen == Pathogen::Virus {
            CATCH_UM
        } else {
            CATCH_UM + self.radius()
        }
    }
    /// A virus count scaled to this pathogen (bigger particles, fewer of them; never below 3).
    fn scaled(&self, virus_count: usize) -> usize {
        if self.pathogen == Pathogen::Virus {
            virus_count
        } else {
            (virus_count * self.pathogen.count_pct() / 100).max(3)
        }
    }

    /// What this host carries.
    #[must_use]
    pub fn pathogen(&self) -> Pathogen {
        self.pathogen
    }

    /// The street resident this host is.
    #[must_use]
    pub fn resident(&self) -> u32 {
        self.resident
    }
    /// The conditions it runs under.
    #[must_use]
    pub fn conditions(&self) -> MicroConditions {
        self.cond
    }
    /// Milliseconds simulated.
    #[must_use]
    pub fn elapsed_ms(&self) -> u64 {
        self.elapsed_ms
    }
    /// The virions (neutralised ones included until they fade).
    #[must_use]
    pub fn virions(&self) -> &[Virion] {
        &self.virions
    }
    /// The antibodies.
    #[must_use]
    pub fn antibodies(&self) -> &[Antibody] {
        &self.antibodies
    }
    /// How many virions the host should carry now.
    #[must_use]
    pub fn target(&self) -> usize {
        if self.cond.health == Health::Dead {
            return self.live();
        }
        if self.cond.aid_days > 0 {
            // Aid in the city: the antibodies clear the host down to a healthy host's few.
            return self.scaled(target_virions(Health::Well, self.cond.infected_ppm));
        }
        self.scaled(target_virions(self.cond.health, self.cond.infected_ppm))
    }
    fn live(&self) -> usize {
        self.virions
            .iter()
            .filter(|v| v.state != VirionState::Neutralised)
            .count()
    }
    /// Counts for the view.
    #[must_use]
    pub fn counts(&self) -> MicroCounts {
        let mut c = MicroCounts {
            antibodies: self.antibodies.len() as u32,
            neutralised_total: self.neutralised_total,
            ..MicroCounts::default()
        };
        for v in &self.virions {
            match v.state {
                VirionState::Free => c.live += 1,
                VirionState::Bound => {
                    c.live += 1;
                    c.bound += 1;
                }
                VirionState::Neutralised => c.neutralising += 1,
            }
        }
        c
    }

    /// Applies new conditions (the street's health, the city's share, Aid).
    pub fn set_conditions(&mut self, cond: MicroConditions) {
        if self.cond.health == Health::Dead {
            // The dead stay dead (only the street's reset reopens the view).
            self.cond = MicroConditions {
                health: Health::Dead,
                ..cond
            };
            return;
        }
        if cond.health == Health::Well && self.cond.health != Health::Well {
            // Recovered: what was bound comes loose for the antibodies to clear.
            for v in &mut self.virions {
                if v.state == VirionState::Bound {
                    v.state = VirionState::Free;
                }
            }
        }
        self.cond = cond;
    }

    /// Advances `ms` milliseconds in fixed substeps (a dead host stays still).
    pub fn step(&mut self, ms: u64) {
        self.pending_ms += ms;
        while self.pending_ms >= SUBSTEP_MS {
            self.pending_ms -= SUBSTEP_MS;
            self.elapsed_ms += SUBSTEP_MS;
            if self.cond.health != Health::Dead {
                self.substep();
            }
        }
    }

    fn wanted_antibodies(&self) -> usize {
        if self.cond.aid_days > 0 {
            MAX_ANTIBODIES
        } else if self.live() > self.target() {
            NATURAL_ANTIBODIES
        } else {
            0
        }
    }

    fn substep(&mut self) {
        let dt = SUBSTEP_MS as f64 / 1000.0;
        let target = self.target();
        // New virions drift in from the edge while the host carries fewer than it should.
        self.spawn_ms += SUBSTEP_MS;
        let every = if self.cond.health == Health::Sick {
            200
        } else {
            800
        };
        if self.live() < target
            && self.virions.len() < MAX_VIRIONS + MAX_ANTIBODIES
            && self.spawn_ms >= every
        {
            self.spawn_ms = 0;
            let p = scale(self.direction(), SHELL_R_UM - 1.0);
            let mut v = self.virion(p);
            v.vel = scale(p, -self.virion_speed() * 0.5 / len(p));
            self.virions.push(v);
        }
        // Virions: a random walk, held inside the shell; a sick host's bind to the cell.
        let sick = self.cond.health == Health::Sick;
        let speed = self.virion_speed();
        for i in 0..self.virions.len() {
            match self.virions[i].state {
                VirionState::Neutralised => {
                    self.virions[i].fade_ms += SUBSTEP_MS;
                    continue;
                }
                VirionState::Bound => continue,
                VirionState::Free => {}
            }
            let kick = scale(self.direction(), speed * 0.6);
            let mut v = self.virions[i];
            let r = len(v.pos).max(1e-6);
            let inward = scale(v.pos, -1.0 / r);
            let mut acc = kick;
            if sick {
                acc = add(acc, scale(inward, speed * 0.5)); // drawn to the cell's receptors
            } else if r < CELL_R_UM + 3.0 {
                acc = add(acc, scale(inward, -speed)); // a healthy cell keeps them off
            }
            if r > SHELL_R_UM - 2.0 {
                acc = add(acc, scale(inward, speed));
            }
            v.vel = limit(add(scale(v.vel, 0.85), scale(acc, dt * 3.0)), speed);
            v.pos = add(v.pos, scale(v.vel, dt));
            let r = len(v.pos).max(1e-6);
            let rad = self.radius();
            if r <= CELL_R_UM + rad {
                v.pos = scale(v.pos, (CELL_R_UM + rad) / r);
                if sick {
                    v.state = VirionState::Bound;
                    v.vel = [0.0; 3];
                } else {
                    v.vel = scale(v.pos, speed * 0.5 / r);
                }
            }
            self.virions[i] = v;
        }
        self.drop_faded();
        self.hunt(dt, target);
    }

    /// Removes fully faded virions and moves each antibody's target index with its virion, so a
    /// target keeps meaning the same particle (a target that faded away is cleared).
    fn drop_faded(&mut self) {
        let mut new_index = vec![None; self.virions.len()];
        let mut kept = 0;
        for (i, v) in self.virions.iter().enumerate() {
            if v.fade_ms < NEUTRALISE_MS {
                new_index[i] = Some(kept);
                kept += 1;
            }
        }
        if kept == self.virions.len() {
            return;
        }
        for a in &mut self.antibodies {
            a.target = a.target.and_then(|i| new_index.get(i).copied().flatten());
        }
        self.virions.retain(|v| v.fade_ms < NEUTRALISE_MS);
    }

    fn hunt(&mut self, dt: f64, target: usize) {
        let wanted = self.wanted_antibodies();
        if self.antibodies.len() < wanted {
            let p = scale(self.direction(), SHELL_R_UM - 1.0);
            self.antibodies.push(Antibody {
                pos: p,
                vel: [0.0; 3],
                target: None,
            });
        }
        // Idle antibodies leave once they are no longer wanted.
        while self.antibodies.len() > wanted {
            match self.antibodies.iter().rposition(|a| a.target.is_none()) {
                Some(i) => {
                    self.antibodies.remove(i);
                }
                None => break,
            }
        }
        for v in &mut self.virions {
            v.hunted = false;
        }
        let speed = if self.cond.aid_days > 0 { 8.0 } else { 4.0 };
        for a in 0..self.antibodies.len() {
            // Keep the target while it lives; else take the nearest unhunted live virion, but only
            // while the host holds more than it should.
            let mut t = self.antibodies[a].target.filter(|&i| {
                i < self.virions.len() && self.virions[i].state != VirionState::Neutralised
            });
            let live = self.live();
            let hunted = self.virions.iter().filter(|v| v.hunted).count();
            if t.is_none() && live > target + hunted {
                let p = self.antibodies[a].pos;
                t = self
                    .virions
                    .iter()
                    .enumerate()
                    .filter(|(_, v)| v.state != VirionState::Neutralised && !v.hunted)
                    .map(|(i, v)| (i, len(sub(v.pos, p))))
                    .min_by(|x, y| x.1.total_cmp(&y.1).then(x.0.cmp(&y.0)))
                    .map(|(i, _)| i);
            }
            if let Some(i) = t {
                self.virions[i].hunted = true;
            }
            let kick = scale(self.direction(), speed * 0.4);
            let mut ab = self.antibodies[a];
            ab.target = t;
            let steer = match t {
                Some(i) => {
                    let d = sub(self.virions[i].pos, ab.pos);
                    scale(d, speed / len(d).max(1e-6))
                }
                None => {
                    // Patrol around the cell.
                    let r = len(ab.pos).max(1e-6);
                    let k = if r > SHELL_R_UM * 0.7 {
                        -1.0
                    } else if r < CELL_R_UM + 4.0 {
                        1.0
                    } else {
                        0.0
                    };
                    add(kick, scale(ab.pos, k * speed * 0.5 / r))
                }
            };
            ab.vel = limit(add(scale(ab.vel, 0.6), scale(steer, 0.4)), speed);
            ab.pos = add(ab.pos, scale(ab.vel, dt));
            let r = len(ab.pos).max(1e-6);
            if r < CELL_R_UM + 0.3 {
                ab.pos = scale(ab.pos, (CELL_R_UM + 0.3) / r);
            }
            if let Some(i) = t
                && len(sub(self.virions[i].pos, ab.pos)) < self.catch_um()
            {
                let v = &mut self.virions[i];
                v.state = VirionState::Neutralised;
                v.vel = [0.0; 3];
                v.fade_ms = 0;
                ab.pos = v.pos;
                ab.target = None;
                self.neutralised_total += 1;
            }
            self.antibodies[a] = ab;
        }
    }

    /// Deterministic 64-bit FNV-1a digest of the micro state (positions to 0.1 nm).
    #[must_use]
    pub fn state_hash(&self) -> u64 {
        let mut h: u64 = 0xcbf2_9ce4_8422_2325;
        let mut put = |v: u64| {
            for b in v.to_le_bytes() {
                h ^= u64::from(b);
                h = h.wrapping_mul(0x0000_0100_0000_01b3);
            }
        };
        let q = |x: f64| (x * 10_000.0).round() as i64 as u64;
        put(u64::from(self.resident));
        put(self.elapsed_ms);
        put(self.draws);
        put(u64::from(self.neutralised_total));
        if self.pathogen != Pathogen::Virus {
            put(u64::from(self.pathogen as u8));
        }
        for v in &self.virions {
            put(v.state as u64);
            put(v.fade_ms);
            for x in v.pos {
                put(q(x));
            }
        }
        for a in &self.antibodies {
            put(a.target.map_or(u64::MAX, |i| i as u64));
            for x in a.pos {
                put(q(x));
            }
        }
        h
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cond(health: Health, infected_ppm: u32, aid_days: u32) -> MicroConditions {
        MicroConditions {
            health,
            infected_ppm,
            aid_days,
        }
    }

    #[test]
    fn the_count_rule_matches_adr_0043() {
        assert_eq!(visible_virus_count(0.0), 4);
        assert_eq!(visible_virus_count(0.05), 36);
        assert_eq!(visible_virus_count(0.5), 36);
        assert_eq!(visible_virus_count(-1.0), 4);
        // p = 1%: 4 + round(32 * sqrt(0.2)) = 4 + 14.
        assert_eq!(visible_virus_count(0.01), 18);
    }

    #[test]
    fn healthy_hosts_carry_a_few_and_sick_ones_many() {
        assert_eq!(target_virions(Health::Well, 0), 4);
        assert_eq!(target_virions(Health::Well, 1_000_000), 8);
        assert_eq!(target_virions(Health::Sick, 0), 20);
        assert_eq!(target_virions(Health::Sick, 50_000), 36);
        let well = MicroSimulation::new(1, 9, cond(Health::Well, 0, 0));
        let sick = MicroSimulation::new(1, 9, cond(Health::Sick, 50_000, 0));
        assert_eq!(well.counts().live, 4);
        assert_eq!(well.counts().bound, 0);
        assert_eq!(sick.counts().live, 36);
        assert!(sick.counts().bound >= 18);
    }

    #[test]
    fn a_sick_hosts_virions_bind_to_the_cell_and_a_healthy_hosts_do_not() {
        let mut sick = MicroSimulation::new(2, 9, cond(Health::Sick, 50_000, 0));
        let mut well = MicroSimulation::new(2, 9, cond(Health::Well, 10_000, 0));
        let bound0 = sick.counts().bound;
        sick.step(30_000);
        well.step(30_000);
        assert!(sick.counts().bound > bound0, "more bind over time");
        assert_eq!(well.counts().bound, 0);
        for v in well.virions() {
            let r = len(v.pos);
            assert!(
                r > CELL_R_UM && r < SHELL_R_UM + 1.0,
                "kept in the shell: {r}"
            );
        }
    }

    #[test]
    fn the_dead_are_still() {
        let mut s = MicroSimulation::new(3, 9, cond(Health::Sick, 50_000, 0));
        s.set_conditions(cond(Health::Dead, 50_000, 0));
        let before = s.virions().to_vec();
        let h = s.state_hash();
        s.step(10_000);
        assert_eq!(s.virions(), &before[..], "nothing moves");
        assert_ne!(s.state_hash(), h, "time still passes");
        s.set_conditions(cond(Health::Well, 0, 20));
        assert_eq!(s.conditions().health, Health::Dead, "the dead stay dead");
        s.step(10_000);
        assert!(s.antibodies().is_empty());
    }

    #[test]
    fn aid_sends_antibodies_that_clear_the_virions() {
        let mut s = MicroSimulation::new(4, 9, cond(Health::Sick, 50_000, 0));
        s.step(5_000);
        assert!(
            s.antibodies().is_empty(),
            "no antibodies while the sick host holds what it should"
        );
        // Aid: the street heals the host and the planet reports Aid in the city.
        s.set_conditions(cond(Health::Well, 0, AID_DAYS as u32));
        s.step(3_000);
        assert_eq!(s.antibodies().len(), 24, "antibodies swarm");
        s.step(60_000);
        let c = s.counts();
        assert_eq!(c.live, 4, "cleared to a healthy host's few: {c:?}");
        assert!(c.neutralised_total >= 30, "{c:?}");
        // Aid over: the antibodies leave.
        s.set_conditions(cond(Health::Well, 0, 0));
        s.step(20_000);
        assert!(s.antibodies().is_empty());
    }

    #[test]
    fn aid_acts_while_the_host_is_still_sick() {
        let mut s = MicroSimulation::new(4, 9, cond(Health::Sick, 50_000, 0));
        s.step(5_000);
        let before = s.counts().live;
        // Aid reaches the city before the street has healed the host.
        s.set_conditions(cond(Health::Sick, 50_000, AID_DAYS as u32));
        s.step(5_000);
        let c = s.counts();
        assert!(
            c.neutralised_total > 0,
            "antibodies neutralise at once: {c:?}"
        );
        assert!(c.live < before, "{before} -> {c:?}");
        s.step(60_000);
        assert_eq!(
            s.counts().live as usize,
            target_virions(Health::Well, 50_000),
            "cleared to a healthy host's few"
        );
    }

    #[test]
    fn removing_a_faded_virion_keeps_antibody_targets_on_the_same_virion() {
        let mut s = MicroSimulation::new(6, 9, cond(Health::Sick, 50_000, AID_DAYS as u32));
        s.step(3_000);
        assert!(
            s.virions.len() >= 3 && !s.antibodies.is_empty(),
            "{:?}",
            s.counts()
        );
        // Virion 0 finishes fading this substep; antibody 0 hunts virion 1, whose index shifts.
        s.virions[0].state = VirionState::Neutralised;
        s.virions[0].fade_ms = NEUTRALISE_MS - SUBSTEP_MS;
        s.virions[1].state = VirionState::Free;
        s.virions[1].fade_ms = 0;
        s.virions[1].pos = [0.0, 0.0, 30.0];
        s.virions[2].pos = [0.0, 0.0, -30.0];
        s.antibodies[0].target = Some(1);
        s.antibodies[0].pos = [0.0, 30.0, 0.0];
        let was = s.virions[1].pos;
        s.step(SUBSTEP_MS);
        let t = s.antibodies[0].target.expect("still hunting");
        let moved = len(sub(s.virions[t].pos, was));
        assert!(moved < 1.0, "target jumped to another virion ({moved} um)");
    }

    #[test]
    fn a_recovering_host_clears_its_virions_without_aid() {
        let mut s = MicroSimulation::new(5, 9, cond(Health::Sick, 50_000, 0));
        s.set_conditions(cond(Health::Well, 0, 0));
        assert_eq!(s.counts().bound, 0, "what was bound comes loose");
        s.step(1_000);
        assert_eq!(s.antibodies().len(), NATURAL_ANTIBODIES);
        s.step(240_000);
        assert_eq!(s.counts().live, 4);
    }

    #[test]
    fn the_same_seed_gives_the_same_state() {
        let run = || {
            let mut s = MicroSimulation::new(7, 77, cond(Health::Sick, 40_000, 0));
            s.step(12_345);
            s.set_conditions(cond(Health::Well, 0, 5));
            s.step(9_000);
            s.state_hash()
        };
        assert_eq!(run(), run());
        let other = MicroSimulation::new(8, 77, cond(Health::Sick, 40_000, 0));
        assert_ne!(
            other.state_hash(),
            MicroSimulation::new(7, 77, cond(Health::Sick, 40_000, 0)).state_hash()
        );
    }

    #[test]
    fn a_picked_host_follows_the_citys_shares() {
        let count = |inf, dead| {
            let mut c = (0, 0, 0);
            for key in 0..600 {
                match pick_host(5, key, inf, dead).health {
                    Health::Well => c.0 += 1,
                    Health::Sick => c.1 += 1,
                    Health::Dead => c.2 += 1,
                }
            }
            c
        };
        assert_eq!(count(0, 0), (600, 0, 0), "a clean city has only well hosts");
        assert_eq!(count(1_000_000, 0).1, 600, "an all-sick city");
        let (well, sick, dead) = count(300_000, 100_000);
        assert!((350..=470).contains(&well), "well {well}");
        assert!((120..=240).contains(&sick), "sick {sick}");
        assert!((30..=90).contains(&dead), "dead {dead}");
    }

    #[test]
    fn picking_a_host_is_deterministic_and_varies() {
        assert_eq!(pick_host(5, 7, 50_000, 0), pick_host(5, 7, 50_000, 0));
        assert_ne!(pick_host(5, 7, 50_000, 0), pick_host(5, 8, 50_000, 0));
        assert_ne!(pick_host(5, 7, 50_000, 0), pick_host(6, 7, 50_000, 0));
        let h = pick_host(9, 3, 0, 0);
        assert!((1..=900_000).contains(&h.resident));
    }

    #[test]
    fn the_virus_is_the_default_pathogen() {
        let c = cond(Health::Sick, 40_000, 0);
        let a = MicroSimulation::new(7, 77, c);
        let b = MicroSimulation::with_pathogen(7, 77, c, Pathogen::Virus);
        assert_eq!(a.state_hash(), b.state_hash());
        assert_eq!(a.pathogen(), Pathogen::Virus);
    }

    #[test]
    fn each_pathogen_carries_its_own_number_of_particles() {
        let c = cond(Health::Sick, 50_000, 0);
        let live = |p| MicroSimulation::with_pathogen(2, 9, c, p).counts().live;
        let (virus, bact, fungus, prion) = (
            live(Pathogen::Virus),
            live(Pathogen::Bacterium),
            live(Pathogen::Fungus),
            live(Pathogen::Prion),
        );
        assert_eq!(virus, 36);
        assert!(bact < virus && fungus < bact, "{virus} {bact} {fungus}");
        assert_eq!(prion, virus);
    }

    #[test]
    fn pathogens_run_deterministically_and_differ() {
        let run = |p| {
            let mut s = MicroSimulation::with_pathogen(3, 11, cond(Health::Sick, 40_000, 0), p);
            s.step(8_000);
            s.set_conditions(cond(Health::Well, 0, 5));
            s.step(8_000);
            s.state_hash()
        };
        let hashes: Vec<u64> = crate::pathogen::ALL.iter().map(|&p| run(p)).collect();
        for (i, p) in crate::pathogen::ALL.iter().enumerate() {
            assert_eq!(hashes[i], run(*p), "{p:?} is deterministic");
            for h in &hashes[i + 1..] {
                assert_ne!(hashes[i], *h);
            }
        }
    }

    #[test]
    fn a_bacterium_sits_on_the_cell_at_its_own_radius() {
        let mut s = MicroSimulation::with_pathogen(
            4,
            9,
            cond(Health::Sick, 50_000, 0),
            Pathogen::Bacterium,
        );
        s.step(20_000);
        let bound: Vec<_> = s
            .virions()
            .iter()
            .filter(|v| v.state == VirionState::Bound)
            .collect();
        assert!(!bound.is_empty());
        for v in bound {
            let r = len(v.pos);
            assert!(
                r >= CELL_R_UM + Pathogen::Bacterium.particle_radius_um() - 1e-9,
                "{r}"
            );
        }
    }
}
