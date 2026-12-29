//! Deterministic exoplanet allometric biomechanics solver (Slice 1a: Biome Flyer).
//!
//! Uses pure-Rust [`libm`] transcendentals so native and `wasm32-unknown-unknown`
//! outputs remain bit-identical (ADR 0015). Zero `unsafe` code and zero wall-clock reads.
#![deny(unsafe_code)]

/// Standard Earth surface gravitational acceleration (`m/s²`).
pub const G0_MS2: f64 = 9.80665;
/// Standard Earth sea-level atmospheric density (`kg/m³`).
pub const RHO0_KGM3: f64 = 1.225;
/// Minimum allowed surface gravity (Earth `g` units).
pub const G_MIN: f64 = 0.10;
/// Maximum allowed surface gravity (Earth `g` units).
pub const G_MAX: f64 = 3.50;
/// Minimum allowed atmospheric density (`kg/m³`).
pub const RHO_MIN: f64 = 0.05;
/// Maximum allowed atmospheric density (`kg/m³`).
pub const RHO_MAX: f64 = 5.00;
/// Challenge starting gravity (Earth `g` units) producing power-capped grounding.
pub const START_G_EARTH: f64 = 2.0;
/// Challenge starting atmospheric density (`kg/m³`), matching Earth sea level.
pub const START_RHO_AIR: f64 = 1.225;

/// Flight viability verdict for a calibrated flyer at a given `(g, rho_air)` pair.
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FlyerVerdict {
    /// Stall speed and required power are both within flyer limits.
    Airborne = 0,
    /// Stall speed is within limits, but required power exceeds available aerobic power.
    PowerExceeded = 1,
    /// Required power is within limits, but stall speed exceeds the maximum airspeed.
    StallExceeded = 2,
    /// Both stall speed and required power exceed flyer limits.
    BothExceeded = 3,
}

/// Physical parameters of a hypothetical reference flyer (O₂ fixed at 21% in Slice 1a).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FlyerSpec {
    /// Flyer body mass in kilograms.
    pub mass_kg: f64,
    /// Planform wing area in square meters.
    pub wing_area_m2: f64,
    /// Maximum lift coefficient (`C_L,max`, dimensionless).
    pub cl_max: f64,
    /// Maximum sustainable horizontal airspeed / stall ceiling (`m/s`).
    pub max_speed_ms: f64,
    /// Maximum available aerobic flight power (`W`).
    pub max_power_w: f64,
    /// Baseline power required at Earth sea level (`1.0g`, `1.225 kg/m³`) (`W`).
    pub earth_ref_power_w: f64,
}

/// Canonical Slice 1a hypothetical 2 kg reference flyer (`O₂` fixed at 21%).
pub const REFERENCE_FLYER: FlyerSpec = FlyerSpec {
    mass_kg: 2.0,
    wing_area_m2: 0.40,
    cl_max: 1.4,
    max_speed_ms: 12.0,
    max_power_w: 30.0,
    earth_ref_power_w: 20.0,
};

/// Deterministic evaluation output for a single `(FlyerSpec, g_earth, rho_air)` query.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FlyerOutcome {
    /// Discrete flight viability verdict.
    pub verdict: FlyerVerdict,
    /// Minimum level-flight (stall) speed (`m/s`).
    pub v_min_ms: f64,
    /// Required induced/flight power (`W`).
    pub p_req_w: f64,
    /// Wing loading (`weight / wing_area`, `N/m²`).
    pub wing_loading_nm2: f64,
    /// Sanitized and clamped surface gravity (`Earth g`).
    pub g_clamped: f64,
    /// Sanitized and clamped atmospheric density (`kg/m³`).
    pub rho_clamped: f64,
}

fn sanitize_pos(val: f64, fallback: f64) -> f64 {
    if val.is_finite() && val > 0.0 {
        val
    } else {
        fallback
    }
}

/// Evaluates minimum flight speed, required flight power, wing loading, and viability
/// for `spec` at surface gravity `g_earth` (Earth `g`) and air density `rho_air` (`kg/m³`).
///
/// Non-finite inputs fall back to `(START_G_EARTH, START_RHO_AIR)` before clamping to
/// `[G_MIN, G_MAX]` and `[RHO_MIN, RHO_MAX]`. Non-positive or non-finite `spec` parameters
/// fall back to [`REFERENCE_FLYER`].
#[must_use]
pub fn evaluate_flyer(spec: FlyerSpec, g_earth: f64, rho_air: f64) -> FlyerOutcome {
    let g_clamped = if g_earth.is_finite() {
        g_earth
    } else {
        START_G_EARTH
    }
    .clamp(G_MIN, G_MAX);
    let rho_clamped = if rho_air.is_finite() {
        rho_air
    } else {
        START_RHO_AIR
    }
    .clamp(RHO_MIN, RHO_MAX);

    let mass_kg = sanitize_pos(spec.mass_kg, REFERENCE_FLYER.mass_kg);
    let wing_area_m2 = sanitize_pos(spec.wing_area_m2, REFERENCE_FLYER.wing_area_m2);
    let cl_max = sanitize_pos(spec.cl_max, REFERENCE_FLYER.cl_max);
    let max_speed_ms = sanitize_pos(spec.max_speed_ms, REFERENCE_FLYER.max_speed_ms);
    let max_power_w = sanitize_pos(spec.max_power_w, REFERENCE_FLYER.max_power_w);
    let earth_ref_power_w = sanitize_pos(spec.earth_ref_power_w, REFERENCE_FLYER.earth_ref_power_w);

    let weight_n = mass_kg * g_clamped * G0_MS2;
    let wing_loading_nm2 = weight_n / wing_area_m2;
    let v_min_ms = libm::sqrt((2.0 * weight_n) / (rho_clamped * wing_area_m2 * cl_max));
    let p_req_w =
        earth_ref_power_w * libm::pow(g_clamped, 1.5) * libm::sqrt(RHO0_KGM3 / rho_clamped);

    let power_fail = p_req_w > max_power_w;
    let stall_fail = v_min_ms > max_speed_ms;
    let verdict = match (power_fail, stall_fail) {
        (false, false) => FlyerVerdict::Airborne,
        (true, false) => FlyerVerdict::PowerExceeded,
        (false, true) => FlyerVerdict::StallExceeded,
        (true, true) => FlyerVerdict::BothExceeded,
    };

    FlyerOutcome {
        verdict,
        v_min_ms,
        p_req_w,
        wing_loading_nm2,
        g_clamped,
        rho_clamped,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn earth_baseline_is_airborne_with_exact_power() {
        let out = evaluate_flyer(REFERENCE_FLYER, 1.0, 1.225);
        assert_eq!(out.verdict, FlyerVerdict::Airborne);
        assert!((out.p_req_w - 20.0).abs() < 1e-9);
        assert!((out.v_min_ms - 7.5618).abs() < 1e-3);
        assert!((out.wing_loading_nm2 - (2.0 * G0_MS2 / 0.40)).abs() < 1e-9);
    }

    #[test]
    fn high_gravity_start_fails_power_cap() {
        let out = evaluate_flyer(REFERENCE_FLYER, START_G_EARTH, START_RHO_AIR);
        assert_eq!(out.verdict, FlyerVerdict::PowerExceeded);
        assert!(out.v_min_ms <= 12.0);
        assert!((out.p_req_w - 56.5685).abs() < 1e-3);
    }

    #[test]
    fn thin_air_stalls() {
        let out = evaluate_flyer(REFERENCE_FLYER, 0.3, 0.05);
        assert_eq!(out.verdict, FlyerVerdict::StallExceeded);
        assert!(out.v_min_ms > 12.0);
        assert!(out.p_req_w <= 30.0);
    }

    #[test]
    fn high_gravity_and_thin_air_fails_both_limits() {
        let out = evaluate_flyer(REFERENCE_FLYER, G_MAX, RHO_MIN);
        assert_eq!(out.verdict, FlyerVerdict::BothExceeded);
        assert!(out.v_min_ms > 12.0);
        assert!(out.p_req_w > 30.0);
    }

    #[test]
    fn non_finite_and_out_of_range_inputs_clamp_cleanly() {
        for (g, rho) in [
            (f64::NAN, 1.225),
            (1.0, f64::INFINITY),
            (f64::NEG_INFINITY, f64::NAN),
            (-5.0, 0.0),
            (99.0, 99.0),
        ] {
            let out = evaluate_flyer(REFERENCE_FLYER, g, rho);
            assert!(
                out.v_min_ms.is_finite()
                    && out.p_req_w.is_finite()
                    && out.wing_loading_nm2.is_finite()
            );
            assert!((G_MIN..=G_MAX).contains(&out.g_clamped));
            assert!((RHO_MIN..=RHO_MAX).contains(&out.rho_clamped));
        }
        let nan_out = evaluate_flyer(REFERENCE_FLYER, f64::NAN, f64::NAN);
        assert_eq!(nan_out.g_clamped, START_G_EARTH);
        assert_eq!(nan_out.rho_clamped, START_RHO_AIR);
        assert_eq!(nan_out.verdict, FlyerVerdict::PowerExceeded);
    }

    #[test]
    fn monotonicity_and_corners_remain_finite() {
        for g in [G_MIN, 0.5, 1.0, 2.0, G_MAX] {
            for rho in [RHO_MIN, 0.25, RHO0_KGM3, 2.5, RHO_MAX] {
                let out = evaluate_flyer(REFERENCE_FLYER, g, rho);
                assert!(
                    out.v_min_ms.is_finite()
                        && out.v_min_ms > 0.0
                        && out.p_req_w.is_finite()
                        && out.p_req_w > 0.0
                        && out.wing_loading_nm2.is_finite()
                        && out.wing_loading_nm2 > 0.0
                );
            }
        }
        let lo_g = evaluate_flyer(REFERENCE_FLYER, 0.5, 1.225);
        let hi_g = evaluate_flyer(REFERENCE_FLYER, 2.0, 1.225);
        assert!(hi_g.v_min_ms > lo_g.v_min_ms && hi_g.p_req_w > lo_g.p_req_w);

        let thin = evaluate_flyer(REFERENCE_FLYER, 1.0, 0.25);
        let dense = evaluate_flyer(REFERENCE_FLYER, 1.0, 2.5);
        assert!(thin.v_min_ms > dense.v_min_ms && thin.p_req_w > dense.p_req_w);
    }
}
