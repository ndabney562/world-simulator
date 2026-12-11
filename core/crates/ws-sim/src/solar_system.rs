//! Deterministic Keplerian Solar System simulation (Phase 5, ADR 0041).
//!
//! Models 10 celestial bodies (Sun, 8 planets, and the Moon) using J2000 Keplerian
//! orbital elements solved via Newton-Raphson, plus grounded celestial interventions
//! (`SolarFlare`, `AsteroidFlyby`, `SolarDimming`, `DeflectThreat`) whose downstream
//! effects link causally to Earth's climate and societal order.

use ws_time::SimTime;

const DAY_US: i64 = 86_400_000_000;
const AU_KM: f64 = 149_597_870.7;
const SOLAR_CONST_WM2: f64 = 1361.0;

/// One celestial body in the Solar System.
#[derive(Debug, Clone, PartialEq)]
pub struct CelestialBody {
    /// Body index (`0`=Sun, `1..=9`=Mercury..Neptune including Moon at `4`).
    pub id: u32,
    /// Display name.
    pub name: &'static str,
    /// Semi-major axis in AU (for Moon, around Earth).
    pub semi_major_au: f64,
    /// Orbital eccentricity (`0..1`).
    pub eccentricity: f64,
    /// Orbital inclination to ecliptic in degrees.
    pub inclination_deg: f64,
    /// Sidereal orbital period in Earth days.
    pub period_days: f64,
    /// Mean anomaly at J2000 epoch in degrees.
    pub mean_anomaly_j2000_deg: f64,
    /// Mean volumetric radius in km.
    pub radius_km: f64,
    /// Current heliocentric J2000 ecliptic X in AU.
    pub x_au: f64,
    /// Current heliocentric J2000 ecliptic Y in AU.
    pub y_au: f64,
    /// Current heliocentric J2000 ecliptic Z in AU.
    pub z_au: f64,
    /// Current distance from the Sun in AU.
    pub distance_sun_au: f64,
    /// Approximate mean orbital speed in km/s.
    pub orbital_speed_kms: f64,
}

/// Celestial-scale interventions affecting the Solar System and Earth.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CelestialIntervention {
    /// Coronal mass ejection / solar flare hitting Earth's magnetosphere.
    SolarFlare {
        /// Flare severity scale (`1..=10`).
        magnitude: u32,
    },
    /// Near-Earth asteroid flyby warning targeting `target_body` (default Earth=3).
    AsteroidFlyby {
        /// Target body ID (`3` = Earth).
        target_body: u32,
        /// Closest approach in km.
        miss_distance_km: u32,
    },
    /// Shift total solar irradiance in parts per million.
    SolarDimming {
        /// Delta in ppm (`-100_000..=100_000`).
        delta_ppm: i32,
    },
    /// Planetary defense / magnetosphere mitigation clearing active threats.
    DeflectThreat,
}

/// Causal event recorded by [`SolarSystemSimulation`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SolarEvent {
    /// Monotonic 1-based sequence number.
    pub seq: u64,
    /// Simulation day when recorded.
    pub day: u64,
    /// Event category label.
    pub kind: &'static str,
    /// Subject body ID.
    pub subject: u64,
    /// Root intervention sequence number if downstream consequence.
    pub cause_seq: Option<u64>,
    /// Human-readable factual detail.
    pub detail: String,
}

/// Read-only summary of [`SolarSystemSimulation`].
#[derive(Debug, Clone, PartialEq)]
pub struct SolarSummary {
    /// Elapsed days since epoch.
    pub day: u64,
    /// Current simulation time in microseconds since J2000 epoch.
    pub sim_time_us: i64,
    /// Number of celestial bodies (`10`).
    pub body_count: u32,
    /// Solar flux at 1 AU in W/m^2.
    pub solar_flux_wm2: f64,
    /// Solar irradiance multiplier in ppm (`1_000_000` = nominal).
    pub irradiance_ppm: i32,
    /// Induced Earth temperature delta in millidegrees C.
    pub earth_temp_delta_mdeg_c: i32,
    /// Induced Earth societal order delta (`-100..=100`).
    pub earth_order_delta: i32,
    /// True while a geomagnetic storm is active.
    pub geomagnetic_storm_active: bool,
    /// True while an asteroid/celestial threat alert is active.
    pub threat_alert_active: bool,
    /// Total causal events recorded.
    pub event_count: u64,
    /// Deterministic 64-bit FNV-1a state digest.
    pub state_hash: u64,
}

/// Deterministic 10-body Keplerian Solar System simulator.
#[derive(Debug, Clone)]
pub struct SolarSystemSimulation {
    seed: u64,
    day: u64,
    sim_time: SimTime,
    bodies: Vec<CelestialBody>,
    irradiance_ppm: i32,
    earth_temp_delta_mdeg_c: i32,
    earth_order_delta: i32,
    geomagnetic_storm_days: u32,
    storm_root: Option<u64>,
    active_threat_days: u32,
    threat_root: Option<u64>,
    events: Vec<SolarEvent>,
    next_seq: u64,
}

fn solve_kepler(mean_rad: f64, ecc: f64) -> f64 {
    let m = mean_rad.rem_euclid(std::f64::consts::TAU);
    let mut e = m + ecc * m.sin();
    for _ in 0..6 {
        let f = e - ecc * e.sin() - m;
        let fp = 1.0 - ecc * e.cos();
        if fp.abs() > 1e-12 {
            e -= f / fp;
        }
    }
    e
}

impl SolarSystemSimulation {
    /// Creates a new deterministic 10-body Solar System simulation at J2000 + `start_time`.
    #[must_use]
    pub fn new(seed: u64, start_time: SimTime) -> Self {
        type BodySpec = (u32, &'static str, f64, f64, f64, f64, f64, f64);
        let specs: [BodySpec; 10] = [
            (0, "Sun", 0.0, 0.0, 0.0, 0.0, 0.0, 696_340.0),
            (
                1, "Mercury", 0.3871, 0.2056, 7.005, 87.969, 174.796, 2_439.7,
            ),
            (2, "Venus", 0.7233, 0.0068, 3.395, 224.701, 50.115, 6_051.8),
            (3, "Earth", 1.0000, 0.0167, 0.000, 365.256, 357.529, 6_371.0),
            (4, "Moon", 0.00257, 0.0549, 5.145, 27.322, 134.963, 1_737.4),
            (5, "Mars", 1.5237, 0.0934, 1.850, 686.980, 19.373, 3_389.5),
            (
                6, "Jupiter", 5.2034, 0.0489, 1.304, 4332.59, 20.020, 69_911.0,
            ),
            (
                7, "Saturn", 9.5371, 0.0565, 2.485, 10759.22, 317.020, 58_232.0,
            ),
            (
                8, "Uranus", 19.1913, 0.0457, 0.773, 30688.5, 142.238, 25_362.0,
            ),
            (
                9, "Neptune", 30.0690, 0.0113, 1.770, 60182.0, 256.228, 24_622.0,
            ),
        ];

        let mut bodies = Vec::with_capacity(specs.len());
        for (id, name, a, e, inc, period, m0, radius_km) in specs {
            let speed = if period > 0.0 {
                (std::f64::consts::TAU * a * AU_KM) / (period * 86_400.0)
            } else {
                0.0
            };
            bodies.push(CelestialBody {
                id,
                name,
                semi_major_au: a,
                eccentricity: e,
                inclination_deg: inc,
                period_days: period,
                mean_anomaly_j2000_deg: m0,
                radius_km,
                x_au: 0.0,
                y_au: 0.0,
                z_au: 0.0,
                distance_sun_au: a,
                orbital_speed_kms: speed,
            });
        }

        let mut sim = Self {
            seed,
            day: 0,
            sim_time: start_time,
            bodies,
            irradiance_ppm: 1_000_000,
            earth_temp_delta_mdeg_c: 0,
            earth_order_delta: 0,
            geomagnetic_storm_days: 0,
            storm_root: None,
            active_threat_days: 0,
            threat_root: None,
            events: Vec::new(),
            next_seq: 1,
        };
        sim.recompute_ephemerides();
        sim
    }

    fn recompute_ephemerides(&mut self) {
        // J2000 (longitude of ascending node Ω, argument of perihelion ω) in degrees per body ID.
        const ANGLES_DEG: [(f64, f64); 10] = [
            (0.0, 0.0),         // Sun
            (48.331, 29.124),   // Mercury
            (76.680, 54.884),   // Venus
            (-11.261, 114.208), // Earth
            (125.080, 318.150), // Moon
            (49.558, 286.502),  // Mars
            (100.464, 273.867), // Jupiter
            (113.665, 339.392), // Saturn
            (74.006, 96.998),   // Uranus
            (131.784, 276.336), // Neptune
        ];
        fn rotate_ecliptic(
            x_orb: f64,
            y_orb: f64,
            inc_deg: f64,
            node_deg: f64,
            peri_deg: f64,
        ) -> (f64, f64, f64) {
            let (sin_i, cos_i) = inc_deg.to_radians().sin_cos();
            let (sin_o, cos_o) = node_deg.to_radians().sin_cos();
            let (sin_w, cos_w) = peri_deg.to_radians().sin_cos();
            let x = (cos_o * cos_w - sin_o * sin_w * cos_i) * x_orb
                + (-cos_o * sin_w - sin_o * cos_w * cos_i) * y_orb;
            let y = (sin_o * cos_w + cos_o * sin_w * cos_i) * x_orb
                + (-sin_o * sin_w + cos_o * cos_w * cos_i) * y_orb;
            let z = (sin_w * sin_i) * x_orb + (cos_w * sin_i) * y_orb;
            (x, y, z)
        }

        let t_days = (self.sim_time.as_micros_since_epoch() as f64) / (DAY_US as f64);
        let mut earth_pos = (0.0f64, 0.0f64, 0.0f64);

        for b in &mut self.bodies {
            if b.id == 0 || b.id == 4 || b.period_days <= 0.0 {
                continue;
            }
            let mean_deg = b.mean_anomaly_j2000_deg + 360.0 * (t_days / b.period_days);
            let ecc_anom = solve_kepler(mean_deg.to_radians(), b.eccentricity);
            let x_orb = b.semi_major_au * (ecc_anom.cos() - b.eccentricity);
            let y_orb =
                b.semi_major_au * (1.0 - b.eccentricity * b.eccentricity).sqrt() * ecc_anom.sin();
            let (node_deg, peri_deg) = ANGLES_DEG[b.id as usize];
            let (x, y, z) = rotate_ecliptic(x_orb, y_orb, b.inclination_deg, node_deg, peri_deg);
            b.x_au = x;
            b.y_au = y;
            b.z_au = z;
            b.distance_sun_au = (x * x + y * y + z * z).sqrt();
            if b.id == 3 {
                earth_pos = (x, y, z);
            }
        }

        // Moon geocentric orbit added to Earth's heliocentric position.
        if let Some(moon) = self.bodies.iter_mut().find(|b| b.id == 4) {
            let mean_deg = moon.mean_anomaly_j2000_deg + 360.0 * (t_days / moon.period_days);
            let ecc_anom = solve_kepler(mean_deg.to_radians(), moon.eccentricity);
            let x_orb = moon.semi_major_au * (ecc_anom.cos() - moon.eccentricity);
            let y_orb = moon.semi_major_au
                * (1.0 - moon.eccentricity * moon.eccentricity).sqrt()
                * ecc_anom.sin();
            let (node_deg, peri_deg) = ANGLES_DEG[4];
            let (gx, gy, gz) =
                rotate_ecliptic(x_orb, y_orb, moon.inclination_deg, node_deg, peri_deg);
            moon.x_au = earth_pos.0 + gx;
            moon.y_au = earth_pos.1 + gy;
            moon.z_au = earth_pos.2 + gz;
            moon.distance_sun_au =
                (moon.x_au * moon.x_au + moon.y_au * moon.y_au + moon.z_au * moon.z_au).sqrt();
        }
    }

    /// Applies a celestial intervention and returns its root sequence number.
    pub fn apply(&mut self, intervention: CelestialIntervention) -> u64 {
        let (kind, subject) = match intervention {
            CelestialIntervention::SolarFlare { .. } => ("solar_flare", 0),
            CelestialIntervention::AsteroidFlyby { target_body, .. } => {
                ("asteroid_flyby", u64::from(target_body))
            }
            CelestialIntervention::SolarDimming { .. } => ("solar_dimming", 0),
            CelestialIntervention::DeflectThreat => ("threat_deflected", 3),
        };
        let root_seq = self.push_event(kind, subject, None, format!("{intervention:?}"));

        match intervention {
            CelestialIntervention::SolarFlare { magnitude } => {
                let mag = magnitude.clamp(1, 10);
                self.geomagnetic_storm_days = self.geomagnetic_storm_days.max(7);
                self.storm_root = Some(root_seq);
                self.earth_temp_delta_mdeg_c += (mag as i32) * 3;
                self.earth_order_delta = (self.earth_order_delta - 8).clamp(-100, 100);
                self.push_event(
                    "earth_geomagnetic_storm",
                    3,
                    Some(root_seq),
                    format!("X-{mag} solar flare disrupted Earth grids"),
                );
            }
            CelestialIntervention::AsteroidFlyby {
                target_body,
                miss_distance_km,
            } => {
                self.active_threat_days = self.active_threat_days.max(14);
                self.threat_root = Some(root_seq);
                self.earth_order_delta = (self.earth_order_delta - 6).clamp(-100, 100);
                self.push_event(
                    "orbital_deflection_alert",
                    u64::from(target_body),
                    Some(root_seq),
                    format!("closest approach {miss_distance_km} km"),
                );
            }
            CelestialIntervention::SolarDimming { delta_ppm } => {
                self.irradiance_ppm = (self.irradiance_ppm + delta_ppm).clamp(900_000, 1_100_000);
                self.earth_temp_delta_mdeg_c = (self.irradiance_ppm - 1_000_000) / 10;
                self.push_event(
                    "irradiance_shift",
                    3,
                    Some(root_seq),
                    format!(
                        "solar flux {:.1} W/m2",
                        SOLAR_CONST_WM2 * f64::from(self.irradiance_ppm) / 1_000_000.0
                    ),
                );
            }
            CelestialIntervention::DeflectThreat => {
                self.geomagnetic_storm_days = 0;
                self.storm_root = None;
                self.active_threat_days = 0;
                self.threat_root = None;
                self.earth_order_delta = (self.earth_order_delta + 10).clamp(-100, 100);
                self.push_event(
                    "planet_relief",
                    3,
                    Some(root_seq),
                    "celestial hazard mitigated".to_owned(),
                );
            }
        }
        root_seq
    }

    /// Advances the Solar System simulation by `days` Earth days and recomputes Keplerian orbits.
    pub fn step_days(&mut self, days: u32) {
        for _ in 0..days {
            self.day += 1;
            self.sim_time =
                SimTime::from_micros_since_epoch(self.sim_time.as_micros_since_epoch() + DAY_US);

            if self.geomagnetic_storm_days > 0 {
                self.geomagnetic_storm_days -= 1;
                if self.geomagnetic_storm_days == 0 {
                    let root = self.storm_root.take();
                    self.push_event(
                        "geomagnetic_storm_ended",
                        3,
                        root,
                        "Earth magnetosphere stabilized".to_owned(),
                    );
                }
            }
            if self.active_threat_days > 0 {
                self.active_threat_days -= 1;
                if self.active_threat_days == 0 {
                    let root = self.threat_root.take();
                    self.push_event(
                        "threat_passed",
                        3,
                        root,
                        "near-Earth object cleared orbit".to_owned(),
                    );
                }
            }
        }
        self.recompute_ephemerides();
    }

    /// Returns a read-only summary with deterministic FNV-1a state hash.
    #[must_use]
    pub fn snapshot(&self) -> SolarSummary {
        let solar_flux_wm2 = SOLAR_CONST_WM2 * f64::from(self.irradiance_ppm) / 1_000_000.0;
        let mut hash: u64 = 0xcbf2_9ce4_8422_2325
            ^ self.seed
            ^ self.day
            ^ (self.sim_time.as_micros_since_epoch() as u64)
            ^ (self.irradiance_ppm as u64)
            ^ (self.earth_temp_delta_mdeg_c as u64)
            ^ (self.earth_order_delta as u64)
            ^ u64::from(self.geomagnetic_storm_days)
            ^ self.storm_root.unwrap_or(0)
            ^ u64::from(self.active_threat_days)
            ^ self.threat_root.unwrap_or(0)
            ^ (self.events.len() as u64);
        for b in &self.bodies {
            for w in [
                u64::from(b.id),
                b.x_au.to_bits(),
                b.y_au.to_bits(),
                b.z_au.to_bits(),
            ] {
                for byte in w.to_le_bytes() {
                    hash ^= u64::from(byte);
                    hash = hash.wrapping_mul(0x1000_0000_01b3);
                }
            }
        }
        SolarSummary {
            day: self.day,
            sim_time_us: self.sim_time.as_micros_since_epoch(),
            body_count: self.bodies.len() as u32,
            solar_flux_wm2,
            irradiance_ppm: self.irradiance_ppm,
            earth_temp_delta_mdeg_c: self.earth_temp_delta_mdeg_c,
            earth_order_delta: self.earth_order_delta,
            geomagnetic_storm_active: self.geomagnetic_storm_days > 0,
            threat_alert_active: self.active_threat_days > 0,
            event_count: self.events.len() as u64,
            state_hash: hash,
        }
    }

    /// Returns all 10 celestial bodies.
    #[must_use]
    pub fn bodies(&self) -> &[CelestialBody] {
        &self.bodies
    }

    /// Returns all recorded solar events.
    #[must_use]
    pub fn events(&self) -> &[SolarEvent] {
        &self.events
    }

    /// Returns all events causally linked to `root_seq` (including root).
    #[must_use]
    pub fn consequences(&self, root_seq: u64) -> Vec<&SolarEvent> {
        self.events
            .iter()
            .filter(|e| e.seq == root_seq || e.cause_seq == Some(root_seq))
            .collect()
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
        self.events.push(SolarEvent {
            seq,
            day: self.day,
            kind,
            subject,
            cause_seq,
            detail,
        });
        seq
    }
}
