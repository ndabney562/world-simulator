//! Additive C ABI exports for Phase 5 [`ws_sim::solar_system::SolarSystemSimulation`] (ADR 0041).

use crate::{
    Diagnostic, INVALID_ARGUMENT, OK, PANIC, POISONED, STEP_FAILED, WsStatus, thread_error,
};
use std::panic::{AssertUnwindSafe, catch_unwind};
use ws_sim::SimTime;
use ws_sim::solar_system::{CelestialIntervention, SolarSystemSimulation};

/// Opaque native handle owning a [`SolarSystemSimulation`].
pub struct WsSolarHandle {
    sim: SolarSystemSimulation,
    poisoned: bool,
    diagnostic: Diagnostic,
}

/// Summary metrics for a [`SolarSystemSimulation`].
#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
pub struct WsSolarSummary {
    /// Elapsed days since epoch.
    pub day: u64,
    /// Current simulation time in microseconds since J2000 epoch.
    pub sim_time_us: i64,
    /// Number of celestial bodies (`10`).
    pub body_count: u32,
    /// Irradiance multiplier in ppm.
    pub irradiance_ppm: i32,
    /// Induced Earth temperature delta in millidegrees C.
    pub earth_temp_delta_mdeg_c: i32,
    /// Induced Earth societal order delta.
    pub earth_order_delta: i32,
    /// Solar flux at 1 AU in W/m^2.
    pub solar_flux_wm2: f64,
    /// Nonzero while a geomagnetic storm is active.
    pub geomagnetic_storm_active: u32,
    /// Nonzero while an orbital threat alert is active.
    pub threat_alert_active: u32,
    /// Total causal events recorded.
    pub event_count: u64,
    /// Deterministic 64-bit FNV-1a state digest.
    pub state_hash: u64,
}

/// One celestial body record streamed over FFI.
#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct WsCelestialBody {
    /// Body index (`0..=9`).
    pub id: u32,
    /// Semi-major axis in AU.
    pub semi_major_au: f64,
    /// Heliocentric ecliptic X in AU.
    pub x_au: f64,
    /// Heliocentric ecliptic Y in AU.
    pub y_au: f64,
    /// Heliocentric ecliptic Z in AU.
    pub z_au: f64,
    /// Distance from Sun in AU.
    pub distance_sun_au: f64,
    /// Mean volumetric radius in km.
    pub radius_km: f64,
    /// Mean orbital speed in km/s.
    pub orbital_speed_kms: f64,
    /// UTF-8 zero-padded body name.
    pub name: [u8; 32],
}

impl Default for WsCelestialBody {
    fn default() -> Self {
        Self {
            id: 0,
            semi_major_au: 0.0,
            x_au: 0.0,
            y_au: 0.0,
            z_au: 0.0,
            distance_sun_au: 0.0,
            radius_km: 0.0,
            orbital_speed_kms: 0.0,
            name: [0; 32],
        }
    }
}

/// One celestial causal event record streamed over FFI.
#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct WsSolarEvent {
    /// Monotonic 1-based sequence number.
    pub seq: u64,
    /// Simulation day when recorded.
    pub day: u64,
    /// Subject body ID.
    pub subject: u64,
    /// Root intervention sequence number (`0` if root event).
    pub cause_seq: u64,
    /// UTF-8 zero-padded event category label.
    pub kind: [u8; 32],
    /// UTF-8 zero-padded factual detail.
    pub detail: [u8; 96],
}

impl Default for WsSolarEvent {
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

fn with_handle<F>(handle: *mut WsSolarHandle, f: F) -> WsStatus
where
    F: FnOnce(&mut WsSolarHandle) -> WsStatus,
{
    if handle.is_null() {
        thread_error("null solar handle");
        return INVALID_ARGUMENT;
    }
    // SAFETY: Caller passes an exclusively owned handle created by `ws_solar_create`.
    let h = unsafe { &mut *handle };
    if h.poisoned {
        thread_error("solar handle is poisoned");
        return POISONED;
    }
    match catch_unwind(AssertUnwindSafe(|| f(h))) {
        Ok(status) => status,
        Err(_) => {
            h.poisoned = true;
            h.diagnostic.set("panic inside solar handle");
            thread_error("panic inside solar handle");
            PANIC
        }
    }
}

/// Creates a new [`WsSolarHandle`].
///
/// # Safety
/// `out_handle` must be non-null and writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_solar_create(
    seed: u64,
    start_time_us: i64,
    out_handle: *mut *mut WsSolarHandle,
) -> WsStatus {
    if out_handle.is_null() {
        thread_error("null out_handle in ws_solar_create");
        return INVALID_ARGUMENT;
    }
    match catch_unwind(AssertUnwindSafe(|| {
        let sim = SolarSystemSimulation::new(seed, SimTime::from_micros_since_epoch(start_time_us));
        let boxed = Box::new(WsSolarHandle {
            sim,
            poisoned: false,
            diagnostic: Diagnostic::new(),
        });
        // SAFETY: Checked non-null.
        unsafe { *out_handle = Box::into_raw(boxed) };
        OK
    })) {
        Ok(status) => status,
        Err(_) => {
            thread_error("panic in ws_solar_create");
            PANIC
        }
    }
}

/// Destroys a [`WsSolarHandle`] created by [`ws_solar_create`].
///
/// # Safety
/// `handle` must be null or a live pointer returned by [`ws_solar_create`].
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_solar_destroy(handle: *mut WsSolarHandle) {
    if !handle.is_null() {
        // SAFETY: Allocated via `Box::into_raw` in `ws_solar_create`.
        let _ = unsafe { Box::from_raw(handle) };
    }
}

/// Advances the Solar System simulation by `days` Earth days (capped at 36500 days per call).
#[unsafe(no_mangle)]
pub extern "C" fn ws_solar_step_days(handle: *mut WsSolarHandle, days: u32) -> WsStatus {
    if days > 36_500 {
        thread_error("day step exceeds 100-year cap");
        return STEP_FAILED;
    }
    with_handle(handle, |h| {
        h.sim.step_days(days);
        OK
    })
}

/// Applies a celestial intervention (`kind`: 1=SolarFlare, 2=AsteroidFlyby, 3=SolarDimming, 4=DeflectThreat).
///
/// # Safety
/// `out_root_seq` may be null or writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_solar_apply(
    handle: *mut WsSolarHandle,
    kind: u32,
    target_body: u32,
    param: i32,
    out_root_seq: *mut u64,
) -> WsStatus {
    let intervention = match kind {
        1 => CelestialIntervention::SolarFlare {
            magnitude: if param <= 0 { 5 } else { param as u32 },
        },
        2 => CelestialIntervention::AsteroidFlyby {
            target_body: if target_body == 0 { 3 } else { target_body },
            miss_distance_km: if param <= 0 { 42_000 } else { param as u32 },
        },
        3 => CelestialIntervention::SolarDimming { delta_ppm: param },
        4 => CelestialIntervention::DeflectThreat,
        _ => {
            thread_error("unknown solar intervention kind");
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

/// Writes the current [`WsSolarSummary`].
///
/// # Safety
/// `out_summary` must be non-null and writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_solar_summary(
    handle: *mut WsSolarHandle,
    out_summary: *mut WsSolarSummary,
) -> WsStatus {
    if out_summary.is_null() {
        thread_error("null out_summary");
        return INVALID_ARGUMENT;
    }
    with_handle(handle, |h| {
        let s = h.sim.snapshot();
        let summary = WsSolarSummary {
            day: s.day,
            sim_time_us: s.sim_time_us,
            body_count: s.body_count,
            irradiance_ppm: s.irradiance_ppm,
            earth_temp_delta_mdeg_c: s.earth_temp_delta_mdeg_c,
            earth_order_delta: s.earth_order_delta,
            solar_flux_wm2: s.solar_flux_wm2,
            geomagnetic_storm_active: u32::from(s.geomagnetic_storm_active),
            threat_alert_active: u32::from(s.threat_alert_active),
            event_count: s.event_count,
            state_hash: s.state_hash,
        };
        // SAFETY: Checked non-null.
        unsafe { *out_summary = summary };
        OK
    })
}

/// Copies up to `capacity` celestial bodies into `out_bodies`.
///
/// # Safety
/// `out_bodies` must point to `capacity` writable [`WsCelestialBody`] slots, and `out_written` must be writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_solar_fill_bodies(
    handle: *mut WsSolarHandle,
    out_bodies: *mut WsCelestialBody,
    capacity: u32,
    out_written: *mut u32,
) -> WsStatus {
    if out_bodies.is_null() || out_written.is_null() {
        thread_error("null output pointer in ws_solar_fill_bodies");
        return INVALID_ARGUMENT;
    }
    with_handle(handle, |h| {
        let bodies = h.sim.bodies();
        let count = bodies.len().min(capacity as usize);
        // SAFETY: Caller guarantees `capacity` writable slots.
        let slice = unsafe { std::slice::from_raw_parts_mut(out_bodies, count) };
        for (dst, src) in slice.iter_mut().zip(bodies.iter().take(count)) {
            let mut name = [0u8; 32];
            copy_utf8_trunc(&mut name, src.name);
            *dst = WsCelestialBody {
                id: src.id,
                semi_major_au: src.semi_major_au,
                x_au: src.x_au,
                y_au: src.y_au,
                z_au: src.z_au,
                distance_sun_au: src.distance_sun_au,
                radius_km: src.radius_km,
                orbital_speed_kms: src.orbital_speed_kms,
                name,
            };
        }
        // SAFETY: Checked non-null.
        unsafe { *out_written = count as u32 };
        OK
    })
}

/// Copies up to `capacity` causal solar events into `out_events` in chronological order.
///
/// # Safety
/// `out_events` must point to `capacity` writable [`WsSolarEvent`] slots, and `out_written` must be writable.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn ws_solar_fill_events(
    handle: *mut WsSolarHandle,
    since_seq: u64,
    out_events: *mut WsSolarEvent,
    capacity: u32,
    out_written: *mut u32,
) -> WsStatus {
    if out_events.is_null() || out_written.is_null() {
        thread_error("null output pointer in ws_solar_fill_events");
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
            *dst = WsSolarEvent {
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
    fn solar_ffi_roundtrip_warps_and_applies_interventions() {
        let mut handle: *mut WsSolarHandle = std::ptr::null_mut();
        // SAFETY: `handle` is writable.
        assert_eq!(unsafe { ws_solar_create(71449, 0, &raw mut handle) }, OK);
        assert!(!handle.is_null());

        assert_eq!(ws_solar_step_days(handle, 365), OK);
        let mut seq = 0u64;
        // SAFETY: `seq` is writable.
        assert_eq!(unsafe { ws_solar_apply(handle, 1, 0, 6, &raw mut seq) }, OK);
        assert!(seq > 0);

        let mut summary = WsSolarSummary::default();
        // SAFETY: `summary` is writable.
        assert_eq!(unsafe { ws_solar_summary(handle, &raw mut summary) }, OK);
        assert_eq!(summary.day, 365);
        assert_eq!(summary.body_count, 10);
        assert_eq!(summary.geomagnetic_storm_active, 1);

        let mut bodies = vec![WsCelestialBody::default(); 16];
        let mut b_count = 0u32;
        // SAFETY: `bodies` has 16 slots.
        assert_eq!(
            unsafe { ws_solar_fill_bodies(handle, bodies.as_mut_ptr(), 16, &raw mut b_count) },
            OK
        );
        assert_eq!(b_count, 10);

        let mut events = vec![WsSolarEvent::default(); 16];
        let mut e_count = 0u32;
        // SAFETY: `events` has 16 slots.
        assert_eq!(
            unsafe { ws_solar_fill_events(handle, 0, events.as_mut_ptr(), 16, &raw mut e_count) },
            OK
        );
        assert!(e_count >= 2);

        // SAFETY: `handle` was created above.
        unsafe { ws_solar_destroy(handle) };
    }
}
