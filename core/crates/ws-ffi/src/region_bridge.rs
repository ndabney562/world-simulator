//! Additive C ABI exports for global [`ws_sim::region::RegionSimulation`] instances (ADR 0041).

use crate::{
    Diagnostic, INVALID_ARGUMENT, OK, PANIC, POISONED, STEP_FAILED, WsStatus, thread_error,
};
use std::panic::{AssertUnwindSafe, catch_unwind};
use ws_sim::SimTime;
use ws_sim::region::{AgentLod, RegionCamera, RegionIntervention, RegionSimulation};
use ws_world::region::{BuildingUse, RegionTile};

const PDEG: f64 = 1_000_000_000_000.0;

/// Opaque native handle owning a [`RegionSimulation`].
pub struct WsRegionHandle {
    sim: RegionSimulation,
    origin_lat_deg: f64,
    origin_lon_deg: f64,
    building_uses: std::collections::BTreeMap<u64, (f32, u32, u32)>,
    poisoned: bool,
    diagnostic: Diagnostic,
}

/// Summary metrics for a [`RegionSimulation`] at the current committed tick.
#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
pub struct WsRegionSummary {
    /// Committed 1-minute tick count.
    pub tick: u64,
    /// Current simulation time in microseconds since J2000 epoch.
    pub sim_time_us: i64,
    /// Total simulated residents.
    pub total_residents: u32,
    /// Residents currently at L1 active LOD.
    pub l1_count: u32,
    /// Residents currently at L2 aggregate LOD.
    pub l2_count: u32,
    /// Residents currently commuting outside buildings.
    pub in_transit: u32,
    /// Residents currently ill.
    pub sick_count: u32,
    /// Mean societal order/stability score (-100..=100).
    pub order_score: i32,
    /// Nonzero when a storm is active.
    pub storm_active: u32,
    /// Deterministic 64-bit FNV-1a state digest.
    pub state_hash: u64,
    /// Region origin latitude in WGS84 degrees.
    pub origin_lat_deg: f64,
    /// Region origin longitude in WGS84 degrees.
    pub origin_lon_deg: f64,
}

/// One resident record streamed over FFI for rendering.
#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
pub struct WsRegionAgent {
    /// Entity raw ID.
    pub id: u64,
    /// Local east position in metres.
    pub east_m: f32,
    /// Local north position in metres.
    pub north_m: f32,
    /// 0 = L1Active, 1 = L2Aggregate.
    pub lod: u32,
    /// Activity enum index.
    pub activity: u32,
    /// Health 0..=100.
    pub health: u32,
    /// Stability -100..=100.
    pub stability: i32,
}

/// BuildingUse enum index, residential units, and occupancy.
#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
pub struct WsRegionBuilding {
    /// Building `source_id`.
    pub source_id: u64,
    /// Local east centroid in metres.
    pub east_m: f32,
    /// Local north centroid in metres.
    pub north_m: f32,
    /// Roof height in metres.
    pub height_m: f32,
    /// Current resident occupancy.
    pub occupancy: u32,
    /// BuildingUse enum index.
    pub use_kind: u32,
    /// Residential units in building.
    pub residential_units: u32,
}

/// Aggregated demographic, economic, and goal metrics for a [`RegionSimulation`].
#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
pub struct WsRegionSocietyStats {
    /// Total households in the region.
    pub household_count: u32,
    /// Total employed residents.
    pub employed_count: u32,
    /// Total student residents.
    pub student_count: u32,
    /// Total retired or preschool residents.
    pub retired_or_home_count: u32,
    /// Median household savings in cents.
    pub median_savings_cents: i64,
    /// Households with high stress or negative savings.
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

/// One societal order/disorder goal streamed over FFI.
#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct WsRegionGoal {
    /// Stable 1-based goal ID.
    pub id: u32,
    /// Goal kind (`1=ReachOrder`, `2=TriggerDisorder`, `3=ContainOutbreak`, `4=WeatherTheStorm`).
    pub kind: u32,
    /// Polarity (`1`=Order, `-1`=Disorder, `0`=Resilience).
    pub polarity: i32,
    /// Nonzero when completed.
    pub completed: u32,
    /// Current progress value.
    pub progress: i32,
    /// Target value.
    pub target: i32,
    /// UTF-8 zero-padded goal title.
    pub title: [u8; 48],
    /// UTF-8 zero-padded goal description.
    pub description: [u8; 80],
}

impl Default for WsRegionGoal {
    fn default() -> Self {
        Self {
            id: 0,
            kind: 0,
            polarity: 0,
            completed: 0,
            progress: 0,
            target: 0,
            title: [0; 48],
            description: [0; 80],
        }
    }
}

/// One causal history event streamed over FFI.
#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct WsRegionEvent {
    /// Monotonic 1-based sequence number.
    pub seq: u64,
    /// Simulation tick when recorded.
    pub tick: u64,
    /// Subject building or resident raw ID.
    pub subject: u64,
    /// Root intervention sequence number (`0` if root event).
    pub cause_seq: u64,
    /// UTF-8 zero-padded event category label.
    pub kind: [u8; 32],
    /// UTF-8 zero-padded factual detail.
    pub detail: [u8; 96],
}

impl Default for WsRegionEvent {
    fn default() -> Self {
        Self {
            seq: 0,
            tick: 0,
            subject: 0,
            cause_seq: 0,
            kind: [0; 32],
            detail: [0; 96],
        }
    }
}

fn copy_utf8_trunc(dst: &mut [u8], src: &str) {
    dst.fill(0);
    if dst.is_empty() {
        return;
    }
    let bytes = src.as_bytes();
    let mut len = bytes.len().min(dst.len());
    while len > 0 && !src.is_char_boundary(len) {
        len -= 1;
    }
    dst[..len].copy_from_slice(&bytes[..len]);
}

fn use_code(u: BuildingUse) -> u32 {
    match u {
        BuildingUse::Residential => 0,
        BuildingUse::Commercial => 1,
        BuildingUse::MixedUse => 2,
        BuildingUse::Civic => 3,
        BuildingUse::Industrial => 4,
        BuildingUse::Other => 5,
    }
}

fn with_handle<F>(handle: *mut WsRegionHandle, f: F) -> WsStatus
where
    F: FnOnce(&mut WsRegionHandle) -> WsStatus,
{
    if handle.is_null() {
        thread_error("null region handle");
        return INVALID_ARGUMENT;
    }
    // SAFETY: Caller passes a handle created by `ws_region_create` and owned exclusively.
    let h = unsafe { &mut *handle };
    if h.poisoned {
        thread_error("region handle is poisoned");
        return POISONED;
    }
    match catch_unwind(AssertUnwindSafe(|| f(h))) {
        Ok(status) => status,
        Err(_) => {
            h.poisoned = true;
            h.diagnostic.set("panic inside region handle");
            thread_error("panic inside region handle");
            PANIC
        }
    }
}

/// Creates a new [`WsRegionHandle`] from UTF-8 `RegionTile` v1 JSON bytes.
///
/// # Safety
/// `json_ptr` must point to `json_len` valid UTF-8 bytes and `out_handle` must be writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_region_create(
    json_ptr: *const u8,
    json_len: usize,
    seed: u64,
    start_time_us: i64,
    out_handle: *mut *mut WsRegionHandle,
) -> WsStatus {
    if json_ptr.is_null() || out_handle.is_null() || json_len == 0 {
        thread_error("null or empty argument to ws_region_create");
        return INVALID_ARGUMENT;
    }
    match catch_unwind(AssertUnwindSafe(|| {
        // SAFETY: Caller guarantees `json_ptr..json_ptr+json_len` is readable.
        let bytes = unsafe { std::slice::from_raw_parts(json_ptr, json_len) };
        let Ok(json_str) = std::str::from_utf8(bytes) else {
            thread_error("region JSON is not valid UTF-8");
            return INVALID_ARGUMENT;
        };
        let tile = match RegionTile::from_json(json_str) {
            Ok(t) => t,
            Err(e) => {
                thread_error(&e.to_string());
                return INVALID_ARGUMENT;
            }
        };
        let origin_lat_deg = tile.metadata.origin.lat_pdeg as f64 / PDEG;
        let origin_lon_deg = tile.metadata.origin.lon_pdeg as f64 / PDEG;
        let mut building_uses = std::collections::BTreeMap::new();
        for b in &tile.buildings {
            building_uses.insert(
                b.source_id,
                (
                    (b.height_mm as f32) / 1000.0,
                    use_code(b.use_kind),
                    b.residential_units,
                ),
            );
        }
        let sim = match RegionSimulation::new(
            tile,
            seed,
            SimTime::from_micros_since_epoch(start_time_us),
        ) {
            Ok(s) => s,
            Err(e) => {
                thread_error(&e.to_string());
                return INVALID_ARGUMENT;
            }
        };
        let boxed = Box::new(WsRegionHandle {
            sim,
            origin_lat_deg,
            origin_lon_deg,
            building_uses,
            poisoned: false,
            diagnostic: Diagnostic::new(),
        });
        // SAFETY: `out_handle` was checked non-null.
        unsafe { *out_handle = Box::into_raw(boxed) };
        OK
    })) {
        Ok(status) => status,
        Err(_) => {
            thread_error("panic in ws_region_create");
            PANIC
        }
    }
}

/// Destroys a [`WsRegionHandle`] created by [`ws_region_create`].
///
/// # Safety
/// `handle` must be null or a live pointer returned by [`ws_region_create`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_region_destroy(handle: *mut WsRegionHandle) {
    if !handle.is_null() {
        // SAFETY: Pointer was allocated via `Box::into_raw` in `ws_region_create`.
        let _ = unsafe { Box::from_raw(handle) };
    }
}

/// Advances the region simulation by `ticks` 1-minute steps.
#[unsafe(no_mangle)]
pub extern "C" fn ws_region_step(handle: *mut WsRegionHandle, ticks: u32) -> WsStatus {
    if ticks > 10_080 {
        thread_error("tick step exceeds 1-week cap");
        return STEP_FAILED;
    }
    with_handle(handle, |h| {
        for _ in 0..ticks {
            h.sim.step();
        }
        OK
    })
}

/// Updates the camera interest region in local ENU metres.
#[unsafe(no_mangle)]
pub extern "C" fn ws_region_set_camera(
    handle: *mut WsRegionHandle,
    east_m: f64,
    north_m: f64,
    l1_radius_m: f64,
) -> WsStatus {
    if !east_m.is_finite() || !north_m.is_finite() || !l1_radius_m.is_finite() {
        thread_error("non-finite camera parameter");
        return INVALID_ARGUMENT;
    }
    with_handle(handle, |h| {
        h.sim.set_camera(RegionCamera {
            east_m,
            north_m,
            l1_radius_m,
        });
        OK
    })
}

/// Applies a grounded intervention (`kind`: 1=Storm, 2=Outbreak, 3=DeliverAid, 4=PowerOutage, 5=Calm, 6=Disrupt).
///
/// # Safety
/// `out_root_seq` may be null or writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_region_apply(
    handle: *mut WsRegionHandle,
    kind: u32,
    target_building: u64,
    duration_ticks: u32,
    out_root_seq: *mut u64,
) -> WsStatus {
    let intervention = match kind {
        1 => RegionIntervention::Storm { duration_ticks },
        2 => RegionIntervention::Outbreak {
            target_building,
            duration_ticks,
        },
        3 => RegionIntervention::DeliverAid { target_building },
        4 => RegionIntervention::PowerOutage {
            target_building,
            duration_ticks,
        },
        5 => RegionIntervention::Calm { target_building },
        6 => RegionIntervention::Disrupt { target_building },
        _ => {
            thread_error("unknown region intervention kind");
            return INVALID_ARGUMENT;
        }
    };
    with_handle(handle, |h| {
        let seq = h.sim.apply(intervention);
        if !out_root_seq.is_null() {
            // SAFETY: Caller supplied writable pointer.
            unsafe { *out_root_seq = seq };
        }
        OK
    })
}

/// Writes the current [`WsRegionSummary`].
///
/// # Safety
/// `out_summary` must be non-null and writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_region_summary(
    handle: *mut WsRegionHandle,
    out_summary: *mut WsRegionSummary,
) -> WsStatus {
    if out_summary.is_null() {
        thread_error("null out_summary");
        return INVALID_ARGUMENT;
    }
    with_handle(handle, |h| {
        let s = h.sim.snapshot();
        let summary = WsRegionSummary {
            tick: s.tick,
            sim_time_us: s.sim_time_us,
            total_residents: s.total_residents as u32,
            l1_count: s.l1_count as u32,
            l2_count: s.l2_count as u32,
            in_transit: s.in_transit as u32,
            sick_count: s.sick_count as u32,
            order_score: s.order_score,
            storm_active: u32::from(s.storm_active),
            state_hash: s.state_hash,
            origin_lat_deg: h.origin_lat_deg,
            origin_lon_deg: h.origin_lon_deg,
        };
        // SAFETY: `out_summary` was checked non-null.
        unsafe { *out_summary = summary };
        OK
    })
}

/// Copies up to `capacity` resident records into `out_agents`.
///
/// # Safety
/// `out_agents` must point to `capacity` writable [`WsRegionAgent`] slots, and `out_written` must be writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_region_fill_agents(
    handle: *mut WsRegionHandle,
    out_agents: *mut WsRegionAgent,
    capacity: u32,
    out_written: *mut u32,
) -> WsStatus {
    if out_agents.is_null() || out_written.is_null() {
        thread_error("null output pointer in ws_region_fill_agents");
        return INVALID_ARGUMENT;
    }
    with_handle(handle, |h| {
        let agents = h.sim.agents();
        let count = agents.len().min(capacity as usize);
        // SAFETY: Caller guarantees `capacity` writable slots at `out_agents`.
        let slice = unsafe { std::slice::from_raw_parts_mut(out_agents, count) };
        for (dst, src) in slice.iter_mut().zip(agents.iter().take(count)) {
            *dst = WsRegionAgent {
                id: src.id.raw(),
                east_m: src.east_m as f32,
                north_m: src.north_m as f32,
                lod: match src.lod {
                    AgentLod::L1Active => 0,
                    AgentLod::L2Aggregate => 1,
                },
                activity: src.activity as u32,
                health: u32::from(src.health),
                stability: i32::from(src.stability),
            };
        }
        // SAFETY: `out_written` checked non-null.
        unsafe { *out_written = count as u32 };
        OK
    })
}

/// Copies up to `capacity` building records into `out_buildings`.
///
/// # Safety
/// `out_buildings` must point to `capacity` writable [`WsRegionBuilding`] slots, and `out_written` must be writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_region_fill_buildings(
    handle: *mut WsRegionHandle,
    out_buildings: *mut WsRegionBuilding,
    capacity: u32,
    out_written: *mut u32,
) -> WsStatus {
    if out_buildings.is_null() || out_written.is_null() {
        thread_error("null output pointer in ws_region_fill_buildings");
        return INVALID_ARGUMENT;
    }
    with_handle(handle, |h| {
        let snap = h.sim.snapshot();
        let count = snap.occupancy_by_building.len().min(capacity as usize);
        // SAFETY: Caller guarantees `capacity` writable slots at `out_buildings`.
        let slice = unsafe { std::slice::from_raw_parts_mut(out_buildings, count) };
        for (dst, (&source_id, &occ)) in slice
            .iter_mut()
            .zip(snap.occupancy_by_building.iter().take(count))
        {
            let pos = h
                .sim
                .building_position(source_id)
                .unwrap_or(ws_sim::region::EnuMeters {
                    east: 0.0,
                    north: 0.0,
                    up: 0.0,
                });
            let (height_m, use_kind, residential_units) = h
                .building_uses
                .get(&source_id)
                .copied()
                .unwrap_or((8.0, 5, 0));
            *dst = WsRegionBuilding {
                source_id,
                east_m: pos.east as f32,
                north_m: pos.north as f32,
                height_m,
                occupancy: occ as u32,
                use_kind,
                residential_units,
            };
        }
        // SAFETY: `out_written` checked non-null.
        unsafe { *out_written = count as u32 };
        OK
    })
}

/// Writes the current [`WsRegionSocietyStats`].
///
/// # Safety
/// `out_stats` must be non-null and writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_region_society_stats(
    handle: *mut WsRegionHandle,
    out_stats: *mut WsRegionSocietyStats,
) -> WsStatus {
    if out_stats.is_null() {
        thread_error("null out_stats");
        return INVALID_ARGUMENT;
    }
    with_handle(handle, |h| {
        let s = h.sim.society_stats();
        let stats = WsRegionSocietyStats {
            household_count: s.household_count,
            employed_count: s.employed_count,
            student_count: s.student_count,
            retired_or_home_count: s.retired_or_home_count,
            median_savings_cents: s.median_savings_cents,
            distressed_households: s.distressed_households,
            active_outages: s.active_outages,
            goals_completed: s.goals_completed,
            goals_total: s.goals_total,
            event_count: s.event_count,
        };
        // SAFETY: `out_stats` was checked non-null.
        unsafe { *out_stats = stats };
        OK
    })
}

/// Copies up to `capacity` societal goals into `out_goals`.
///
/// # Safety
/// `out_goals` must point to `capacity` writable [`WsRegionGoal`] slots, and `out_written` must be writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_region_fill_goals(
    handle: *mut WsRegionHandle,
    out_goals: *mut WsRegionGoal,
    capacity: u32,
    out_written: *mut u32,
) -> WsStatus {
    if out_goals.is_null() || out_written.is_null() {
        thread_error("null output pointer in ws_region_fill_goals");
        return INVALID_ARGUMENT;
    }
    with_handle(handle, |h| {
        let goals = h.sim.goals();
        let count = goals.len().min(capacity as usize);
        // SAFETY: Caller guarantees `capacity` writable slots at `out_goals`.
        let slice = unsafe { std::slice::from_raw_parts_mut(out_goals, count) };
        for (dst, src) in slice.iter_mut().zip(goals.iter().take(count)) {
            let mut title = [0u8; 48];
            let mut description = [0u8; 80];
            copy_utf8_trunc(&mut title, src.title);
            copy_utf8_trunc(&mut description, src.description);
            *dst = WsRegionGoal {
                id: src.id,
                kind: src.kind,
                polarity: i32::from(src.polarity),
                completed: u32::from(src.completed),
                progress: src.progress,
                target: src.target,
                title,
                description,
            };
        }
        // SAFETY: `out_written` checked non-null.
        unsafe { *out_written = count as u32 };
        OK
    })
}

/// Copies up to `capacity` causal events into `out_events` in chronological order.
/// When `since_seq == 0`, returns up to the latest `capacity` events; otherwise returns events with `seq > since_seq`.
///
/// # Safety
/// `out_events` must point to `capacity` writable [`WsRegionEvent`] slots, and `out_written` must be writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_region_fill_events(
    handle: *mut WsRegionHandle,
    since_seq: u64,
    out_events: *mut WsRegionEvent,
    capacity: u32,
    out_written: *mut u32,
) -> WsStatus {
    if out_events.is_null() || out_written.is_null() {
        thread_error("null output pointer in ws_region_fill_events");
        return INVALID_ARGUMENT;
    }
    with_handle(handle, |h| {
        let events = h.sim.events();
        let cap = capacity as usize;
        let selected: Vec<_> = if since_seq == 0 {
            let start = events.len().saturating_sub(cap);
            events[start..].iter().collect()
        } else {
            events
                .iter()
                .filter(|e| e.seq > since_seq)
                .take(cap)
                .collect()
        };
        let count = selected.len();
        // SAFETY: Caller guarantees `capacity` writable slots at `out_events`.
        let slice = unsafe { std::slice::from_raw_parts_mut(out_events, count) };
        for (dst, src) in slice.iter_mut().zip(selected) {
            let mut kind = [0u8; 32];
            let mut detail = [0u8; 96];
            copy_utf8_trunc(&mut kind, src.kind);
            copy_utf8_trunc(&mut detail, &src.detail);
            *dst = WsRegionEvent {
                seq: src.seq,
                tick: src.tick,
                subject: src.subject,
                cause_seq: src.cause_seq.unwrap_or(0),
                kind,
                detail,
            };
        }
        // SAFETY: `out_written` checked non-null.
        unsafe { *out_written = count as u32 };
        OK
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn region_ffi_roundtrip_drives_tokyo_tile() {
        let path = format!(
            "{}/../../../data/regions/jp-tokyo-shibuya.tile.json",
            env!("CARGO_MANIFEST_DIR")
        );
        let json = std::fs::read(path).unwrap();
        let mut handle: *mut WsRegionHandle = std::ptr::null_mut();
        // SAFETY: `json` and `handle` are valid.
        let status =
            unsafe { ws_region_create(json.as_ptr(), json.len(), 71449, 0, &raw mut handle) };
        assert_eq!(status, OK);
        assert!(!handle.is_null());

        assert_eq!(ws_region_set_camera(handle, 0.0, 0.0, 60.0), OK);
        assert_eq!(ws_region_step(handle, 60), OK);
        let mut seq = 0u64;
        // SAFETY: `seq` is writable.
        assert_eq!(
            unsafe { ws_region_apply(handle, 1, 0, 20, &raw mut seq) },
            OK
        );
        assert!(seq > 0);

        let mut summary = WsRegionSummary::default();
        // SAFETY: `summary` is writable.
        assert_eq!(unsafe { ws_region_summary(handle, &raw mut summary) }, OK);
        assert_eq!(summary.tick, 60);
        assert!(summary.total_residents >= 400);
        assert_eq!(summary.l1_count + summary.l2_count, summary.total_residents);
        assert_eq!(summary.storm_active, 1);

        let mut buildings = vec![WsRegionBuilding::default(); 64];
        let mut b_count = 0u32;
        // SAFETY: `buildings` has 64 slots.
        assert_eq!(
            unsafe {
                ws_region_fill_buildings(handle, buildings.as_mut_ptr(), 64, &raw mut b_count)
            },
            OK
        );
        assert_eq!(b_count, 24);

        let mut agents = vec![WsRegionAgent::default(); 1024];
        let mut a_count = 0u32;
        // SAFETY: `agents` has 1024 slots.
        assert_eq!(
            unsafe { ws_region_fill_agents(handle, agents.as_mut_ptr(), 1024, &raw mut a_count) },
            OK
        );
        assert_eq!(a_count, summary.total_residents);

        let target_building = buildings[0].source_id;
        // SAFETY: `seq` is writable.
        assert_eq!(
            unsafe { ws_region_apply(handle, 5, target_building, 0, &raw mut seq) },
            OK
        );
        // SAFETY: `seq` is writable.
        assert_eq!(
            unsafe { ws_region_apply(handle, 6, target_building, 0, &raw mut seq) },
            OK
        );

        let mut stats = WsRegionSocietyStats::default();
        // SAFETY: `stats` is writable.
        assert_eq!(
            unsafe { ws_region_society_stats(handle, &raw mut stats) },
            OK
        );
        assert!(stats.household_count > 0);
        assert_eq!(stats.goals_total, 4);
        assert!(stats.event_count >= 6);

        let mut goals = vec![WsRegionGoal::default(); 8];
        let mut g_count = 0u32;
        // SAFETY: `goals` has 8 slots.
        assert_eq!(
            unsafe { ws_region_fill_goals(handle, goals.as_mut_ptr(), 8, &raw mut g_count) },
            OK
        );
        assert_eq!(g_count, 4);

        let mut events = vec![WsRegionEvent::default(); 16];
        let mut e_count = 0u32;
        // SAFETY: `events` has 16 slots.
        assert_eq!(
            unsafe { ws_region_fill_events(handle, 0, events.as_mut_ptr(), 16, &raw mut e_count) },
            OK
        );
        assert!(e_count >= 6);

        // SAFETY: `handle` was created above.
        unsafe { ws_region_destroy(handle) };
    }
}
