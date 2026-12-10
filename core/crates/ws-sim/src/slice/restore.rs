//! Rebuilding a [`SliceSimulation`] from saved parts (ADR 0036).
//!
//! Loading restores canonical state directly and never replays the journal.
//! Derived indices are rebuilt, and every invariant the running slice keeps
//! is checked before the simulation is returned, so a corrupt save is an error
//! and never a half-valid world.

use core::fmt;

use ws_ecs::EntityId;
use ws_events::{Event, EventError, EventStore};
use ws_life::Schedules;
use ws_life::behavior::{Behavior, ResidentStateSnapshot, StormWindow};
use ws_life::lod::{CameraInterest, Controller, Mode};
use ws_rng::{Purpose, SipHasher24};
use ws_time::SimTime;
use ws_world::slice::population::PopulatedSlice;
use ws_world::slice::vitals::VitalState;

use super::god::God;
use super::illness::{Episode, Illness};
use super::powers::{Gathering, Powers, Storm};
use super::{
    Operation, OperationRecord, SliceConfig, SliceError, SliceSimulation, error_tag, lod_error,
};
use crate::Clock;

/// The canonical state of a [`SliceSimulation`]: everything a slice save stores.
#[derive(Debug, Clone, PartialEq)]
pub struct SliceParts {
    /// Pinned slice configuration.
    pub config: SliceConfig,
    /// Simulation clock.
    pub clock: Clock,
    /// Authoritative resident vitals.
    pub vitals: Vec<(EntityId, VitalState)>,
    /// Active and past finite illness episodes.
    pub episodes: Vec<Episode>,
    /// Canonical resident behavior driving states.
    pub behavior_states: Vec<ResidentStateSnapshot>,
    /// Coarse camera interest.
    pub camera: Option<CameraInterest>,
    /// Node representation modes and changed_at timestamps.
    pub nodes: Vec<(EntityId, Mode, SimTime)>,
    /// Every committed slice event, in commit order.
    pub events: Vec<Event>,
    /// Compacted event-history prefix metadata `(base_id, base_ordinal, base_digest)`.
    pub events_base: (u64, u64, u64),
    /// Session operation records.
    pub operations: Vec<OperationRecord>,
    /// Active storm episode (ADR 0038 §3).
    pub storm: Option<Storm>,
    /// `ws-life` storm window, retained after the episode until every hold
    /// has rejoined.
    pub storm_window: Option<StormWindow>,
    /// Active gathering episode (ADR 0038 §4).
    pub gathering: Option<Gathering>,
    /// Resident faith and the day's goals (ADR 0039 §4). None restores
    /// faith 0 and the restored day's generated goals; every save holds it.
    pub god: Option<God>,
}

/// Why saved slice parts do not form a valid slice simulation.
#[derive(Debug, Clone, PartialEq)]
pub enum SliceRestoreError {
    /// Domain or simulation error during baseline generation or invariant check.
    Simulation(SliceError),
    /// Factual event history failed to reconstruct.
    History(EventError),
    /// A structural, roster, or schema invariant is violated.
    Corrupt(&'static str),
}

impl fmt::Display for SliceRestoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Simulation(e) => write!(f, "slice simulation restore error: {e}"),
            Self::History(e) => write!(f, "slice event history error: {e}"),
            Self::Corrupt(msg) => write!(f, "corrupt slice save: {msg}"),
        }
    }
}

impl std::error::Error for SliceRestoreError {}

impl From<SliceError> for SliceRestoreError {
    fn from(e: SliceError) -> Self {
        Self::Simulation(e)
    }
}

impl SliceSimulation {
    /// Extracts canonical state for saving.
    #[must_use]
    pub fn to_parts(&self) -> SliceParts {
        let vitals = self.vitals.iter().map(|(id, v)| (id, *v)).collect();
        let episodes = self.illness.episodes().to_vec();
        let behavior_states = self.behavior.resident_states().collect();
        let nodes = self
            .lod
            .nodes()
            .iter()
            .map(|n| (n.building, n.mode, n.changed_at))
            .collect();
        SliceParts {
            config: self.config,
            clock: self.clock.clone(),
            vitals,
            episodes,
            behavior_states,
            camera: self.lod.camera(),
            nodes,
            events: self.events.records().to_vec(),
            events_base: self.events.base_state(),
            operations: self.operations.clone(),
            storm: self.powers.storm,
            storm_window: self.behavior.storm(),
            gathering: self.powers.gathering,
            god: Some(self.god.clone()),
        }
    }

    /// Rebuilds a real-slice simulation directly from saved parts.
    ///
    /// # Errors
    ///
    /// [`SliceRestoreError`] if the parts do not form a valid, coherent slice simulation.
    pub fn from_parts(parts: SliceParts) -> Result<Self, SliceRestoreError> {
        let SliceParts {
            config,
            clock,
            vitals,
            episodes,
            behavior_states,
            camera,
            nodes,
            events,
            events_base,
            operations,
            storm,
            storm_window,
            gathering,
            god,
        } = parts;

        if !clock.base_step().is_tick_start(config.start)
            || !clock.base_step().is_tick_start(config.schedule_epoch)
            || !clock.base_step().is_tick_start(clock.now())
        {
            return Err(SliceRestoreError::Simulation(SliceError::Grid));
        }

        let population = PopulatedSlice::new(config.seed)
            .map_err(|e| SliceRestoreError::Simulation(SliceError::Population(e)))?;

        let vitals = ws_world::slice::vitals::Vitals::from_rows(&population, vitals).ok_or(
            SliceRestoreError::Corrupt("saved vitals do not match population roster"),
        )?;

        let schedules = Schedules::new(&population, config.schedule_epoch)
            .map_err(|e| SliceRestoreError::Simulation(SliceError::Destination(e)))?;

        let behavior = Behavior::from_saved_states(
            &population,
            &schedules,
            &behavior_states,
            clock.now(),
            storm_window,
        )
        .map_err(|e| SliceRestoreError::Simulation(SliceError::Behavior(e)))?;

        let lod = Controller::from_saved_parts(
            &population,
            &behavior,
            config.schedule_epoch,
            camera,
            &nodes,
        )
        .map_err(|e| SliceRestoreError::Simulation(lod_error(e)))?;

        let known = population
            .world()
            .buildings()
            .ids()
            .iter()
            .chain(population.households().ids())
            .chain(population.residents().ids())
            .chain(population.workplaces().ids())
            .copied()
            .collect();

        let events = EventStore::from_compacted_records(
            known,
            events_base.0,
            events_base.1,
            events_base.2,
            &events,
        )
        .map_err(SliceRestoreError::History)?;

        if storm.is_some() && gathering.is_some() {
            return Err(SliceRestoreError::Corrupt(
                "storm and gathering cannot both be active",
            ));
        }
        if let Some(w) = storm_window
            && w.root == 0
        {
            return Err(SliceRestoreError::Corrupt(
                "saved storm window root must be nonzero",
            ));
        }
        if let Some(s) = storm {
            if s.root.0 == 0 {
                return Err(SliceRestoreError::Corrupt(
                    "saved storm root must be nonzero",
                ));
            }
            if s.start >= s.end {
                return Err(SliceRestoreError::Corrupt(
                    "saved storm start must precede end",
                ));
            }
            if !storm_window.is_some_and(|w| w.root == s.root.0 && w.end == s.end) {
                return Err(SliceRestoreError::Corrupt(
                    "saved storm disagrees with storm window",
                ));
            }
        }
        if let Some(g) = gathering {
            if g.root.0 == 0 {
                return Err(SliceRestoreError::Corrupt(
                    "saved gathering root must be nonzero",
                ));
            }
            if g.start >= g.end {
                return Err(SliceRestoreError::Corrupt(
                    "saved gathering start must precede end",
                ));
            }
            if !population
                .world()
                .buildings()
                .get(g.building)
                .is_some_and(|b| b.residential_units > 0)
            {
                return Err(SliceRestoreError::Corrupt(
                    "saved gathering building is not a residential building",
                ));
            }
            let mut prev: Option<EntityId> = None;
            for &(id, _) in g.attendees() {
                if population.residents().get(id).is_none() {
                    return Err(SliceRestoreError::Corrupt(
                        "saved gathering attendee is not in population",
                    ));
                }
                if prev.is_some_and(|p| p >= id) {
                    return Err(SliceRestoreError::Corrupt(
                        "saved gathering attendees must be strictly ascending",
                    ));
                }
                prev = Some(id);
            }
            if usize::try_from(g.joined).is_ok_and(|j| j > g.attendees().len())
                || usize::try_from(g.joined).is_err()
            {
                return Err(SliceRestoreError::Corrupt(
                    "saved gathering joined count exceeds attendees",
                ));
            }
        }
        let mut active_ill = Vec::new();
        for e in &episodes {
            if e.root.0 == 0 || e.illness.0 == 0 {
                return Err(SliceRestoreError::Corrupt(
                    "saved illness episode has zero event id",
                ));
            }
            if population.residents().get(e.resident).is_none() {
                return Err(SliceRestoreError::Corrupt(
                    "saved illness resident is not in population",
                ));
            }
            if e.start >= e.end {
                return Err(SliceRestoreError::Corrupt(
                    "saved illness start must precede end",
                ));
            }
            if !e.recovered {
                if active_ill.contains(&e.resident) {
                    return Err(SliceRestoreError::Corrupt(
                        "duplicate active illness episode for resident",
                    ));
                }
                active_ill.push(e.resident);
            }
        }

        let illness = Illness::from_episodes(episodes);

        let next_change = schedules.next_change(clock.now());

        // Reconstruct operation hash from operation history.
        let mut operation_hash =
            SipHasher24::new(0, Purpose::new("ws-sim/slice-operations").value());
        // Reconstruct host pacing independently of world evolution. Historical
        // HostElapsed digests contain that call's remainder, not the final one.
        let mut history_clock =
            Clock::new(clock.start(), clock.base_step(), clock.max_steps_per_call());
        for record in &operations {
            if record.report.error.is_some() != record.stop.is_some() {
                return Err(SliceRestoreError::Corrupt(
                    "saved error checkpoint metadata is missing or unexpected",
                ));
            }
            if !matches!(
                record.operation,
                Operation::Steps(_) | Operation::HostElapsed(_)
            ) && record.report.committed != 0
            {
                return Err(SliceRestoreError::Corrupt(
                    "non-stepping operation reports committed ticks",
                ));
            }
            match record.operation {
                Operation::Afflict {
                    resident,
                    severity,
                    duration_us,
                } => {
                    operation_hash.write_words(&[
                        7,
                        resident.raw(),
                        u64::from(severity),
                        duration_us,
                    ]);
                }
                Operation::Bless { resident } => {
                    operation_hash.write_words(&[8, resident.raw()]);
                }
                Operation::Storm { duration_us } => {
                    operation_hash.write_words(&[9, duration_us]);
                }
                Operation::Gather {
                    building,
                    duration_us,
                } => {
                    operation_hash.write_words(&[10, building.raw(), duration_us]);
                }
                Operation::Whisper { resident, positive } => {
                    operation_hash.write_words(&[11, resident.raw(), u64::from(positive)]);
                }
                Operation::CameraInterest(c) => {
                    operation_hash.write_words(&[
                        6,
                        c.center.east as u64,
                        c.center.north as u64,
                        c.radius_mm,
                    ]);
                }
                Operation::SetDetail { resident, level } => {
                    operation_hash.write_words(&[5, resident.raw(), level as u64]);
                }
                Operation::SetScale(scale) => {
                    history_clock.set_scale(scale);
                    operation_hash.write_words(&[1, u64::from(scale.multiplier())]);
                }
                Operation::Steps(requested) => {
                    if record.report.committed > requested
                        || (record.report.error.is_none() && record.report.committed != requested)
                    {
                        return Err(SliceRestoreError::Corrupt(
                            "inconsistent saved step outcome",
                        ));
                    }
                    for _ in 0..record.report.committed {
                        history_clock
                            .step()
                            .map_err(|_| SliceRestoreError::Corrupt("saved steps overflow"))?;
                        operation_hash.write_u64(0);
                    }
                }
                Operation::HostElapsed(elapsed) => {
                    operation_hash.write_words(&[2, elapsed]);
                    let mut target = history_clock.clone();
                    match target.advance_by_host_elapsed(elapsed) {
                        Ok(due)
                            if record.report.error.is_none()
                                && u64::from(due) == record.report.committed =>
                        {
                            history_clock = target;
                        }
                        Ok(due)
                            if record.report.error.is_some()
                                && record.report.committed < u64::from(due) =>
                        {
                            // Failed calls keep their PRE-call pacing remainder,
                            // while retaining only their committed physical prefix.
                            for _ in 0..record.report.committed {
                                history_clock.step().map_err(|_| {
                                    SliceRestoreError::Corrupt("saved prefix overflows")
                                })?;
                            }
                        }
                        Err(_)
                            if record.report.error == Some(SliceError::TimeOverflow)
                                && record.report.committed == 0 => {}
                        _ => {
                            return Err(SliceRestoreError::Corrupt(
                                "inconsistent saved host outcome",
                            ));
                        }
                    }
                    for _ in 0..record.report.committed {
                        operation_hash.write_u64(0);
                    }
                    let pending = history_clock.pending_micros();
                    if record
                        .stop
                        .is_some_and(|stop| stop.pending_micros != pending)
                    {
                        return Err(SliceRestoreError::Corrupt(
                            "saved stop remainder disagrees with history",
                        ));
                    }
                    operation_hash.write_words(&[3, record.report.committed, pending]);
                }
            }
            if let (Some(error), Some(stop)) = (record.report.error, record.stop) {
                if stop.tick != history_clock.steps()
                    || stop.pending_micros != history_clock.pending_micros()
                {
                    return Err(SliceRestoreError::Corrupt(
                        "saved error checkpoint disagrees with clock history",
                    ));
                }
                operation_hash.write_words(&[
                    4,
                    error_tag(error),
                    stop.tick,
                    stop.state,
                    stop.events,
                    stop.pending_micros,
                ]);
            }
        }

        if history_clock != clock {
            return Err(SliceRestoreError::Corrupt(
                "saved clock disagrees with operation history",
            ));
        }

        let god = match god {
            // Formats 4 and 5: faith 0 and the restored day's goals (ADR 0039 §4).
            None => super::fresh_god(config, &population, &vitals, clock.now()),
            Some(god) => {
                let ids = population.residents().ids();
                if god.faith().len() != ids.len()
                    || god.faith().iter().any(|(id, _)| !ids.contains(id))
                {
                    return Err(SliceRestoreError::Corrupt(
                        "saved faith does not match the resident roster",
                    ));
                }
                if god.goals().day != super::god::day_of(clock.now(), config.schedule_epoch) {
                    return Err(SliceRestoreError::Corrupt(
                        "saved goal day disagrees with the clock",
                    ));
                }
                if god.gathering().is_some_and(|(b, _)| {
                    population
                        .world()
                        .buildings()
                        .get(b)
                        .is_none_or(|b| b.residential_units == 0)
                }) {
                    return Err(SliceRestoreError::Corrupt(
                        "saved goal gathering is not a featured residential building",
                    ));
                }
                god
            }
        };
        let mut sim = Self {
            config,
            population,
            vitals,
            illness,
            // Format 4 holds no block power, so both are None there.
            powers: Powers { storm, gathering },
            god,
            schedules,
            behavior,
            lod,
            clock,
            events,
            next_change,
            operations,
            operation_hash,
            #[cfg(test)]
            fail_tick: None,
            #[cfg(test)]
            fail_behavior_tick: None,
            #[cfg(test)]
            fail_after_behavior_tick: None,
            #[cfg(test)]
            fail_controller_tick: None,
        };

        // Rebuild derived consequence groups index from committed history.
        sim.rebuild_consequence_index()
            .map_err(SliceRestoreError::Simulation)?;

        Ok(sim)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ws_life::navigation::Point;

    #[test]
    fn slice_parts_round_trip_reproduces_state_hash_checkpoints_and_future_stepping() {
        let config =
            SliceConfig::calendar_aligned_v1(42, SimTime::from_micros_since_epoch(1_000_000_000))
                .unwrap();
        let mut sim = SliceSimulation::new(config).unwrap();

        // Advance 25 steps
        sim.apply(Operation::Steps(25)).unwrap();

        // Afflict one resident
        let resident = sim.population().residents().ids()[0];
        sim.apply(Operation::Afflict {
            resident,
            severity: 6,
            duration_us: 10_000_000,
        })
        .unwrap();

        // Set camera interest
        sim.apply(Operation::CameraInterest(CameraInterest {
            center: Point {
                east: 10_000,
                north: 20_000,
            },
            radius_mm: 50_000,
        }))
        .unwrap();

        // Advance 25 more steps
        sim.apply(Operation::Steps(25)).unwrap();

        let parts = sim.to_parts();
        let mut restored = SliceSimulation::from_parts(parts).expect("round trip from parts");

        assert_eq!(restored.state_hash(), sim.state_hash());
        assert_eq!(restored.checkpoint(), sim.checkpoint());
        assert_eq!(restored.operation_digest(), sim.operation_digest());
        assert_eq!(restored.events().digest(), sim.events().digest());

        // Step both identically and assert future hashes match
        for _ in 0..50 {
            sim.step().unwrap();
            restored.step().unwrap();
            assert_eq!(restored.state_hash(), sim.state_hash());
        }
    }
    fn paced(config: SliceConfig) -> SliceSimulation {
        let mut sim = SliceSimulation::new(config).unwrap();
        sim.apply(Operation::HostElapsed(90_000)).unwrap();
        sim
    }
    fn config(start: i64) -> SliceConfig {
        SliceConfig {
            seed: 42,
            start: SimTime::from_micros_since_epoch(start),
            schedule_epoch: SimTime::EPOCH,
        }
    }
    #[test]
    fn restore_retains_failed_host_prefix_and_pre_call_remainder() {
        let mut sim = paced(config(0));
        sim.fail_tick = Some(3);
        let report = sim.apply(Operation::HostElapsed(1_000_123)).unwrap();
        assert_eq!(report.committed, 2);
        assert!(report.error.is_some());
        let restored = SliceSimulation::from_parts(sim.to_parts()).unwrap();
        assert_eq!(restored.clock(), sim.clock());
        assert_eq!(restored.operation_digest(), sim.operation_digest());
        assert_eq!(restored.checkpoint(), sim.checkpoint());
    }
    #[test]
    fn restore_retains_host_overflow_and_rejects_forged_outcomes_or_clock() {
        let max = i64::MAX / 100_000 * 100_000;
        let mut sim = paced(config(max - 100_000));
        let report = sim.apply(Operation::HostElapsed(u64::MAX)).unwrap();
        assert_eq!(report.error, Some(SliceError::TimeOverflow));
        let restored = SliceSimulation::from_parts(sim.to_parts()).unwrap();
        assert_eq!(restored.clock(), sim.clock());
        assert_eq!(restored.operation_digest(), sim.operation_digest());
        let mut parts = sim.to_parts();
        parts.operations.last_mut().unwrap().report.committed = 1;
        assert!(SliceSimulation::from_parts(parts).is_err());
        let mut parts = paced(config(0)).to_parts();
        parts.clock.set_scale(crate::TimeScale::X10);
        assert!(SliceSimulation::from_parts(parts).is_err());
        let mut parts = paced(config(0)).to_parts();
        parts.operations.last_mut().unwrap().report.committed = u64::MAX;
        assert!(SliceSimulation::from_parts(parts).is_err());
    }

    #[test]
    fn from_parts_rejects_semantically_invalid_storm_gathering_and_illness_state() {
        use super::super::powers::Phase;
        use ws_events::EventId;

        let base = paced(config(0));
        let resident = base.population().residents().ids()[0];
        let resident2 = base.population().residents().ids()[1];
        let res_building = base
            .population()
            .world()
            .buildings()
            .iter()
            .find(|(_, b)| b.residential_units > 0)
            .unwrap()
            .0;
        let non_res_building = base
            .population()
            .world()
            .buildings()
            .iter()
            .find(|(_, b)| b.residential_units == 0)
            .map(|(id, _)| id);

        let start = SimTime::from_micros_since_epoch(0);
        let end = SimTime::from_micros_since_epoch(1_000_000);
        let valid_storm = Storm {
            root: EventId(1),
            start,
            end,
            kept: 0,
        };
        let valid_window = StormWindow {
            root: 1,
            start,
            end,
        };
        let valid_gathering = Gathering::restore(
            res_building,
            EventId(2),
            start,
            end,
            1,
            &[(resident.min(resident2), Phase::Outbound)],
        )
        .unwrap();

        // 1. Both storm and gathering active.
        let mut p = base.to_parts();
        p.storm = Some(valid_storm);
        p.storm_window = Some(valid_window);
        p.gathering = Some(valid_gathering);
        assert_eq!(
            SliceSimulation::from_parts(p).unwrap_err(),
            SliceRestoreError::Corrupt("storm and gathering cannot both be active")
        );

        // 2. Storm window with zero root.
        let mut p = base.to_parts();
        p.storm_window = Some(StormWindow {
            root: 0,
            start,
            end,
        });
        assert_eq!(
            SliceSimulation::from_parts(p).unwrap_err(),
            SliceRestoreError::Corrupt("saved storm window root must be nonzero")
        );

        // 3. Storm disagrees with storm window.
        let mut p = base.to_parts();
        p.storm = Some(valid_storm);
        p.storm_window = Some(StormWindow {
            root: 99,
            start,
            end,
        });
        assert_eq!(
            SliceSimulation::from_parts(p).unwrap_err(),
            SliceRestoreError::Corrupt("saved storm disagrees with storm window")
        );

        // 4. Gathering with zero root, non-residential building, or unsorted attendees.
        let mut p = base.to_parts();
        p.gathering = Gathering::restore(res_building, EventId(0), start, end, 0, &[]);
        assert_eq!(
            SliceSimulation::from_parts(p).unwrap_err(),
            SliceRestoreError::Corrupt("saved gathering root must be nonzero")
        );

        if let Some(non_res) = non_res_building {
            let mut p = base.to_parts();
            p.gathering = Gathering::restore(non_res, EventId(2), start, end, 0, &[]);
            assert_eq!(
                SliceSimulation::from_parts(p).unwrap_err(),
                SliceRestoreError::Corrupt(
                    "saved gathering building is not a residential building"
                )
            );
        }

        let (lo, hi) = (resident.min(resident2), resident.max(resident2));
        let mut p = base.to_parts();
        p.gathering = Gathering::restore(
            res_building,
            EventId(2),
            start,
            end,
            0,
            &[(hi, Phase::Outbound), (lo, Phase::Outbound)],
        );
        assert_eq!(
            SliceSimulation::from_parts(p).unwrap_err(),
            SliceRestoreError::Corrupt("saved gathering attendees must be strictly ascending")
        );

        // 5. Illness episode with zero id, unknown resident, start >= end, or duplicate active.
        let valid_ep = Episode {
            resident,
            root: EventId(1),
            illness: EventId(2),
            severity: 3,
            start,
            end,
            return_at: None,
            recovered: false,
            returned: false,
            missed: 0,
            visited: false,
        };
        let mut p = base.to_parts();
        p.episodes = vec![Episode {
            root: EventId(0),
            ..valid_ep
        }];
        assert_eq!(
            SliceSimulation::from_parts(p).unwrap_err(),
            SliceRestoreError::Corrupt("saved illness episode has zero event id")
        );

        let mut p = base.to_parts();
        p.episodes = vec![Episode {
            resident: EntityId::procedural(999_999),
            ..valid_ep
        }];
        assert_eq!(
            SliceSimulation::from_parts(p).unwrap_err(),
            SliceRestoreError::Corrupt("saved illness resident is not in population")
        );

        let mut p = base.to_parts();
        p.episodes = vec![Episode {
            start: end,
            ..valid_ep
        }];
        assert_eq!(
            SliceSimulation::from_parts(p).unwrap_err(),
            SliceRestoreError::Corrupt("saved illness start must precede end")
        );

        let mut p = base.to_parts();
        p.episodes = vec![valid_ep, valid_ep];
        assert_eq!(
            SliceSimulation::from_parts(p).unwrap_err(),
            SliceRestoreError::Corrupt("duplicate active illness episode for resident")
        );
    }
}
