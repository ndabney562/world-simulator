//! Living streets through the WebAssembly boundary (issue #221): the page uploads one city's
//! street graph, sends the planet's conditions for that city, steps it, and reads a flat
//! snapshot of residents and damage. Same pattern as the planet: commands in, snapshots out.

use std::cell::RefCell;

use ws_sim::streets::{StreetConditions, StreetGraph, StreetSimulation};

/// Street snapshot header values, in order: elapsed seconds, residents, outdoors, moving,
/// sick, dead, fleeing, damage count, disaster active (0/1), city id.
pub const STREET_HEADER_LEN: usize = 10;
/// Per resident: id, east m, north m, direction east, direction north, health (0 well,
/// 1 sick, 2 dead), activity code, edge from node, edge to node, fraction along the edge.
pub const RESIDENT_STRIDE: usize = 10;
/// Per damaged spot: east m, north m, radius m, disaster kind.
pub const DAMAGE_STRIDE: usize = 4;

/// One page's street simulation plus its buffers.
#[derive(Debug, Default)]
pub struct StreetSession {
    sim: Option<StreetSimulation>,
    input: Vec<i32>,
    snapshot: Vec<f64>,
    text: Vec<u8>,
}

impl StreetSession {
    /// Makes the upload buffer `len` values long and returns it.
    pub fn input(&mut self, len: usize) -> &mut [i32] {
        self.input.clear();
        self.input.resize(len, 0);
        &mut self.input
    }

    /// Builds the street of planet city `city` from the upload buffer: `node_vals` node
    /// values followed by `edge_vals` edge values. Returns whether it loaded.
    pub fn load(
        &mut self,
        city: u32,
        node_vals: usize,
        edge_vals: usize,
        seed: u64,
        residents: usize,
    ) -> bool {
        self.sim = None;
        if node_vals + edge_vals != self.input.len() {
            return false;
        }
        let (nodes, edges) = self.input.split_at(node_vals);
        self.sim = StreetGraph::from_flat(nodes, edges)
            .and_then(|g| StreetSimulation::new(city, g, residents, seed))
            .ok();
        self.input = Vec::new();
        self.sim.is_some()
    }

    /// The loaded street, if any.
    #[must_use]
    pub fn sim(&self) -> Option<&StreetSimulation> {
        self.sim.as_ref()
    }

    /// Applies the planet's conditions for this city.
    pub fn conditions(&mut self, c: StreetConditions) {
        if let Some(s) = &mut self.sim {
            s.set_conditions(c);
        }
    }

    /// Advances `ms` milliseconds (capped at one minute per call).
    pub fn step(&mut self, ms: u32) {
        if let Some(s) = &mut self.sim {
            s.step(u64::from(ms.min(60_000)));
        }
    }

    /// Writes the snapshot buffer and returns it (empty when no street is loaded).
    pub fn write_snapshot(&mut self) -> &[f64] {
        self.snapshot.clear();
        let Some(s) = &self.sim else {
            return &self.snapshot;
        };
        let c = s.counts();
        self.snapshot.extend_from_slice(&[
            s.elapsed_ms() as f64 / 1000.0,
            s.residents().len() as f64,
            f64::from(c.outdoors),
            f64::from(c.moving),
            f64::from(c.sick),
            f64::from(c.dead),
            f64::from(c.fleeing),
            s.damage().len() as f64,
            if s.disaster_active() { 1.0 } else { 0.0 },
            f64::from(s.city()),
        ]);
        for r in s.residents() {
            let (a, b, t) = r.edge(s.graph());
            self.snapshot.extend_from_slice(&[
                f64::from(r.id),
                r.east,
                r.north,
                r.dir[0],
                r.dir[1],
                f64::from(r.health as u8),
                f64::from(r.activity as u8),
                f64::from(a),
                f64::from(b),
                t,
            ]);
        }
        for d in s.damage() {
            self.snapshot
                .extend_from_slice(&[d.east, d.north, d.radius, f64::from(d.kind)]);
        }
        &self.snapshot
    }

    /// Writes resident `id`'s card as text; returns its byte length (0 when there is none).
    pub fn write_resident(&mut self, id: u32) -> usize {
        self.text.clear();
        if let Some(card) = self.sim.as_ref().and_then(|s| s.describe(id)) {
            self.text.extend_from_slice(card.as_bytes());
        }
        self.text.len()
    }
}

thread_local! {
    static STREETS: RefCell<StreetSession> = RefCell::new(StreetSession::default());
}

fn with<R>(f: impl FnOnce(&mut StreetSession) -> R) -> R {
    STREETS.with(|s| f(&mut s.borrow_mut()))
}

/// Sizes the upload buffer to `len` `i32` values and returns its address for the page to fill.
#[unsafe(no_mangle)]
pub extern "C" fn ws_streets_input(len: u32) -> *mut i32 {
    with(|s| s.input(len as usize).as_mut_ptr())
}

/// Loads the street of planet city `city` from the upload buffer; returns 1 on success, 0 if
/// the graph or resident count is invalid.
#[unsafe(no_mangle)]
pub extern "C" fn ws_streets_load(
    city: u32,
    node_vals: u32,
    edge_vals: u32,
    seed: u32,
    residents: u32,
) -> u32 {
    with(|s| {
        u32::from(s.load(
            city,
            node_vals as usize,
            edge_vals as usize,
            u64::from(seed),
            residents as usize,
        ))
    })
}

/// Sets the planet's conditions for the loaded city (shares in parts per million).
#[unsafe(no_mangle)]
pub extern "C" fn ws_streets_conditions(
    infected_ppm: u32,
    dead_ppm: u32,
    disaster_kind: u32,
    disaster_days: u32,
) {
    with(|s| {
        s.conditions(StreetConditions {
            infected_ppm,
            dead_ppm,
            disaster_kind: disaster_kind.min(4) as u8,
            disaster_days,
        });
    });
}

/// Advances the street `ms` milliseconds.
#[unsafe(no_mangle)]
pub extern "C" fn ws_streets_step(ms: u32) {
    with(|s| s.step(ms));
}

/// Writes the street snapshot; returns its length in `f64` values (0 with no street).
#[unsafe(no_mangle)]
pub extern "C" fn ws_streets_snapshot() -> u32 {
    with(|s| s.write_snapshot().len() as u32)
}

/// Address of the street snapshot buffer.
#[unsafe(no_mangle)]
pub extern "C" fn ws_streets_snapshot_ptr() -> *const f64 {
    with(|s| s.snapshot.as_ptr())
}

/// Writes resident `id`'s card; returns its byte length. Read it at [`ws_streets_text_ptr`].
#[unsafe(no_mangle)]
pub extern "C" fn ws_streets_resident(id: u32) -> u32 {
    with(|s| s.write_resident(id) as u32)
}

/// Address of the street text buffer.
#[unsafe(no_mangle)]
pub extern "C" fn ws_streets_text_ptr() -> *const u8 {
    with(|s| s.text.as_ptr())
}

/// Low 32 bits of the street state hash (0 with no street).
#[unsafe(no_mangle)]
pub extern "C" fn ws_streets_hash_lo() -> u32 {
    with(|s| s.sim().map_or(0, |x| (x.state_hash() & 0xffff_ffff) as u32))
}

/// High 32 bits of the street state hash (0 with no street).
#[unsafe(no_mangle)]
pub extern "C" fn ws_streets_hash_hi() -> u32 {
    with(|s| s.sim().map_or(0, |x| (x.state_hash() >> 32) as u32))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn square(s: &mut StreetSession) -> bool {
        // Four corners of a 100 m square.
        let nodes = [0, 0, 1000, 0, 1000, 1000, 0, 1000];
        let edges = [0, 1, 0, 1, 2, 0, 2, 3, 1, 3, 0, 1];
        let buf = s.input(nodes.len() + edges.len());
        buf[..8].copy_from_slice(&nodes);
        buf[8..].copy_from_slice(&edges);
        s.load(1, 8, 12, 5, 20)
    }

    #[test]
    fn a_loaded_street_snapshots_with_the_documented_strides() {
        let mut s = StreetSession::default();
        assert!(s.write_snapshot().is_empty(), "no street, no snapshot");
        assert!(square(&mut s));
        s.step(30_000);
        s.conditions(StreetConditions {
            infected_ppm: 250_000,
            ..Default::default()
        });
        let snap = s.write_snapshot().to_vec();
        let damage = snap[7] as usize;
        assert_eq!(
            snap.len(),
            STREET_HEADER_LEN + 20 * RESIDENT_STRIDE + damage * DAMAGE_STRIDE
        );
        assert_eq!(
            (snap[0], snap[1], snap[4], snap[9]),
            (30.0, 20.0, 10.0, 1.0)
        );
        let sick = (0..20)
            .filter(|i| snap[STREET_HEADER_LEN + i * RESIDENT_STRIDE + 5] == 1.0)
            .count();
        assert_eq!(sick, 10);
        assert!(s.write_resident(3) > 0);
        assert_eq!(s.write_resident(99), 0);
    }

    #[test]
    fn a_bad_upload_loads_nothing() {
        let mut s = StreetSession::default();
        s.input(6).copy_from_slice(&[0, 0, 10, 0, 0, 5]);
        assert!(!s.load(1, 4, 2, 1, 10), "lengths do not add up");
        s.input(7).copy_from_slice(&[0, 0, 10, 0, 0, 5, 0]);
        assert!(!s.load(1, 4, 3, 1, 10), "edge to a missing node");
        assert!(s.sim().is_none());
        assert!(square(&mut s));
        assert!(
            !s.load(1, 0, 0, 1, 10),
            "a failed load clears the old street"
        );
        assert!(s.sim().is_none());
    }

    #[test]
    fn the_bay_ridge_hash_matches_the_browser() {
        // The same scenario runs in tests/web/streets-wasm.test.cjs through the WebAssembly build.
        let doc = include_str!("../../../../web/prototype/streets/1.json");
        let array = |key: &str| -> Vec<i32> {
            let start = doc.find(&format!("\"{key}\":[")).expect(key) + key.len() + 4;
            let end = start + doc[start..].find(']').expect("array end");
            doc[start..end]
                .split(',')
                .map(|v| v.parse().expect("int"))
                .collect()
        };
        let (nodes, edges) = (array("nodes"), array("edges"));
        let mut s = StreetSession::default();
        let buf = s.input(nodes.len() + edges.len());
        buf[..nodes.len()].copy_from_slice(&nodes);
        buf[nodes.len()..].copy_from_slice(&edges);
        assert!(s.load(1, nodes.len(), edges.len(), 77, 240));
        s.step(30_000);
        s.conditions(StreetConditions {
            infected_ppm: 40_000,
            dead_ppm: 2_000,
            disaster_kind: 1,
            disaster_days: 3,
        });
        s.step(20_000);
        assert_eq!(s.sim().unwrap().state_hash(), 13_661_099_010_801_473_040);
    }
}
