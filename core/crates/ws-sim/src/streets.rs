//! Living streets (issue #221, ADR 0044): residents who live, walk and react on a real street
//! graph, one modeled city at a time.
//!
//! The graph is a city's walkable street centrelines from OpenStreetMap (built by
//! `scripts/build_street_graph.py`), in metres east and north of the street area's centre.
//! Residents have a home and a workplace on that graph and walk between home, work, the shops
//! and the odd stroll along shortest paths, on the right-hand pavement. The planet tier drives
//! them through [`StreetConditions`]: an outbreak makes some of them sick, deaths leave bodies
//! in the street, and a disaster damages the blocks around an epicentre and sends everyone
//! running away from it until it is over.
//!
//! Determinism: integer time (milliseconds, fixed 200 ms substeps), counter-based draws keyed by
//! the seed and resident id, and only `+ - * /` and `sqrt` on floats (no transcendental
//! functions, whose results can differ between the native and WebAssembly maths libraries), so
//! the same seed, graph and commands give the same state hash everywhere.

mod names;

use std::cmp::Ordering;
use std::collections::BinaryHeap;
use std::num::NonZeroU64;

use ws_rng::{Purpose, Stream, below};

/// Length of one movement substep in milliseconds.
pub const SUBSTEP_MS: u64 = 200;
/// Most residents one street simulation holds.
pub const MAX_RESIDENTS: usize = 600;
/// Walking speed of a healthy resident, metres per second.
pub const WALK_MPS: f64 = 1.35;
/// Walking speed of a sick resident, metres per second.
pub const SICK_MPS: f64 = 0.7;
/// Running speed of a resident fleeing a disaster, metres per second.
pub const RUN_MPS: f64 = 3.2;
/// Distance from the street centreline to the pavement residents walk on, metres.
pub const PAVEMENT_M: f64 = 3.0;

const P_PEOPLE: Purpose = Purpose::new("ws-sim/streets/people");
const P_TRIP: Purpose = Purpose::new("ws-sim/streets/trip");
const P_SICK: Purpose = Purpose::new("ws-sim/streets/sick");
const P_DISASTER: Purpose = Purpose::new("ws-sim/streets/disaster");

/// Why a street graph or simulation could not be built.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StreetError {
    /// The node list is empty or has an odd number of values.
    BadNodes,
    /// The edge list is empty, not a multiple of three, or names a missing node.
    BadEdges,
    /// The resident count is zero or above [`MAX_RESIDENTS`].
    BadResidentCount,
}

impl core::fmt::Display for StreetError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str(match self {
            Self::BadNodes => "street graph nodes are malformed",
            Self::BadEdges => "street graph edges are malformed",
            Self::BadResidentCount => "resident count out of range",
        })
    }
}

impl std::error::Error for StreetError {}

#[derive(Debug, Clone, Copy, PartialEq)]
struct Edge {
    a: u32,
    b: u32,
    street: u32,
    len: f64,
}

/// A walkable street network in metres east and north of its centre.
#[derive(Debug, Clone, PartialEq)]
pub struct StreetGraph {
    pos: Vec<[f64; 2]>,
    edges: Vec<Edge>,
    adj: Vec<Vec<u32>>,
}

impl StreetGraph {
    /// Builds a graph from flat lists: `nodes_dm` is `[east, north, ...]` in decimetres and
    /// `edges` is `[a, b, street, ...]` (node indices and a street-name index).
    ///
    /// # Errors
    /// [`StreetError::BadNodes`] or [`StreetError::BadEdges`] when the lists are malformed.
    pub fn from_flat(nodes_dm: &[i32], edges: &[i32]) -> Result<Self, StreetError> {
        if nodes_dm.is_empty() || !nodes_dm.len().is_multiple_of(2) {
            return Err(StreetError::BadNodes);
        }
        if edges.is_empty() || !edges.len().is_multiple_of(3) {
            return Err(StreetError::BadEdges);
        }
        let pos: Vec<[f64; 2]> = nodes_dm
            .chunks_exact(2)
            .map(|p| [f64::from(p[0]) / 10.0, f64::from(p[1]) / 10.0])
            .collect();
        let n = pos.len();
        let mut adj = vec![Vec::new(); n];
        let mut out = Vec::with_capacity(edges.len() / 3);
        for e in edges.chunks_exact(3) {
            let (a, b) = (e[0], e[1]);
            let ok = |v: i32| usize::try_from(v).is_ok_and(|v| v < n);
            if !ok(a) || !ok(b) || a == b || e[2] < 0 {
                return Err(StreetError::BadEdges);
            }
            let (a, b) = (a as u32, b as u32);
            let len = dist(pos[a as usize], pos[b as usize]);
            if len <= 0.0 {
                return Err(StreetError::BadEdges);
            }
            adj[a as usize].push(out.len() as u32);
            adj[b as usize].push(out.len() as u32);
            out.push(Edge {
                a,
                b,
                street: e[2] as u32,
                len,
            });
        }
        Ok(Self {
            pos,
            edges: out,
            adj,
        })
    }

    /// Number of nodes.
    #[must_use]
    pub fn node_count(&self) -> usize {
        self.pos.len()
    }

    /// Position of node `i` in metres east and north.
    #[must_use]
    pub fn node(&self, i: u32) -> [f64; 2] {
        self.pos[i as usize]
    }

    /// The street-name index of the first street meeting node `i`.
    #[must_use]
    pub fn street_at(&self, i: u32) -> u32 {
        self.adj[i as usize]
            .first()
            .map_or(0, |&e| self.edges[e as usize].street)
    }

    /// Distance from `p` to the nearest edge, metres.
    #[must_use]
    pub fn distance_to_network(&self, p: [f64; 2]) -> f64 {
        self.edges
            .iter()
            .map(|e| segment_distance(p, self.pos[e.a as usize], self.pos[e.b as usize]))
            .fold(f64::INFINITY, f64::min)
    }

    fn edge_between(&self, a: u32, b: u32) -> Option<&Edge> {
        self.adj[a as usize]
            .iter()
            .map(|&e| &self.edges[e as usize])
            .filter(|e| (e.a == a && e.b == b) || (e.a == b && e.b == a))
            .min_by(|x, y| x.len.total_cmp(&y.len))
    }

    /// Shortest path from `from` to `to` as node indices (A*, ties broken by node index), or
    /// `None` when `to` cannot be reached.
    #[must_use]
    pub fn route(&self, from: u32, to: u32) -> Option<Vec<u32>> {
        let n = self.pos.len();
        let goal = self.pos[to as usize];
        let mut best = vec![f64::INFINITY; n];
        let mut prev = vec![u32::MAX; n];
        let mut open = BinaryHeap::new();
        best[from as usize] = 0.0;
        open.push(Open {
            f: dist(self.pos[from as usize], goal),
            node: from,
        });
        while let Some(Open { node, .. }) = open.pop() {
            if node == to {
                let mut path = vec![to];
                let mut at = to;
                while at != from {
                    at = prev[at as usize];
                    path.push(at);
                }
                path.reverse();
                return Some(path);
            }
            let g = best[node as usize];
            for &ei in &self.adj[node as usize] {
                let e = &self.edges[ei as usize];
                let next = if e.a == node { e.b } else { e.a };
                let ng = g + e.len;
                if ng < best[next as usize] {
                    best[next as usize] = ng;
                    prev[next as usize] = node;
                    open.push(Open {
                        f: ng + dist(self.pos[next as usize], goal),
                        node: next,
                    });
                }
            }
        }
        None
    }
}

#[derive(Debug, Clone, Copy)]
struct Open {
    f: f64,
    node: u32,
}
impl PartialEq for Open {
    fn eq(&self, o: &Self) -> bool {
        self.cmp(o) == Ordering::Equal
    }
}
impl Eq for Open {}
impl PartialOrd for Open {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for Open {
    // A max-heap ordered so the lowest f (then the lowest node) pops first.
    fn cmp(&self, o: &Self) -> Ordering {
        o.f.total_cmp(&self.f).then(o.node.cmp(&self.node))
    }
}

fn dist(a: [f64; 2], b: [f64; 2]) -> f64 {
    let (dx, dy) = (a[0] - b[0], a[1] - b[1]);
    (dx * dx + dy * dy).sqrt()
}

fn segment_distance(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let (vx, vy) = (b[0] - a[0], b[1] - a[1]);
    let l2 = vx * vx + vy * vy;
    let t = if l2 > 0.0 {
        (((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2).clamp(0.0, 1.0)
    } else {
        0.0
    };
    dist(p, [a[0] + vx * t, a[1] + vy * t])
}

/// A resident's health as the street shows it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Health {
    /// Healthy.
    Well = 0,
    /// Sick with the outbreak: walks slowly.
    Sick = 1,
    /// Dead: lies where they fell.
    Dead = 2,
}

/// What a resident is doing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Activity {
    /// Indoors at home.
    AtHome = 0,
    /// Walking to work, school or college.
    ToWork = 1,
    /// Indoors at work, school or college.
    AtWork = 2,
    /// Walking to the shops (to the pharmacy when sick).
    ToShops = 3,
    /// Indoors at the shops.
    Shopping = 4,
    /// Walking home.
    ToHome = 5,
    /// Out for a walk.
    Strolling = 6,
    /// Running away from a disaster.
    Fleeing = 7,
    /// Waiting out a disaster at the edge of the area.
    Sheltering = 8,
    /// Dead.
    Dead = 9,
}

impl Activity {
    /// Whether the resident is inside a building (not drawn on the street).
    #[must_use]
    pub fn indoors(self) -> bool {
        matches!(self, Self::AtHome | Self::AtWork | Self::Shopping)
    }

    /// Whether the resident is moving along a path.
    #[must_use]
    pub fn moving(self) -> bool {
        matches!(
            self,
            Self::ToWork | Self::ToShops | Self::ToHome | Self::Strolling | Self::Fleeing
        )
    }
}

/// One person living on the street graph.
#[derive(Debug, Clone, PartialEq)]
pub struct StreetResident {
    /// Stable id, `0..residents`.
    pub id: u32,
    /// Index into the city's given names.
    pub given: u16,
    /// Index into the city's family names.
    pub family: u16,
    /// Age in years.
    pub age: u8,
    /// Index into the job list (students and retirees included).
    pub job: u8,
    /// Home node.
    pub home: u32,
    /// Workplace, school or college node.
    pub work: u32,
    /// Health.
    pub health: Health,
    /// Current activity.
    pub activity: Activity,
    /// Metres east of the centre (on the pavement).
    pub east: f64,
    /// Metres north of the centre (on the pavement).
    pub north: f64,
    /// Unit walking direction (east, north).
    pub dir: [f64; 2],
    path: Vec<u32>,
    leg: usize,
    along: f64,
    dwell_ms: u64,
    trips: u64,
    sick_rank: u64,
}

impl StreetResident {
    /// The edge the resident is on as `(from node, to node, fraction along)`; a resident
    /// standing still reports its node twice.
    #[must_use]
    pub fn edge(&self, g: &StreetGraph) -> (u32, u32, f64) {
        if self.activity.moving() && self.leg + 1 < self.path.len() {
            let (a, b) = (self.path[self.leg], self.path[self.leg + 1]);
            let len = g.edge_between(a, b).map_or(1.0, |e| e.len);
            (a, b, (self.along / len).clamp(0.0, 1.0))
        } else {
            let n = self.path.get(self.leg).copied().unwrap_or(self.home);
            (n, n, 0.0)
        }
    }

    /// The node the resident's current or last walk ends at.
    #[must_use]
    pub fn destination(&self) -> u32 {
        self.path.last().copied().unwrap_or(self.home)
    }
}

/// What the planet tier says is happening in this city, in integer parts per million of its
/// population (Tier 1 decisions use integers).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct StreetConditions {
    /// Infected share of the city, parts per million.
    pub infected_ppm: u32,
    /// Dead share of the city, parts per million.
    pub dead_ppm: u32,
    /// Disaster kind (1 earthquake, 2 hurricane, 3 wildfire, 4 flood; 0 none).
    pub disaster_kind: u8,
    /// Days the disaster has left (0 when none is active).
    pub disaster_days: u32,
}

/// A damaged spot left by a disaster.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Damage {
    /// Metres east of the centre.
    pub east: f64,
    /// Metres north of the centre.
    pub north: f64,
    /// Radius in metres.
    pub radius: f64,
    /// Disaster kind that caused it.
    pub kind: u8,
}

/// Counts for the street header.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct StreetCounts {
    /// Residents on the street (not indoors), dead included.
    pub outdoors: u32,
    /// Residents walking or running.
    pub moving: u32,
    /// Sick residents.
    pub sick: u32,
    /// Dead residents.
    pub dead: u32,
    /// Residents fleeing or sheltering from a disaster.
    pub fleeing: u32,
}

/// The street simulation of one city.
#[derive(Debug, Clone, PartialEq)]
pub struct StreetSimulation {
    city: u32,
    seed: u64,
    graph: StreetGraph,
    residents: Vec<StreetResident>,
    conditions: StreetConditions,
    elapsed_ms: u64,
    pending_ms: u64,
    damage: Vec<Damage>,
    epicentre: Option<[f64; 2]>,
    disaster_active: bool,
    disasters: u64,
}

/// Share shown on the street for a city-wide share: the square root, so an outbreak in 1 % of a
/// city shows in about 10 % of the residents on screen (early spread stays visible).
#[must_use]
pub fn shown_count(ppm: u32, residents: usize) -> usize {
    if ppm == 0 {
        return 0;
    }
    let root = u64::from(ppm.min(1_000_000)).isqrt(); // sqrt(share) * 1000
    let n = (residents as u64 * root).div_ceil(1_000);
    (n as usize).clamp(1, residents)
}

impl StreetSimulation {
    /// A street simulation of planet city `city` with `residents` people on `graph`.
    ///
    /// # Errors
    /// [`StreetError::BadResidentCount`] for zero or more than [`MAX_RESIDENTS`] residents.
    pub fn new(
        city: u32,
        graph: StreetGraph,
        residents: usize,
        seed: u64,
    ) -> Result<Self, StreetError> {
        if residents == 0 || residents > MAX_RESIDENTS {
            return Err(StreetError::BadResidentCount);
        }
        let nodes = NonZeroU64::new(graph.node_count() as u64).ok_or(StreetError::BadNodes)?;
        let (given_n, family_n) = names::sizes(city);
        let people = (0..residents as u32)
            .map(|id| {
                let s = Stream::new(seed, P_PEOPLE, &[u64::from(city), u64::from(id)]);
                let pick = |k: u64, n: usize| {
                    below(
                        s.draw(k),
                        NonZeroU64::new(n as u64).unwrap_or(NonZeroU64::MIN),
                    )
                };
                // Ages 6 to 87, weighted toward working age.
                let age = 6 + ((pick(0, 41) + pick(1, 42)) as u8);
                let job = names::job_for(age, pick(2, 1_000) as u32);
                let home = below(s.draw(3), nodes) as u32;
                let mut work = below(s.draw(4), nodes) as u32;
                if work == home {
                    work = (work + 1) % nodes.get() as u32;
                }
                let p = graph.node(home);
                StreetResident {
                    id,
                    given: pick(5, given_n) as u16,
                    family: pick(6, family_n) as u16,
                    age,
                    job,
                    home,
                    work,
                    health: Health::Well,
                    activity: Activity::AtHome,
                    east: p[0],
                    north: p[1],
                    dir: [1.0, 0.0],
                    path: vec![home],
                    leg: 0,
                    along: 0.0,
                    // Staggered first departures: the street fills within the first minute.
                    dwell_ms: SUBSTEP_MS
                        * (1 + below(s.draw(7), NonZeroU64::new(300).unwrap_or(NonZeroU64::MIN))),
                    trips: 0,
                    sick_rank: Stream::new(seed, P_SICK, &[u64::from(city)]).draw(u64::from(id)),
                }
            })
            .collect();
        let mut sim = Self {
            city,
            seed,
            graph,
            residents: people,
            conditions: StreetConditions::default(),
            elapsed_ms: 0,
            pending_ms: 0,
            damage: Vec::new(),
            epicentre: None,
            disaster_active: false,
            disasters: 0,
        };
        // Half the residents start out on a walk already, so the street is alive at once.
        for i in 0..sim.residents.len() {
            if sim.residents[i].id.is_multiple_of(2) {
                sim.start_trip(i);
            }
        }
        Ok(sim)
    }

    /// The planet city id this street belongs to.
    #[must_use]
    pub fn city(&self) -> u32 {
        self.city
    }

    /// The street graph.
    #[must_use]
    pub fn graph(&self) -> &StreetGraph {
        &self.graph
    }

    /// Every resident.
    #[must_use]
    pub fn residents(&self) -> &[StreetResident] {
        &self.residents
    }

    /// Damage left by disasters, newest last.
    #[must_use]
    pub fn damage(&self) -> &[Damage] {
        &self.damage
    }

    /// Whether a disaster is under way.
    #[must_use]
    pub fn disaster_active(&self) -> bool {
        self.disaster_active
    }

    /// The current conditions.
    #[must_use]
    pub fn conditions(&self) -> StreetConditions {
        self.conditions
    }

    /// Simulated milliseconds since the street started.
    #[must_use]
    pub fn elapsed_ms(&self) -> u64 {
        self.elapsed_ms
    }

    /// The resident's full name in their city's naming order.
    #[must_use]
    pub fn name_of(&self, r: &StreetResident) -> String {
        names::full_name(self.city, r.given, r.family)
    }

    /// Header counts.
    #[must_use]
    pub fn counts(&self) -> StreetCounts {
        let mut c = StreetCounts::default();
        for r in &self.residents {
            c.outdoors += u32::from(!r.activity.indoors());
            c.moving += u32::from(r.activity.moving());
            c.sick += u32::from(r.health == Health::Sick);
            c.dead += u32::from(r.health == Health::Dead);
            c.fleeing += u32::from(matches!(
                r.activity,
                Activity::Fleeing | Activity::Sheltering
            ));
        }
        c
    }

    /// Applies what the planet tier says about this city: sick and dead residents follow the
    /// city's shares (on the [`shown_count`] scale), and a new disaster damages the blocks
    /// around an epicentre and sends everyone away from it until it ends.
    pub fn set_conditions(&mut self, c: StreetConditions) {
        let starting = c.disaster_kind != 0
            && c.disaster_days > 0
            && (!self.disaster_active || c.disaster_kind != self.conditions.disaster_kind);
        let ending = self.disaster_active && (c.disaster_kind == 0 || c.disaster_days == 0);
        self.conditions = c;
        if starting {
            self.start_disaster(c.disaster_kind);
        } else if ending {
            self.disaster_active = false;
            for i in 0..self.residents.len() {
                if matches!(
                    self.residents[i].activity,
                    Activity::Fleeing | Activity::Sheltering
                ) {
                    self.walk_to(i, self.residents[i].home, Activity::ToHome);
                }
            }
        }
        self.apply_deaths(shown_count(c.dead_ppm, self.residents.len()));
        self.apply_sickness(shown_count(c.infected_ppm, self.residents.len()));
    }

    fn apply_sickness(&mut self, target: usize) {
        // The residents with the lowest sick rank fall ill first, so the same people stay sick
        // while the share grows, and recover in reverse as it falls.
        let mut alive: Vec<usize> = (0..self.residents.len())
            .filter(|&i| self.residents[i].health != Health::Dead)
            .collect();
        alive.sort_by_key(|&i| (self.residents[i].sick_rank, self.residents[i].id));
        for (k, &i) in alive.iter().enumerate() {
            self.residents[i].health = if k < target {
                Health::Sick
            } else {
                Health::Well
            };
        }
    }

    fn apply_deaths(&mut self, target: usize) {
        let dead = self.counts().dead as usize;
        if target <= dead {
            return;
        }
        let mut alive: Vec<usize> = (0..self.residents.len())
            .filter(|&i| self.residents[i].health != Health::Dead)
            .collect();
        // Near a disaster the dead are those closest to it; otherwise the sickest die first.
        if let (true, Some(at)) = (self.disaster_active, self.epicentre) {
            alive.sort_by(|&x, &y| {
                let (rx, ry) = (&self.residents[x], &self.residents[y]);
                dist([rx.east, rx.north], at)
                    .total_cmp(&dist([ry.east, ry.north], at))
                    .then(rx.id.cmp(&ry.id))
            });
        } else {
            alive.sort_by_key(|&i| (self.residents[i].sick_rank, self.residents[i].id));
        }
        for &i in alive.iter().take(target - dead) {
            let r = &mut self.residents[i];
            if r.activity.indoors() {
                // Taken ill indoors, found on the doorstep.
                let p = self
                    .graph
                    .node(r.path.get(r.leg).copied().unwrap_or(r.home));
                r.east = p[0] + PAVEMENT_M;
                r.north = p[1];
            }
            r.health = Health::Dead;
            r.activity = Activity::Dead;
            r.path.truncate(r.leg + 1);
            r.dwell_ms = 0;
        }
    }

    fn start_disaster(&mut self, kind: u8) {
        self.disasters += 1;
        self.disaster_active = true;
        let s = Stream::new(
            self.seed,
            P_DISASTER,
            &[u64::from(self.city), self.disasters],
        );
        // Epicentre: a node within 220 m of the centre (the first of 64 draws that is).
        let n = NonZeroU64::new(self.graph.node_count() as u64).unwrap_or(NonZeroU64::MIN);
        let central = (0..64)
            .map(|k| below(s.draw(k), n) as u32)
            .find(|&i| dist(self.graph.node(i), [0.0, 0.0]) < 220.0)
            .unwrap_or(0);
        let at = self.graph.node(central);
        self.epicentre = Some(at);
        // Damaged spots: up to 7 nodes within 160 m of the epicentre.
        let mut spots = 0;
        for k in 64..256 {
            if spots == 7 {
                break;
            }
            let p = self.graph.node(below(s.draw(k), n) as u32);
            if dist(p, at) < 160.0 {
                let radius = 8.0
                    + (below(
                        s.draw(k + 1_000),
                        NonZeroU64::new(14).unwrap_or(NonZeroU64::MIN),
                    ) as f64);
                self.damage.push(Damage {
                    east: p[0],
                    north: p[1],
                    radius,
                    kind,
                });
                spots += 1;
            }
        }
        if spots == 0 {
            self.damage.push(Damage {
                east: at[0],
                north: at[1],
                radius: 16.0,
                kind,
            });
        }
        // Everyone alive runs to the farthest of 6 sampled nodes from the epicentre.
        for i in 0..self.residents.len() {
            if self.residents[i].health == Health::Dead {
                continue;
            }
            let id = u64::from(self.residents[i].id);
            let exit = (0..6)
                .map(|k| below(s.draw(10_000 + id * 8 + k), n) as u32)
                .max_by(|&x, &y| {
                    dist(self.graph.node(x), at)
                        .total_cmp(&dist(self.graph.node(y), at))
                        .then(y.cmp(&x))
                })
                .unwrap_or(0);
            self.walk_to(i, exit, Activity::Fleeing);
        }
    }

    /// Advances `ms` milliseconds in [`SUBSTEP_MS`] substeps (any remainder carries over).
    pub fn step(&mut self, ms: u64) {
        self.pending_ms += ms;
        while self.pending_ms >= SUBSTEP_MS {
            self.pending_ms -= SUBSTEP_MS;
            self.elapsed_ms += SUBSTEP_MS;
            for i in 0..self.residents.len() {
                self.advance(i);
            }
        }
    }

    fn advance(&mut self, i: usize) {
        let r = &mut self.residents[i];
        if r.activity == Activity::Dead {
            return;
        }
        if !r.activity.moving() {
            if r.activity == Activity::Sheltering {
                return;
            }
            r.dwell_ms = r.dwell_ms.saturating_sub(SUBSTEP_MS);
            if r.dwell_ms == 0 {
                self.start_trip(i);
            }
            return;
        }
        let speed = match (r.activity, r.health) {
            (Activity::Fleeing, Health::Sick) => SICK_MPS * 1.7,
            (Activity::Fleeing, _) => RUN_MPS,
            (_, Health::Sick) => SICK_MPS,
            _ => WALK_MPS,
        };
        r.along += speed * (SUBSTEP_MS as f64 / 1000.0);
        loop {
            if r.leg + 1 >= r.path.len() {
                self.arrive(i);
                return;
            }
            let (a, b) = (r.path[r.leg], r.path[r.leg + 1]);
            let len = self.graph.edge_between(a, b).map_or(1.0, |e| e.len);
            if r.along < len {
                let (pa, pb) = (self.graph.node(a), self.graph.node(b));
                let d = [(pb[0] - pa[0]) / len, (pb[1] - pa[1]) / len];
                let t = r.along / len;
                // Right-hand pavement: the centreline point moved PAVEMENT_M to the right.
                r.east = pa[0] + (pb[0] - pa[0]) * t + d[1] * PAVEMENT_M;
                r.north = pa[1] + (pb[1] - pa[1]) * t - d[0] * PAVEMENT_M;
                r.dir = d;
                return;
            }
            r.along -= len;
            r.leg += 1;
        }
    }

    fn arrive(&mut self, i: usize) {
        let s = Stream::new(
            self.seed,
            P_TRIP,
            &[u64::from(self.city), u64::from(self.residents[i].id)],
        );
        let r = &mut self.residents[i];
        r.leg = r.path.len() - 1;
        r.along = 0.0;
        let draw = s.draw(r.trips * 4 + 3);
        // Indoors for 20 s to 2 min; a sick resident rests at home for longer.
        let mut dwell = 20_000 + below(draw, NonZeroU64::new(100_000).unwrap_or(NonZeroU64::MIN));
        r.activity = match r.activity {
            Activity::ToWork => Activity::AtWork,
            Activity::ToShops => Activity::Shopping,
            Activity::ToHome => Activity::AtHome,
            Activity::Fleeing => Activity::Sheltering,
            // A stroll ends with a short pause on the pavement before the next walk.
            _ => {
                dwell = 4_000;
                Activity::AtHome
            }
        };
        if r.health == Health::Sick && r.activity == Activity::AtHome {
            dwell *= 2;
        }
        r.dwell_ms = dwell.div_ceil(SUBSTEP_MS) * SUBSTEP_MS;
    }

    fn start_trip(&mut self, i: usize) {
        let s = Stream::new(
            self.seed,
            P_TRIP,
            &[u64::from(self.city), u64::from(self.residents[i].id)],
        );
        let r = &self.residents[i];
        let k = r.trips * 4;
        let roll = below(s.draw(k), NonZeroU64::new(100).unwrap_or(NonZeroU64::MIN));
        let n = NonZeroU64::new(self.graph.node_count() as u64).unwrap_or(NonZeroU64::MIN);
        let anywhere = below(s.draw(k + 1), n) as u32;
        let has_work = names::goes_out_to_work(r.job);
        let at = r.path.get(r.leg).copied().unwrap_or(r.home);
        let (to, activity) = match (r.health, r.activity) {
            // The sick go between home and the pharmacy.
            (Health::Sick, Activity::AtHome) => (anywhere, Activity::ToShops),
            (Health::Sick, _) => (r.home, Activity::ToHome),
            (_, Activity::AtHome) if has_work && roll < 55 => (r.work, Activity::ToWork),
            (_, Activity::AtHome) if roll < 75 => (anywhere, Activity::ToShops),
            (_, Activity::AtHome) => (anywhere, Activity::Strolling),
            (_, Activity::AtWork) if roll < 55 => (r.home, Activity::ToHome),
            (_, Activity::AtWork) => (anywhere, Activity::ToShops),
            _ => (r.home, Activity::ToHome),
        };
        let to = if to != at {
            to
        } else if at != r.home {
            r.home
        } else {
            r.work
        };
        self.residents[i].trips += 1;
        self.walk_to(i, to, activity);
    }

    fn walk_to(&mut self, i: usize, to: u32, activity: Activity) {
        let r = &self.residents[i];
        // A walker mid-edge finishes that edge first: the new route starts at its next corner,
        // and the edge it is on stays in front of it so it never jumps there.
        let current = (r.activity.moving() && r.leg + 1 < r.path.len())
            .then(|| (r.path[r.leg], r.path[r.leg + 1], r.along));
        let from = match current {
            Some((_, b, _)) => b,
            None => r.path.get(r.leg).copied().unwrap_or(r.home),
        };
        let path = self.graph.route(from, to).filter(|p| p.len() > 1);
        let r = &mut self.residents[i];
        match (path, current) {
            (Some(p), Some((a, _, along))) => {
                r.path = core::iter::once(a).chain(p).collect();
                r.leg = 0;
                r.along = along;
                r.activity = activity;
            }
            (Some(p), None) => {
                r.path = p;
                r.leg = 0;
                r.along = 0.0;
                r.activity = activity;
            }
            // Already heading for that corner (or nothing further reachable): finish the edge.
            (None, Some((a, b, along))) => {
                r.path = vec![a, b];
                r.leg = 0;
                r.along = along;
                r.activity = activity;
            }
            (None, None) => {
                // Unreachable (or already there): wait a little and pick again.
                r.path = vec![from];
                r.leg = 0;
                r.along = 0.0;
                r.activity = if activity == Activity::Fleeing {
                    Activity::Sheltering
                } else {
                    Activity::AtHome
                };
                r.dwell_ms = 5_000;
            }
        }
    }

    /// Deterministic 64-bit FNV-1a digest of the street state (positions to the millimetre).
    #[must_use]
    pub fn state_hash(&self) -> u64 {
        let mut h: u64 = 0xcbf2_9ce4_8422_2325;
        let mut put = |v: u64| {
            for b in v.to_le_bytes() {
                h ^= u64::from(b);
                h = h.wrapping_mul(0x0000_0100_0000_01b3);
            }
        };
        put(u64::from(self.city));
        put(self.elapsed_ms);
        put(self.pending_ms);
        for r in &self.residents {
            put(u64::from(r.id));
            put(r.health as u64);
            put(r.activity as u64);
            put((r.east * 1000.0).round() as i64 as u64);
            put((r.north * 1000.0).round() as i64 as u64);
            put(r.trips);
        }
        for d in &self.damage {
            put((d.east * 1000.0).round() as i64 as u64);
            put((d.north * 1000.0).round() as i64 as u64);
            put(u64::from(d.kind));
        }
        h
    }

    /// One resident's card as `name|age|job|health|activity|home street|destination street|sex`
    /// (streets as indices into the graph's street names; sex `female` or `male`, from the given name).
    #[must_use]
    pub fn describe(&self, id: u32) -> Option<String> {
        let r = self.residents.get(id as usize)?;
        let health = ["well", "sick", "dead"][r.health as usize];
        let activity = [
            "at home",
            "walking to work",
            "at work",
            "going to the shops",
            "at the shops",
            "walking home",
            "out for a walk",
            "running from the disaster",
            "sheltering from the disaster",
            "dead",
        ][r.activity as usize];
        let activity = match (r.activity, r.health, r.age) {
            (Activity::ToShops, Health::Sick, _) => "going to the pharmacy",
            (Activity::ToWork, _, 0..=17) => "walking to school",
            (Activity::AtWork, _, 0..=17) => "at school",
            (Activity::ToWork, _, 18..=21) => "walking to college",
            (Activity::AtWork, _, 18..=21) => "at college",
            _ => activity,
        };
        Some(format!(
            "{}|{}|{}|{}|{}|{}|{}|{}",
            self.name_of(r),
            r.age,
            names::JOBS[r.job as usize],
            health,
            activity,
            self.graph.street_at(r.home),
            self.graph.street_at(r.destination()),
            if names::is_female(r.given) {
                "female"
            } else {
                "male"
            },
        ))
    }
}

#[cfg(test)]
mod tests;
