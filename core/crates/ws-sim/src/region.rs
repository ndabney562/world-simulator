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
    /// Deterministic 1-based household ID.
    pub household_id: u64,
    /// Age in whole years.
    pub age: u8,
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

/// Household economic & demographic unit inside a [`RegionSimulation`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RegionHousehold {
    /// 1-based deterministic household ID.
    pub id: u64,
    /// Home building `source_id`.
    pub home_building: u64,
    /// Zero-based unit index within `home_building`.
    pub unit: u32,
    /// Number of resident members in this household.
    pub member_count: u16,
    /// Number of employed members in this household.
    pub employed_count: u16,
    /// Liquid household savings in cents.
    pub savings_cents: i64,
    /// Nominal daily income in cents.
    pub daily_income_cents: i64,
    /// Daily living expense in cents.
    pub daily_expense_cents: i64,
    /// Household stress score `0..=100`.
    pub stress: u8,
}

/// Societal order, disorder, or resilience goal tracked by [`RegionSimulation`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RegionGoal {
    /// Stable 1-based goal ID.
    pub id: u32,
    /// Goal kind (`1=ReachOrder`, `2=TriggerDisorder`, `3=ContainOutbreak`, `4=WeatherTheStorm`).
    pub kind: u32,
    /// Polarity (`1`=Order, `-1`=Disorder, `0`=Resilience).
    pub polarity: i8,
    /// Whether the goal has been completed.
    pub completed: bool,
    /// Tick when first completed, if completed.
    pub completed_tick: Option<u64>,
    /// Current progress value.
    pub progress: i32,
    /// Target value.
    pub target: i32,
    /// Short goal title.
    pub title: &'static str,
    /// Human-readable goal condition.
    pub description: &'static str,
}

/// Aggregated demographic, economic, and goal metrics for a [`RegionSimulation`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RegionSocietyStats {
    /// Total households in the region.
    pub household_count: u32,
    /// Total employed residents.
    pub employed_count: u32,
    /// Total student residents.
    pub student_count: u32,
    /// Total retired or home-based residents.
    pub retired_or_home_count: u32,
    /// Median household savings in cents.
    pub median_savings_cents: i64,
    /// Households with `stress >= 60` or `savings_cents < 0`.
    pub distressed_households: u32,
    /// Active building power outages.
    pub active_outages: u32,
    /// Number of completed societal goals.
    pub goals_completed: u32,
    /// Total tracked societal goals.
    pub goals_total: u32,
    /// Total causal events recorded so far.
    pub event_count: u64,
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
    /// Civic calming / mediation intervention at `target_building`.
    Calm {
        /// Target building `source_id`.
        target_building: u64,
    },
    /// Civic disruption / agitation intervention at `target_building`.
    Disrupt {
        /// Target building `source_id`.
        target_building: u64,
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
    households: Vec<RegionHousehold>,
    goals: Vec<RegionGoal>,
    aid_deliveries: u32,
    storms_weathered: u32,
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

        let mut hh_map: BTreeMap<(u64, u32), (u64, u16, u16)> = BTreeMap::new();
        for r in &pop.residents {
            let next_id = (hh_map.len() as u64) + 1;
            let entry = hh_map
                .entry((r.home_source_id, r.unit))
                .or_insert((next_id, 0, 0));
            entry.1 = entry.1.saturating_add(1);
            if r.role == Role::Employed {
                entry.2 = entry.2.saturating_add(1);
            }
        }
        let mut households = Vec::with_capacity(hh_map.len());
        for (&(home_building, unit), &(id, member_count, employed_count)) in &hh_map {
            let daily_income_cents = i64::from(employed_count) * 18_500;
            let daily_expense_cents = 6_000 + i64::from(member_count) * 3_500;
            let savings_cents =
                200_000 + ((seed ^ id.wrapping_mul(0x9e37_79b9_7f4a_7c15)) % 600_001) as i64;
            households.push(RegionHousehold {
                id,
                home_building,
                unit,
                member_count,
                employed_count,
                savings_cents,
                daily_income_cents,
                daily_expense_cents,
                stress: 10,
            });
        }

        let mut agents = Vec::with_capacity(pop.residents.len());
        for (idx, r) in pop.residents.iter().enumerate() {
            let work_building = work_pool[idx % work_pool.len()];
            let home_pos = building_enu[&r.home_building_id()];
            let household_id = hh_map[&(r.home_source_id, r.unit)].0;
            agents.push(RegionAgentState {
                id: r.id,
                household_id,
                age: r.age,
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

        let goals = vec![
            RegionGoal {
                id: 1,
                kind: 1,
                polarity: 1,
                completed: false,
                completed_tick: None,
                progress: 0,
                target: 20,
                title: "Civic Harmony",
                description: "Raise city Order to +20 or higher",
            },
            RegionGoal {
                id: 2,
                kind: 2,
                polarity: -1,
                completed: false,
                completed_tick: None,
                progress: 0,
                target: -15,
                title: "Spark Unrest",
                description: "Drive city Order to -15 or lower",
            },
            RegionGoal {
                id: 3,
                kind: 3,
                polarity: 1,
                completed: false,
                completed_tick: None,
                progress: 0,
                target: 1,
                title: "Rapid Relief",
                description: "Deliver aid and clear all active illness",
            },
            RegionGoal {
                id: 4,
                kind: 4,
                polarity: 0,
                completed: false,
                completed_tick: None,
                progress: 0,
                target: 1,
                title: "Storm Resilience",
                description: "Ride out a storm with <35% households distressed",
            },
        ];

        let mut sim = Self {
            tile,
            building_enu,
            agents,
            households,
            goals,
            aid_deliveries: 0,
            storms_weathered: 0,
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
                RegionIntervention::Calm { .. } => "civic_calm",
                RegionIntervention::Disrupt { .. } => "civic_disrupt",
            },
            match intervention {
                RegionIntervention::Storm { .. } => 0,
                RegionIntervention::Outbreak {
                    target_building, ..
                }
                | RegionIntervention::DeliverAid { target_building }
                | RegionIntervention::PowerOutage {
                    target_building, ..
                }
                | RegionIntervention::Calm { target_building }
                | RegionIntervention::Disrupt { target_building } => target_building,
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
                for hh in &mut self.households {
                    hh.stress = hh.stress.saturating_add(8).min(100);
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
                self.aid_deliveries = self.aid_deliveries.saturating_add(1);
                let mut aided = Vec::new();
                let mut touched_hh = BTreeMap::new();
                for agent in &mut self.agents {
                    if agent.home_building == target_building
                        || agent.current_building == Some(target_building)
                    {
                        agent.illness_remaining_ticks = 0;
                        agent.health = 100;
                        agent.stability = (agent.stability + 18).clamp(-100, 100);
                        aided.push(agent.id.raw());
                        touched_hh.insert(agent.household_id, ());
                    }
                }
                for hh in &mut self.households {
                    if hh.home_building == target_building || touched_hh.contains_key(&hh.id) {
                        hh.savings_cents = hh.savings_cents.saturating_add(50_000);
                        hh.stress = hh.stress.saturating_sub(25);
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
                let mut touched_hh = BTreeMap::new();
                for agent in &mut self.agents {
                    if agent.home_building == target_building
                        || agent.current_building == Some(target_building)
                    {
                        agent.stability = (agent.stability - 12).clamp(-100, 100);
                        affected += 1;
                        touched_hh.insert(agent.household_id, ());
                    }
                }
                for hh in &mut self.households {
                    if hh.home_building == target_building || touched_hh.contains_key(&hh.id) {
                        hh.stress = hh.stress.saturating_add(15).min(100);
                    }
                }
                self.push_event(
                    "outage_impact",
                    target_building,
                    Some(root_seq),
                    format!("{affected} residents impacted by power loss"),
                );
            }
            RegionIntervention::Calm { target_building } => {
                let mut affected = 0usize;
                let mut touched_hh = BTreeMap::new();
                for agent in &mut self.agents {
                    if agent.home_building == target_building
                        || agent.current_building == Some(target_building)
                    {
                        agent.stability = (agent.stability + 15).clamp(-100, 100);
                        affected += 1;
                        touched_hh.insert(agent.household_id, ());
                    }
                }
                for hh in &mut self.households {
                    if hh.home_building == target_building || touched_hh.contains_key(&hh.id) {
                        hh.stress = hh.stress.saturating_sub(15);
                    }
                }
                self.push_event(
                    "residents_calmed",
                    target_building,
                    Some(root_seq),
                    format!("{affected} residents calmed at building {target_building}"),
                );
            }
            RegionIntervention::Disrupt { target_building } => {
                let mut affected = 0usize;
                let mut touched_hh = BTreeMap::new();
                for agent in &mut self.agents {
                    if agent.home_building == target_building
                        || agent.current_building == Some(target_building)
                    {
                        agent.stability = (agent.stability - 18).clamp(-100, 100);
                        affected += 1;
                        touched_hh.insert(agent.household_id, ());
                    }
                }
                for hh in &mut self.households {
                    if hh.home_building == target_building || touched_hh.contains_key(&hh.id) {
                        hh.stress = hh.stress.saturating_add(20).min(100);
                    }
                }
                self.push_event(
                    "residents_disrupted",
                    target_building,
                    Some(root_seq),
                    format!("{affected} residents agitated at building {target_building}"),
                );
            }
        }
        self.reclassify_lod();
        self.evaluate_goals();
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
                let distressed = self
                    .households
                    .iter()
                    .filter(|h| h.stress >= 60 || h.savings_cents < 0)
                    .count();
                if self.households.is_empty() || distressed * 100 < self.households.len() * 35 {
                    self.storms_weathered = self.storms_weathered.saturating_add(1);
                }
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
        if minute_of_day == 0 {
            self.settle_daily_households();
        }
        self.reclassify_lod();
        self.evaluate_goals();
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
                a.household_id,
            ];
            for w in words {
                for byte in w.to_le_bytes() {
                    hash ^= u64::from(byte);
                    hash = hash.wrapping_mul(0x100000001b3);
                }
            }
        }
        for hh in &self.households {
            for w in [hh.id, hh.savings_cents as u64, u64::from(hh.stress)] {
                for byte in w.to_le_bytes() {
                    hash ^= u64::from(byte);
                    hash = hash.wrapping_mul(0x100000001b3);
                }
            }
        }
        for g in &self.goals {
            for w in [u64::from(g.id), u64::from(g.completed), g.progress as u64] {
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
        let hh_members: usize = self
            .households
            .iter()
            .map(|h| usize::from(h.member_count))
            .sum();
        if hh_members != self.agents.len() {
            return Err(format!(
                "household member sum ({hh_members}) != total ({})",
                self.agents.len()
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

    /// Returns all households in the region.
    #[must_use]
    pub fn households(&self) -> &[RegionHousehold] {
        &self.households
    }

    /// Returns all societal order/disorder goals in the region.
    #[must_use]
    pub fn goals(&self) -> &[RegionGoal] {
        &self.goals
    }

    /// Returns aggregated demographic, economic, and goal metrics.
    #[must_use]
    pub fn society_stats(&self) -> RegionSocietyStats {
        let mut employed_count = 0u32;
        let mut student_count = 0u32;
        let mut retired_or_home_count = 0u32;
        for a in &self.agents {
            match a.role {
                Role::Employed => employed_count += 1,
                Role::Student => student_count += 1,
                Role::Retired | Role::Preschool => retired_or_home_count += 1,
            }
        }
        let mut savings: Vec<i64> = self.households.iter().map(|h| h.savings_cents).collect();
        savings.sort_unstable();
        let median_savings_cents = if savings.is_empty() {
            0
        } else {
            savings[savings.len() / 2]
        };
        let distressed_households = self
            .households
            .iter()
            .filter(|h| h.stress >= 60 || h.savings_cents < 0)
            .count() as u32;
        let goals_completed = self.goals.iter().filter(|g| g.completed).count() as u32;
        RegionSocietyStats {
            household_count: self.households.len() as u32,
            employed_count,
            student_count,
            retired_or_home_count,
            median_savings_cents,
            distressed_households,
            active_outages: self.outage_remaining.len() as u32,
            goals_completed,
            goals_total: self.goals.len() as u32,
            event_count: self.events.len() as u64,
        }
    }

    fn compute_order_score(&self) -> i32 {
        if self.agents.is_empty() {
            return 0;
        }
        let stability_sum: i64 = self.agents.iter().map(|a| i64::from(a.stability)).sum();
        let mean = (stability_sum / (self.agents.len() as i64)).clamp(-100, 100) as i32;
        if mean == 0 && stability_sum != 0 {
            stability_sum.signum() as i32
        } else {
            mean
        }
    }

    fn settle_daily_households(&mut self) {
        let mut sick_employed_by_hh: BTreeMap<u64, u16> = BTreeMap::new();
        for a in &self.agents {
            if a.role == Role::Employed && a.illness_remaining_ticks > 0 {
                *sick_employed_by_hh.entry(a.household_id).or_insert(0) += 1;
            }
        }
        let mut distress_events: Vec<(u64, Option<u64>, u64)> = Vec::new();
        let mut stress_by_hh: BTreeMap<u64, u8> = BTreeMap::new();
        for hh in &mut self.households {
            let sick_emp = sick_employed_by_hh.get(&hh.id).copied().unwrap_or(0);
            let outage_root = self
                .outage_remaining
                .get(&hh.home_building)
                .map(|&(_, r)| r);
            let earned = if outage_root.is_some() {
                i64::from(hh.employed_count) * 9_250
            } else {
                let healthy_emp = hh.employed_count.saturating_sub(sick_emp);
                i64::from(healthy_emp) * 18_500 + i64::from(sick_emp) * 9_250
            };
            hh.savings_cents = hh
                .savings_cents
                .saturating_add(earned - hh.daily_expense_cents);
            if hh.savings_cents < 0 {
                hh.stress = hh.stress.saturating_add(12).min(100);
                distress_events.push((hh.home_building, outage_root.or(self.storm_root), hh.id));
            } else if hh.stress > 10 {
                hh.stress = hh.stress.saturating_sub(4);
            }
            stress_by_hh.insert(hh.id, hh.stress);
        }
        for a in &mut self.agents {
            let stress = stress_by_hh.get(&a.household_id).copied().unwrap_or(10);
            if stress >= 60 {
                a.stability = (a.stability - 4).clamp(-100, 100);
            } else if stress <= 20 {
                a.stability = (a.stability + 2).clamp(-100, 100);
            }
        }
        for (building, cause, hh_id) in distress_events {
            self.push_event(
                "household_distress",
                building,
                cause,
                format!("household #{hh_id} insolvent"),
            );
        }
    }

    fn evaluate_goals(&mut self) {
        let order_score = self.compute_order_score();
        let sick_count = self
            .agents
            .iter()
            .filter(|a| a.illness_remaining_ticks > 0)
            .count();
        let mut completed_now: Vec<(u32, &'static str)> = Vec::new();
        for g in &mut self.goals {
            let met = match g.kind {
                1 => {
                    g.progress = order_score;
                    order_score >= g.target
                }
                2 => {
                    g.progress = order_score;
                    order_score <= g.target
                }
                3 => {
                    let done = self.aid_deliveries > 0 && sick_count == 0;
                    g.progress = i32::from(done);
                    done
                }
                4 => {
                    let done = self.storms_weathered > 0;
                    g.progress = i32::from(done);
                    done
                }
                _ => false,
            };
            if met && !g.completed {
                g.completed = true;
                g.completed_tick = Some(self.tick);
                completed_now.push((g.id, g.title));
            }
        }
        for (gid, title) in completed_now {
            self.push_event("goal_completed", u64::from(gid), None, title.to_owned());
        }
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
