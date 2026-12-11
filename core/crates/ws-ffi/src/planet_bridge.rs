//! Additive C ABI exports for L4–L6 [`ws_sim::planet::PlanetSimulation`] (ADR 0041).

use crate::{
    Diagnostic, INVALID_ARGUMENT, OK, PANIC, POISONED, STEP_FAILED, WsStatus, thread_error,
};
use std::panic::{AssertUnwindSafe, catch_unwind};
use ws_sim::SimTime;
use ws_sim::planet::{PlanetIntervention, PlanetSimulation};

/// Opaque native handle owning a [`PlanetSimulation`].
pub struct WsPlanetHandle {
    sim: PlanetSimulation,
    poisoned: bool,
    diagnostic: Diagnostic,
}

/// Summary metrics for a [`PlanetSimulation`].
#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
pub struct WsPlanetSummary {
    /// Elapsed days since start.
    pub day: u64,
    /// Current simulation time in microseconds since J2000 epoch.
    pub sim_time_us: i64,
    /// Total conserved global population.
    pub total_population: u64,
    /// Population-weighted global order score (`-100..=100`).
    pub global_order: i32,
    /// Population-weighted GDP per capita in USD.
    pub global_gdp_per_capita: u32,
    /// Global temperature anomaly in millidegrees C.
    pub temp_anomaly_mdeg_c: i32,
    /// Active city pandemics.
    pub active_pandemics: u32,
    /// Total modeled cities.
    pub city_count: u32,
    /// Total corridors.
    pub corridor_count: u32,
    /// Completed planetary goals.
    pub goals_completed: u32,
    /// Total planetary goals.
    pub goals_total: u32,
    /// Total causal events recorded.
    pub event_count: u64,
    /// Deterministic 64-bit FNV-1a state digest.
    pub state_hash: u64,
}

/// One planetary city record streamed over FFI.
#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct WsPlanetCity {
    /// 1-based city ID.
    pub id: u32,
    /// Macro climate zone index.
    pub climate: u32,
    /// WGS84 latitude in degrees.
    pub lat_deg: f64,
    /// WGS84 longitude in degrees.
    pub lon_deg: f64,
    /// Simulated urban population.
    pub population: u64,
    /// Nominal GDP per capita in USD.
    pub gdp_per_capita_usd: u32,
    /// Societal order score (`-100..=100`).
    pub order_score: i32,
    /// Climate stress (`0..=100`).
    pub climate_stress: u32,
    /// Nonzero when pandemic is active in this city.
    pub pandemic_active: u32,
    /// Nonzero if a playable L0–L3 region tile is bundled.
    pub playable_tile: u32,
    /// UTF-8 zero-padded region ID.
    pub region_id: [u8; 32],
    /// UTF-8 zero-padded city name.
    pub name: [u8; 32],
}

impl Default for WsPlanetCity {
    fn default() -> Self {
        Self {
            id: 0,
            climate: 0,
            lat_deg: 0.0,
            lon_deg: 0.0,
            population: 0,
            gdp_per_capita_usd: 0,
            order_score: 0,
            climate_stress: 0,
            pandemic_active: 0,
            playable_tile: 0,
            region_id: [0; 32],
            name: [0; 32],
        }
    }
}

/// One planetary causal event record streamed over FFI.
#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct WsPlanetEvent {
    /// Monotonic 1-based sequence number.
    pub seq: u64,
    /// Simulation day when recorded.
    pub day: u64,
    /// Subject city or goal ID.
    pub subject: u64,
    /// Root intervention sequence number (`0` if root event).
    pub cause_seq: u64,
    /// UTF-8 zero-padded event category label.
    pub kind: [u8; 32],
    /// UTF-8 zero-padded factual detail.
    pub detail: [u8; 96],
}

impl Default for WsPlanetEvent {
    fn default() -> Self {
        Self {
            seq: 0,
            day: 0,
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

fn with_handle<F>(handle: *mut WsPlanetHandle, f: F) -> WsStatus
where
    F: FnOnce(&mut WsPlanetHandle) -> WsStatus,
{
    if handle.is_null() {
        thread_error("null planet handle");
        return INVALID_ARGUMENT;
    }
    // SAFETY: Caller passes an exclusively owned handle created by `ws_planet_create`.
    let h = unsafe { &mut *handle };
    if h.poisoned {
        thread_error("planet handle is poisoned");
        return POISONED;
    }
    match catch_unwind(AssertUnwindSafe(|| f(h))) {
        Ok(status) => status,
        Err(_) => {
            h.poisoned = true;
            h.diagnostic.set("panic inside planet handle");
            thread_error("panic inside planet handle");
            PANIC
        }
    }
}

/// Creates a new [`WsPlanetHandle`].
///
/// # Safety
/// `out_handle` must be non-null and writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_planet_create(
    seed: u64,
    start_time_us: i64,
    out_handle: *mut *mut WsPlanetHandle,
) -> WsStatus {
    if out_handle.is_null() {
        thread_error("null out_handle in ws_planet_create");
        return INVALID_ARGUMENT;
    }
    match catch_unwind(AssertUnwindSafe(|| {
        let sim = PlanetSimulation::new(seed, SimTime::from_micros_since_epoch(start_time_us));
        let boxed = Box::new(WsPlanetHandle {
            sim,
            poisoned: false,
            diagnostic: Diagnostic::new(),
        });
        // SAFETY: `out_handle` was checked non-null.
        unsafe { *out_handle = Box::into_raw(boxed) };
        OK
    })) {
        Ok(status) => status,
        Err(_) => {
            thread_error("panic in ws_planet_create");
            PANIC
        }
    }
}

/// Destroys a [`WsPlanetHandle`] created by [`ws_planet_create`].
///
/// # Safety
/// `handle` must be null or a live pointer returned by [`ws_planet_create`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_planet_destroy(handle: *mut WsPlanetHandle) {
    if !handle.is_null() {
        // SAFETY: Allocated via `Box::into_raw` in `ws_planet_create`.
        let _ = unsafe { Box::from_raw(handle) };
    }
}

/// Advances the planetary simulation by `days` days (capped at 3650 days per call).
#[unsafe(no_mangle)]
pub extern "C" fn ws_planet_step_days(handle: *mut WsPlanetHandle, days: u32) -> WsStatus {
    if days > 3650 {
        thread_error("day step exceeds 10-year cap");
        return STEP_FAILED;
    }
    with_handle(handle, |h| {
        h.sim.step_days(days);
        OK
    })
}

/// Applies a planetary intervention (`kind`: 1=Heatwave, 2=Pandemic, 3=GlobalAid, 4=EconomicShock, 5=ClimateAccord).
///
/// # Safety
/// `out_root_seq` may be null or writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_planet_apply(
    handle: *mut WsPlanetHandle,
    kind: u32,
    target_city: u32,
    param: i32,
    out_root_seq: *mut u64,
) -> WsStatus {
    let intervention = match kind {
        1 => PlanetIntervention::GlobalHeatwave {
            delta_mdeg_c: if param == 0 { 350 } else { param },
            duration_days: 30,
        },
        2 => PlanetIntervention::Pandemic {
            origin_city: target_city.max(1),
            duration_days: if param <= 0 { 30 } else { param as u32 },
        },
        3 => PlanetIntervention::GlobalAid { target_city },
        4 => PlanetIntervention::EconomicShock {
            origin_city: target_city.max(1),
        },
        5 => PlanetIntervention::ClimateAccord,
        _ => {
            thread_error("unknown planet intervention kind");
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

/// Writes the current [`WsPlanetSummary`].
///
/// # Safety
/// `out_summary` must be non-null and writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_planet_summary(
    handle: *mut WsPlanetHandle,
    out_summary: *mut WsPlanetSummary,
) -> WsStatus {
    if out_summary.is_null() {
        thread_error("null out_summary");
        return INVALID_ARGUMENT;
    }
    with_handle(handle, |h| {
        let s = h.sim.snapshot();
        let summary = WsPlanetSummary {
            day: s.day,
            sim_time_us: s.sim_time_us,
            total_population: s.total_population,
            global_order: s.global_order,
            global_gdp_per_capita: s.global_gdp_per_capita,
            temp_anomaly_mdeg_c: s.temp_anomaly_mdeg_c,
            active_pandemics: s.active_pandemics,
            city_count: s.city_count,
            corridor_count: s.corridor_count,
            goals_completed: s.goals_completed,
            goals_total: s.goals_total,
            event_count: s.event_count,
            state_hash: s.state_hash,
        };
        // SAFETY: Checked non-null.
        unsafe { *out_summary = summary };
        OK
    })
}

/// Copies up to `capacity` city records into `out_cities`.
///
/// # Safety
/// `out_cities` must point to `capacity` writable [`WsPlanetCity`] slots, and `out_written` must be writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_planet_fill_cities(
    handle: *mut WsPlanetHandle,
    out_cities: *mut WsPlanetCity,
    capacity: u32,
    out_written: *mut u32,
) -> WsStatus {
    if out_cities.is_null() || out_written.is_null() {
        thread_error("null output pointer in ws_planet_fill_cities");
        return INVALID_ARGUMENT;
    }
    with_handle(handle, |h| {
        let cities = h.sim.cities();
        let count = cities.len().min(capacity as usize);
        // SAFETY: Caller guarantees `capacity` writable slots.
        let slice = unsafe { std::slice::from_raw_parts_mut(out_cities, count) };
        for (dst, src) in slice.iter_mut().zip(cities.iter().take(count)) {
            let mut region_id = [0u8; 32];
            let mut name = [0u8; 32];
            copy_utf8_trunc(&mut region_id, src.region_id);
            copy_utf8_trunc(&mut name, src.name);
            *dst = WsPlanetCity {
                id: src.id,
                climate: src.climate as u32,
                lat_deg: src.lat_deg,
                lon_deg: src.lon_deg,
                population: src.population,
                gdp_per_capita_usd: src.gdp_per_capita_usd,
                order_score: i32::from(src.order_score),
                climate_stress: u32::from(src.climate_stress),
                pandemic_active: u32::from(src.pandemic_days_remaining > 0),
                playable_tile: u32::from(src.playable_tile),
                region_id,
                name,
            };
        }
        // SAFETY: Checked non-null.
        unsafe { *out_written = count as u32 };
        OK
    })
}

/// Copies up to `capacity` causal planetary events into `out_events` in chronological order.
///
/// # Safety
/// `out_events` must point to `capacity` writable [`WsPlanetEvent`] slots, and `out_written` must be writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_planet_fill_events(
    handle: *mut WsPlanetHandle,
    since_seq: u64,
    out_events: *mut WsPlanetEvent,
    capacity: u32,
    out_written: *mut u32,
) -> WsStatus {
    if out_events.is_null() || out_written.is_null() {
        thread_error("null output pointer in ws_planet_fill_events");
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
        // SAFETY: Caller guarantees `capacity` writable slots.
        let slice = unsafe { std::slice::from_raw_parts_mut(out_events, count) };
        for (dst, src) in slice.iter_mut().zip(selected) {
            let mut kind = [0u8; 32];
            let mut detail = [0u8; 96];
            copy_utf8_trunc(&mut kind, src.kind);
            copy_utf8_trunc(&mut detail, &src.detail);
            *dst = WsPlanetEvent {
                seq: src.seq,
                day: src.day,
                subject: src.subject,
                cause_seq: src.cause_seq.unwrap_or(0),
                kind,
                detail,
            };
        }
        // SAFETY: Checked non-null.
        unsafe { *out_written = count as u32 };
        OK
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn planet_ffi_roundtrip_warps_and_applies_interventions() {
        let mut handle: *mut WsPlanetHandle = std::ptr::null_mut();
        // SAFETY: `handle` is writable.
        assert_eq!(unsafe { ws_planet_create(71449, 0, &raw mut handle) }, OK);
        assert!(!handle.is_null());

        assert_eq!(ws_planet_step_days(handle, 365), OK);
        let mut seq = 0u64;
        // SAFETY: `seq` is writable.
        assert_eq!(
            unsafe { ws_planet_apply(handle, 2, 2, 30, &raw mut seq) },
            OK
        );
        assert!(seq > 0);
        assert_eq!(ws_planet_step_days(handle, 14), OK);

        let mut summary = WsPlanetSummary::default();
        // SAFETY: `summary` is writable.
        assert_eq!(unsafe { ws_planet_summary(handle, &raw mut summary) }, OK);
        assert_eq!(summary.day, 379);
        assert_eq!(summary.city_count, 12);
        assert!(summary.active_pandemics >= 1);

        let mut cities = vec![WsPlanetCity::default(); 16];
        let mut c_count = 0u32;
        // SAFETY: `cities` has 16 slots.
        assert_eq!(
            unsafe { ws_planet_fill_cities(handle, cities.as_mut_ptr(), 16, &raw mut c_count) },
            OK
        );
        assert_eq!(c_count, 12);

        let mut events = vec![WsPlanetEvent::default(); 16];
        let mut e_count = 0u32;
        // SAFETY: `events` has 16 slots.
        assert_eq!(
            unsafe { ws_planet_fill_events(handle, 0, events.as_mut_ptr(), 16, &raw mut e_count) },
            OK
        );
        assert!(e_count >= 2);

        // SAFETY: `handle` was created above.
        unsafe { ws_planet_destroy(handle) };
    }
}
