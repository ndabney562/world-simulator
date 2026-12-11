//! Multi-block L0–L3 simulation engine for any global [`ws_world::region::RegionTile`] (ADR 0041).
//!
//! Converts any city/region tile's WGS84 coordinates into a local ENU frame via
//! `ws_math::EnuFrame`, synthesizes its deterministic population, advances daily
//! schedules and L1↔L2 camera LODs, tracks societal order/stability, and records
//! causal consequences for grounded interventions.

use std::collections::BTreeMap;
use ws_ecs::EntityId;
use ws_math::{EnuFrame, Geodetic};
use ws_time::SimTime;
use ws_world::region::{BuildingUse, RegionError, RegionTile};
use ws_world::slice::population::Role;

const STEP_US: i64 = 60_000_000;
const PDEG: f64 = 1_000_000_000_000.0;

/// Simulation level of detail for a resident in a [`RegionSimulation`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AgentLod {
    /// Near the camera: per-tick ENU position interpolation.
    L1Active,
    /// Outside the camera interest radius: lightweight building-aggregate tracking.
    L2Aggregate,
}

/// Current activity state of a resident in a [`RegionSimulation`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AgentActivity {
    /// Resting or at home.
    Home,
    /// Travelling between home and workplace/school.
    Commuting,
    /// Working at an assigned workplace building.
    Working,
    /// Attending school/civic facility.
    School,
    /// Running errands.
    Errands,
    /// Sheltering indoors due to severe weather.
    Sheltering,
    /// Recovering at home from illness.
    Recovering,
}

/// Camera position and L1 interest radius in local ENU metres.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RegionCamera {
    /// East offset from region origin in metres.
    pub east_m: f64,
    /// North offset from region origin in metres.
    pub north_m: f64,
    /// Radius in metres inside which residents are simulated at [`AgentLod::L1Active`].
    pub l1_radius_m: f64,
}

impl Default for RegionCamera {
    fn default() -> Self {
        Self {
            east_m: 0.0,
            north_m: 0.0,
            l1_radius_m: 120.0,
        }
    }
}

/// Local East-North-Up coordinates in metres relative to the tile's WGS84 origin.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EnuMeters {
    /// Metres east of origin.
    pub east: f64,
    /// Metres north of origin.
    pub north: f64,
    /// Metres up from ellipsoid tangent plane.
    pub up: f64,
}

/// Mutable per-resident state inside a [`RegionSimulation`].
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RegionAgentState {
    /// Procedural Tier-1 entity ID.
    pub id: EntityId,
    /// Home building `source_id`.
    pub home_building: u64,
    /// Assigned workplace/civic destination `source_id`.
    pub work_building: u64,
    /// Building currently occupied, or `None` while commuting in transit.
    pub current_building: Option<u64>,
    /// Current LOD tier.
    pub lod: AgentLod,
    /// Current activity.
    pub activity: AgentActivity,
    /// Current local east coordinate in metres.
    pub east_m: f64,
    /// Current local north coordinate in metres.
    pub north_m: f64,
    /// Health score `0..=100`.
    pub health: u8,
    /// Remaining ticks of active illness (`0` = healthy).
    pub illness_remaining_ticks: u32,
    /// Societal stability score `-100..=100`.
    pub stability: i16,
    role: Role,
}

/// Grounded real-world sandbox interventions on a [`RegionSimulation`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RegionIntervention {
    /// Region-wide severe weather episode.
    Storm {
        /// Duration in 1-minute ticks.
        duration_ticks: u32,
    },
    /// Localized illness outbreak in `target_building`.
    Outbreak {
        /// Target building `source_id`.
        target_building: u64,
        /// Illness duration in 1-minute ticks.
        duration_ticks: u32,
    },
    /// Medical & civic aid delivered to `target_building`.
    DeliverAid {
        /// Target building `source_id`.
        target_building: u64,
    },
    /// Localized power outage affecting `target_building`.
    PowerOutage {
        /// Target building `source_id`.
        target_building: u64,
        /// Outage duration in 1-minute ticks.
        duration_ticks: u32,
    },
}

/// Causal event record produced by interventions and schedule outcomes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegionEvent {
    /// Monotonic 1-based sequence number.
    pub seq: u64,
    /// Simulation tick when recorded.
    pub tick: u64,
    /// Event category label.
    pub kind: &'static str,
    /// Subject building or resident raw ID.
    pub subject: u64,
    /// Root intervention sequence number if this is a downstream consequence.
    pub cause_seq: Option<u64>,
    /// Human-readable factual detail.
    pub detail: String,
}

/// Read-only snapshot of a [`RegionSimulation`] at the current committed tick.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegionSnapshot {
    /// Region identifier.
    pub region_id: String,
    /// Committed 1-minute tick count.
    pub tick: u64,
    /// Current simulation time in microseconds since J2000 epoch.
    pub sim_time_us: i64,
    /// Total simulated residents.
    pub total_residents: usize,
    /// Residents currently at [`AgentLod::L1Active`].
    pub l1_count: usize,
    /// Residents currently at [`AgentLod::L2Aggregate`].
    pub l2_count: usize,
    /// Residents currently commuting outside buildings.
    pub in_transit: usize,
    /// Residents currently sick.
    pub sick_count: usize,
    /// Whether a storm is currently active.
    pub storm_active: bool,
    /// Mean societal order/stability score (`-100..=100`).
    pub order_score: i32,
    /// Per-building occupancy map (`sum + in_transit == total_residents`).
    pub occupancy_by_building: BTreeMap<u64, usize>,
    /// Deterministic 64-bit FNV-1a digest of simulation state.
    pub state_hash: u64,
}

/// Multi-block, NYC-agnostic simulation driver for any global [`RegionTile`].
#[derive(Debug, Clone)]
pub struct RegionSimulation {
    tile: RegionTile,
    building_enu: BTreeMap<u64, EnuMeters>,
    agents: Vec<RegionAgentState>,
    camera: RegionCamera,
    tick: u64,
    sim_time: SimTime,
    storm_remaining: u32,
    storm_root: Option<u64>,
    outage_remaining: BTreeMap<u64, (u32, u64)>,
    events: Vec<RegionEvent>,
    next_seq: u64,
}

impl RegionSimulation {
    /// Creates a new [`RegionSimulation`] for any valid global [`RegionTile`].
    ///
    /// # Errors
    /// Returns [`RegionError`] if `tile` fails validation or `ws_math` rejects the origin.
    pub fn new(tile: RegionTile, seed: u64, start_time: SimTime) -> Result<Self, RegionError> {
        let pop = tile.synthesize_population(seed)?;
        let origin_geo = Geodetic::from_degrees(
            tile.metadata.origin.lat_pdeg as f64 / PDEG,
            tile.metadata.origin.lon_pdeg as f64 / PDEG,
            0.0,
        )
        .map_err(|_| RegionError::InvalidMetadata("origin rejected by ws-math geodesy"))?;
        let enu_frame = EnuFrame::new(origin_geo);

        let mut building_enu = BTreeMap::new();
        let mut work_pool = Vec::new();
        let mut fallback_pool = Vec::new();
        for b in &tile.buildings {
            let g = Geodetic::from_degrees(
                b.centroid.lat_pdeg as f64 / PDEG,
                b.centroid.lon_pdeg as f64 / PDEG,
                0.0,
            )
            .map_err(|_| RegionError::InvalidBuilding {
                source_id: b.source_id,
                reason: "centroid rejected by ws-math geodesy",
            })?;
            let local = enu_frame.to_enu(g.to_ecef());
            building_enu.insert(
                b.source_id,
                EnuMeters {
                    east: local.x,
                    north: local.y,
                    up: local.z,
                },
            );
            fallback_pool.push(b.source_id);
            if matches!(
                b.use_kind,
                BuildingUse::Commercial
                    | BuildingUse::MixedUse
                    | BuildingUse::Civic
                    | BuildingUse::Industrial
            ) {
                work_pool.push(b.source_id);
            }
        }
        if work_pool.is_empty() {
            work_pool = fallback_pool;
        }
        work_pool.sort_unstable();

        let mut agents = Vec::with_capacity(pop.residents.len());
        for (idx, r) in pop.residents.iter().enumerate() {
            let work_building = work_pool[idx % work_pool.len()];
            let home_pos = building_enu[&r.home_building_id()];
            agents.push(RegionAgentState {
                id: r.id,
                home_building: r.home_source_id,
                work_building,
                current_building: Some(r.home_source_id),
                lod: AgentLod::L2Aggregate,
                activity: AgentActivity::Home,
                east_m: home_pos.east,
                north_m: home_pos.north,
                health: 100,
                illness_remaining_ticks: 0,
                stability: 0,
                role: r.role,
            });
        }

        let mut sim = Self {
            tile,
            building_enu,
            agents,
            camera: RegionCamera::default(),
            tick: 0,
            sim_time: start_time,
            storm_remaining: 0,
            storm_root: None,
            outage_remaining: BTreeMap::new(),
            events: Vec::new(),
            next_seq: 1,
        };
        sim.reclassify_lod();
        Ok(sim)
    }

    /// Updates the camera interest region and reclassifies L1↔L2 LODs with exact conservation.
    pub fn set_camera(&mut self, camera: RegionCamera) {
        self.camera = RegionCamera {
            l1_radius_m: camera.l1_radius_m.max(1.0),
            ..camera
        };
        self.reclassify_lod();
    }

    /// Applies a grounded intervention, recording the root event and linked consequences.
    pub fn apply(&mut self, intervention: RegionIntervention) -> u64 {
        let root_seq = self.push_event(
            match intervention {
                RegionIntervention::Storm { .. } => "storm_started",
                RegionIntervention::Outbreak { .. } => "outbreak_triggered",
                RegionIntervention::DeliverAid { .. } => "aid_delivered",
                RegionIntervention::PowerOutage { .. } => "power_outage",
            },
            match intervention {
                RegionIntervention::Storm { .. } => 0,
                RegionIntervention::Outbreak {
                    target_building, ..
                }
                | RegionIntervention::DeliverAid { target_building }
                | RegionIntervention::PowerOutage {
                    target_building, ..
                } => target_building,
            },
            None,
            format!("{intervention:?}"),
        );

        match intervention {
            RegionIntervention::Storm { duration_ticks } => {
                let dur = duration_ticks.max(1);
                if dur >= self.storm_remaining {
                    self.storm_remaining = dur;
                    self.storm_root = Some(root_seq);
                }
                let mut sheltered = 0usize;
                for agent in &mut self.agents {
                    if agent.current_building.is_none() {
                        agent.current_building = Some(agent.home_building);
                        agent.activity = AgentActivity::Sheltering;
                        if let Some(pos) = self.building_enu.get(&agent.home_building) {
                            agent.east_m = pos.east;
                            agent.north_m = pos.north;
                        }
                        sheltered += 1;
                    }
                    agent.stability = (agent.stability - 4).clamp(-100, 100);
                }
                self.push_event(
                    "storm_sheltered",
                    0,
                    Some(root_seq),
                    format!("{sheltered} commuters took shelter"),
                );
            }
            RegionIntervention::Outbreak {
                target_building,
                duration_ticks,
            } => {
                let dur = duration_ticks.max(1);
                let mut infected_ids = Vec::new();
                for agent in &mut self.agents {
                    if agent.home_building == target_building
                        && agent.illness_remaining_ticks == 0
                        && infected_ids.len() < 3
                    {
                        agent.illness_remaining_ticks = dur;
                        agent.health = agent.health.min(55);
                        agent.stability = (agent.stability - 20).clamp(-100, 100);
                        agent.current_building = Some(agent.home_building);
                        agent.activity = AgentActivity::Recovering;
                        infected_ids.push(agent.id.raw());
                    }
                }
                for rid in infected_ids {
                    self.push_event(
                        "resident_infected",
                        rid,
                        Some(root_seq),
                        format!("infected in building {target_building}"),
                    );
                }
            }
            RegionIntervention::DeliverAid { target_building } => {
                let mut aided = Vec::new();
                for agent in &mut self.agents {
                    if agent.home_building == target_building
                        || agent.current_building == Some(target_building)
                    {
                        agent.illness_remaining_ticks = 0;
                        agent.health = 100;
                        agent.stability = (agent.stability + 18).clamp(-100, 100);
                        aided.push(agent.id.raw());
                    }
                }
                for rid in aided {
                    self.push_event(
                        "resident_aided",
                        rid,
                        Some(root_seq),
                        format!("treated and stabilized at building {target_building}"),
                    );
                }
            }
            RegionIntervention::PowerOutage {
                target_building,
                duration_ticks,
            } => {
                let dur = duration_ticks.max(1);
                let entry = self
                    .outage_remaining
                    .entry(target_building)
                    .or_insert((0, root_seq));
                if dur >= entry.0 {
                    *entry = (dur, root_seq);
                }
                let mut affected = 0usize;
                for agent in &mut self.agents {
                    if agent.home_building == target_building
                        || agent.current_building == Some(target_building)
                    {
                        agent.stability = (agent.stability - 12).clamp(-100, 100);
                        affected += 1;
                    }
                }
                self.push_event(
                    "outage_impact",
                    target_building,
                    Some(root_seq),
                    format!("{affected} residents impacted by power loss"),
                );
            }
        }
        self.reclassify_lod();
        root_seq
    }

    /// Advances the simulation by one 1-minute tick (`60_000_000` microseconds).
    pub fn step(&mut self) {
        self.tick += 1;
        self.sim_time =
            SimTime::from_micros_since_epoch(self.sim_time.as_micros_since_epoch() + STEP_US);

        if self.storm_remaining > 0 {
            self.storm_remaining -= 1;
            if self.storm_remaining == 0 {
                let root = self.storm_root.take();
                self.push_event("storm_ended", 0, root, "weather cleared".to_owned());
            }
        }
        let mut cleared_outages = Vec::new();
        for (&bid, (rem, root)) in &mut self.outage_remaining {
            if *rem > 0 {
                *rem -= 1;
                if *rem == 0 {
                    cleared_outages.push((bid, *root));
                }
            }
        }
        for (bid, root) in cleared_outages {
            self.outage_remaining.remove(&bid);
            self.push_event(
                "power_restored",
                bid,
                Some(root),
                "power restored".to_owned(),
            );
        }

        let minute_of_day =
            ((self.sim_time.as_micros_since_epoch() / STEP_US).rem_euclid(1440)) as u32;
        let storm_on = self.storm_remaining > 0;

        for agent in &mut self.agents {
            if agent.illness_remaining_ticks > 0 {
                agent.illness_remaining_ticks -= 1;
                if agent.illness_remaining_ticks == 0 {
                    agent.health = 100;
                }
            }

            let home_pos = self.building_enu[&agent.home_building];
            let work_pos = self.building_enu[&agent.work_building];

            if agent.illness_remaining_ticks > 0 {
                agent.current_building = Some(agent.home_building);
                agent.activity = AgentActivity::Recovering;
                agent.east_m = home_pos.east;
                agent.north_m = home_pos.north;
                continue;
            }
            if storm_on {
                let shelter = agent.current_building.unwrap_or(agent.home_building);
                agent.current_building = Some(shelter);
                agent.activity = AgentActivity::Sheltering;
                let pos = self.building_enu[&shelter];
                agent.east_m = pos.east;
                agent.north_m = pos.north;
                continue;
            }

            let has_outside = matches!(agent.role, Role::Employed | Role::Student)
                && agent.work_building != agent.home_building;
            if !has_outside {
                agent.current_building = Some(agent.home_building);
                agent.activity = AgentActivity::Home;
                agent.east_m = home_pos.east;
                agent.north_m = home_pos.north;
                continue;
            }

            match minute_of_day {
                420..=479 => {
                    // Morning commute: 07:00-08:00
                    agent.current_building = None;
                    agent.activity = AgentActivity::Commuting;
                    let t = f64::from(minute_of_day - 420) / 60.0;
                    agent.east_m = home_pos.east + (work_pos.east - home_pos.east) * t;
                    agent.north_m = home_pos.north + (work_pos.north - home_pos.north) * t;
                }
                480..=1019 => {
                    // Day shift / school: 08:00-17:00
                    agent.current_building = Some(agent.work_building);
                    agent.activity = if agent.role == Role::Student {
                        AgentActivity::School
                    } else {
                        AgentActivity::Working
                    };
                    agent.east_m = work_pos.east;
                    agent.north_m = work_pos.north;
                }
                1020..=1079 => {
                    // Evening commute: 17:00-18:00
                    agent.current_building = None;
                    agent.activity = AgentActivity::Commuting;
                    let t = f64::from(minute_of_day - 1020) / 60.0;
                    agent.east_m = work_pos.east + (home_pos.east - work_pos.east) * t;
                    agent.north_m = work_pos.north + (home_pos.north - work_pos.north) * t;
                }
                _ => {
                    agent.current_building = Some(agent.home_building);
                    agent.activity = AgentActivity::Home;
                    agent.east_m = home_pos.east;
                    agent.north_m = home_pos.north;
                }
            }
        }
        self.reclassify_lod();
    }

    /// Returns a read-only snapshot with exact aggregates and deterministic state hash.
    #[must_use]
    pub fn snapshot(&self) -> RegionSnapshot {
        let mut occupancy_by_building = BTreeMap::new();
        for b in &self.tile.buildings {
            occupancy_by_building.insert(b.source_id, 0usize);
        }
        let (mut l1_count, mut l2_count, mut in_transit, mut sick_count) =
            (0usize, 0usize, 0usize, 0usize);
        let mut stability_sum: i64 = 0;

        for a in &self.agents {
            match a.lod {
                AgentLod::L1Active => l1_count += 1,
                AgentLod::L2Aggregate => l2_count += 1,
            }
            match a.current_building {
                Some(bid) => {
                    *occupancy_by_building.entry(bid).or_insert(0) += 1;
                }
                None => in_transit += 1,
            }
            if a.illness_remaining_ticks > 0 {
                sick_count += 1;
            }
            stability_sum += i64::from(a.stability);
        }

        let order_score = if self.agents.is_empty() {
            0
        } else {
            let mean = (stability_sum / (self.agents.len() as i64)).clamp(-100, 100) as i32;
            if mean == 0 && stability_sum != 0 {
                stability_sum.signum() as i32
            } else {
                mean
            }
        };

        let mut hash: u64 = 0xcbf29ce484222325
            ^ self.tick
            ^ (self.sim_time.as_micros_since_epoch() as u64)
            ^ u64::from(self.storm_remaining);
        for w in [
            self.camera.east_m.to_bits(),
            self.camera.north_m.to_bits(),
            self.camera.l1_radius_m.to_bits(),
        ] {
            for byte in w.to_le_bytes() {
                hash ^= u64::from(byte);
                hash = hash.wrapping_mul(0x100000001b3);
            }
        }
        for (&bid, &(rem, _)) in &self.outage_remaining {
            for w in [bid, u64::from(rem)] {
                for byte in w.to_le_bytes() {
                    hash ^= u64::from(byte);
                    hash = hash.wrapping_mul(0x100000001b3);
                }
            }
        }
        for a in &self.agents {
            let words = [
                a.id.raw(),
                a.work_building,
                a.current_building.unwrap_or(0),
                a.activity as u64,
                a.lod as u64,
                u64::from(a.health),
                u64::from(a.illness_remaining_ticks),
                (a.stability as i64) as u64,
            ];
            for w in words {
                for byte in w.to_le_bytes() {
                    hash ^= u64::from(byte);
                    hash = hash.wrapping_mul(0x100000001b3);
                }
            }
        }

        RegionSnapshot {
            region_id: self.tile.metadata.id.clone(),
            tick: self.tick,
            sim_time_us: self.sim_time.as_micros_since_epoch(),
            total_residents: self.agents.len(),
            l1_count,
            l2_count,
            in_transit,
            sick_count,
            storm_active: self.storm_remaining > 0,
            order_score,
            occupancy_by_building,
            state_hash: hash,
        }
    }

    /// Verifies exact population conservation invariants across buildings, transit, and LODs.
    ///
    /// # Errors
    /// Returns a descriptive invariant failure message if conservation is violated.
    pub fn assert_conservation(&self) -> Result<(), String> {
        let snap = self.snapshot();
        if snap.l1_count + snap.l2_count != snap.total_residents {
            return Err(format!(
                "LOD sum {} != total {}",
                snap.l1_count + snap.l2_count,
                snap.total_residents
            ));
        }
        let occ: usize = snap.occupancy_by_building.values().sum();
        if occ + snap.in_transit != snap.total_residents {
            return Err(format!(
                "occupancy ({occ}) + in_transit ({}) != total ({})",
                snap.in_transit, snap.total_residents
            ));
        }
        for a in &self.agents {
            if !self.building_enu.contains_key(&a.home_building) {
                return Err(format!("missing home building {}", a.home_building));
            }
        }
        Ok(())
    }

    /// Returns all recorded [`RegionEvent`]s in sequence order.
    #[must_use]
    pub fn events(&self) -> &[RegionEvent] {
        &self.events
    }

    /// Returns all events causally linked to `root_seq` (including the root itself).
    #[must_use]
    pub fn consequences(&self, root_seq: u64) -> Vec<&RegionEvent> {
        self.events
            .iter()
            .filter(|e| e.seq == root_seq || e.cause_seq == Some(root_seq))
            .collect()
    }

    /// Returns all current resident states.
    #[must_use]
    pub fn agents(&self) -> &[RegionAgentState] {
        &self.agents
    }

    /// Returns precomputed local ENU coordinates for a building `source_id`.
    #[must_use]
    pub fn building_position(&self, source_id: u64) -> Option<EnuMeters> {
        self.building_enu.get(&source_id).copied()
    }

    fn reclassify_lod(&mut self) {
        let r2 = self.camera.l1_radius_m * self.camera.l1_radius_m;
        for a in &mut self.agents {
            let dx = a.east_m - self.camera.east_m;
            let dy = a.north_m - self.camera.north_m;
            a.lod = if dx * dx + dy * dy <= r2 {
                AgentLod::L1Active
            } else {
                AgentLod::L2Aggregate
            };
        }
    }

    fn push_event(
        &mut self,
        kind: &'static str,
        subject: u64,
        cause_seq: Option<u64>,
        detail: String,
    ) -> u64 {
        let seq = self.next_seq;
        self.next_seq += 1;
        self.events.push(RegionEvent {
            seq,
            tick: self.tick,
            kind,
            subject,
            cause_seq,
            detail,
        });
        seq
    }
}

trait ResidentExt {
    fn home_building_id(&self) -> u64;
}

impl ResidentExt for ws_world::region::RegionResident {
    fn home_building_id(&self) -> u64 {
        self.home_source_id
    }
}
