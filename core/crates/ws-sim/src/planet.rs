//! Planet-scale L4–L6 continuous globe simulation (ADR 0041).
//!
//! Models 12 real-world cities connected by great-circle trade and migration
//! corridors, climate zones, multi-year time-warp stepping, planetary interventions
//! (`GlobalHeatwave`, `Pandemic`, `GlobalAid`, `EconomicShock`, `ClimateAccord`),
//! exact global population conservation, and planetary societal goals.

use ws_time::SimTime;

const DAY_US: i64 = 86_400_000_000;
const EARTH_RADIUS_KM: f64 = 6_371.0;

/// Köppen-level macro climate zone for planetary cities.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum ClimateZone {
    /// Mild seasonal cycle.
    Temperate = 0,
    /// Warm humid equatorial/monsoon zone.
    Tropical = 1,
    /// Hot dry desert/semi-arid zone.
    Arid = 2,
    /// High-latitude cold zone.
    Subarctic = 3,
}

/// One city node on the planetary globe.
#[derive(Debug, Clone, PartialEq)]
pub struct PlanetCity {
    /// 1-based city ID (`1..=12`).
    pub id: u32,
    /// Stable region identifier (matches `data/regions/*.tile.json` when `playable_tile` is true).
    pub region_id: &'static str,
    /// Human-readable city name.
    pub name: &'static str,
    /// WGS84 latitude in degrees.
    pub lat_deg: f64,
    /// WGS84 longitude in degrees.
    pub lon_deg: f64,
    /// Macro climate zone.
    pub climate: ClimateZone,
    /// Simulated urban population.
    pub population: u64,
    /// Nominal GDP per capita in USD.
    pub gdp_per_capita_usd: u32,
    /// Societal order/stability score (`-100..=100`).
    pub order_score: i16,
    /// Climate stress index (`0..=100`).
    pub climate_stress: u8,
    /// Remaining days of active pandemic (`0` = none).
    pub pandemic_days_remaining: u32,
    /// Causal root event sequence for active pandemic.
    pub pandemic_root: Option<u64>,
    /// True if a playable L0–L3 tile exists in `Resources/Regions/`.
    pub playable_tile: bool,
}

/// Great-circle trade and migration corridor between two cities.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TradeCorridor {
    /// First city ID.
    pub from_city: u32,
    /// Second city ID.
    pub to_city: u32,
    /// Great-circle distance in km.
    pub distance_km: u32,
    /// Relative daily trade volume index.
    pub daily_trade_index: u32,
}

/// Grounded planetary-scale interventions.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlanetIntervention {
    /// Global heatwave shifting temperature anomaly by `delta_mdeg_c` millidegrees Celsius.
    GlobalHeatwave {
        /// Temperature shift in millidegrees C (clamped to `-2000..=3000`).
        delta_mdeg_c: i32,
        /// Duration in days.
        duration_days: u32,
    },
    /// Pandemic outbreak starting at `origin_city`.
    Pandemic {
        /// Origin city ID (`1..=12`; defaults to 1 if invalid).
        origin_city: u32,
        /// Duration in days.
        duration_days: u32,
    },
    /// Global humanitarian & medical aid (`target_city == 0` aids all cities).
    GlobalAid {
        /// Target city ID, or `0` for all cities.
        target_city: u32,
    },
    /// Macro-economic shock originating at `origin_city` and radiating across corridors.
    EconomicShock {
        /// Origin city ID (`1..=12`; defaults to 1 if invalid).
        origin_city: u32,
    },
    /// International climate accord reducing warming anomaly and boosting order.
    ClimateAccord,
}

/// Causal planetary event record.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlanetEvent {
    /// Monotonic 1-based sequence number.
    pub seq: u64,
    /// Simulation day when recorded.
    pub day: u64,
    /// Event category label.
    pub kind: &'static str,
    /// Subject city or goal ID.
    pub subject: u64,
    /// Root intervention sequence number if downstream consequence.
    pub cause_seq: Option<u64>,
    /// Human-readable factual detail.
    pub detail: String,
}

/// Planetary societal order/disorder/climate goal.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlanetGoal {
    /// 1-based goal ID.
    pub id: u32,
    /// Goal kind (`1=GlobalStability`, `2=PlanetaryCrisis`, `3=PandemicContained`, `4=ClimateStabilized`).
    pub kind: u32,
    /// Polarity (`1`=Order, `-1`=Disorder, `0`=Resilience).
    pub polarity: i8,
    /// Whether completed.
    pub completed: bool,
    /// Current progress value.
    pub progress: i32,
    /// Target value.
    pub target: i32,
    /// Short goal title.
    pub title: &'static str,
}

/// Read-only snapshot of [`PlanetSimulation`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlanetSnapshot {
    /// Elapsed days since start.
    pub day: u64,
    /// Current simulation time in microseconds since J2000 epoch.
    pub sim_time_us: i64,
    /// Total conserved global population across all cities.
    pub total_population: u64,
    /// Population-weighted global order score (`-100..=100`).
    pub global_order: i32,
    /// Population-weighted GDP per capita in USD.
    pub global_gdp_per_capita: u32,
    /// Global temperature anomaly in millidegrees Celsius (e.g. `1200` = `+1.20°C`).
    pub temp_anomaly_mdeg_c: i32,
    /// Number of cities currently experiencing a pandemic.
    pub active_pandemics: u32,
    /// Total cities modeled.
    pub city_count: u32,
    /// Total trade/migration corridors.
    pub corridor_count: u32,
    /// Completed planetary goals.
    pub goals_completed: u32,
    /// Total planetary goals.
    pub goals_total: u32,
    /// Total causal events recorded.
    pub event_count: u64,
    /// Deterministic 64-bit FNV-1a digest of planetary state.
    pub state_hash: u64,
}

/// Continuous-globe L4–L6 planetary simulation driver.
#[derive(Debug, Clone)]
pub struct PlanetSimulation {
    seed: u64,
    day: u64,
    sim_time: SimTime,
    cities: Vec<PlanetCity>,
    corridors: Vec<TradeCorridor>,
    goals: Vec<PlanetGoal>,
    events: Vec<PlanetEvent>,
    next_seq: u64,
    initial_total_population: u64,
    temp_anomaly_mdeg_c: i32,
    heatwave_days_remaining: u32,
    heatwave_delta_mdeg_c: i32,
    heatwave_root: Option<u64>,
    had_pandemic: bool,
}

fn haversine_km(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> u32 {
    let r1 = lat1.to_radians();
    let r2 = lat2.to_radians();
    let dlat = (lat2 - lat1).to_radians();
    let dlon = (lon2 - lon1).to_radians();
    let a = (dlat * 0.5).sin().powi(2) + r1.cos() * r2.cos() * (dlon * 0.5).sin().powi(2);
    let c = 2.0 * a.sqrt().atan2((1.0 - a).sqrt());
    (EARTH_RADIUS_KM * c).round().max(1.0) as u32
}

impl PlanetSimulation {
    /// Creates a deterministic 12-city planetary simulation with 18 global corridors.
    #[must_use]
    pub fn new(seed: u64, start_time: SimTime) -> Self {
        type CitySpec = (
            u32,
            &'static str,
            &'static str,
            f64,
            f64,
            ClimateZone,
            u64,
            u32,
            bool,
        );
        let specs: [CitySpec; 12] = [
            (
                1,
                "us-nyc-bay-ridge",
                "New York (Bay Ridge)",
                40.625,
                -74.029,
                ClimateZone::Temperate,
                8_336_000,
                78_000,
                true,
            ),
            (
                2,
                "jp-tokyo-shibuya",
                "Tokyo (Shibuya)",
                35.659,
                139.701,
                ClimateZone::Temperate,
                13_960_000,
                52_000,
                true,
            ),
            (
                3,
                "gb-london-soho",
                "London (Soho)",
                51.513,
                -0.136,
                ClimateZone::Temperate,
                8_982_000,
                64_000,
                true,
            ),
            (
                4,
                "fr-paris",
                "Paris",
                48.856,
                2.352,
                ClimateZone::Temperate,
                11_020_000,
                61_000,
                false,
            ),
            (
                5,
                "br-sao-paulo",
                "Sao Paulo",
                -23.550,
                -46.633,
                ClimateZone::Tropical,
                12_330_000,
                21_000,
                false,
            ),
            (
                6,
                "ng-lagos",
                "Lagos",
                6.524,
                3.379,
                ClimateZone::Tropical,
                15_390_000,
                9_500,
                false,
            ),
            (
                7,
                "eg-cairo",
                "Cairo",
                30.044,
                31.235,
                ClimateZone::Arid,
                10_100_000,
                14_000,
                false,
            ),
            (
                8,
                "in-mumbai",
                "Mumbai",
                19.076,
                72.877,
                ClimateZone::Tropical,
                12_480_000,
                15_500,
                false,
            ),
            (
                9,
                "au-sydney",
                "Sydney",
                -33.868,
                151.209,
                ClimateZone::Temperate,
                5_312_000,
                66_000,
                false,
            ),
            (
                10,
                "us-los-angeles",
                "Los Angeles",
                34.052,
                -118.243,
                ClimateZone::Arid,
                3_898_000,
                74_000,
                false,
            ),
            (
                11,
                "sg-singapore",
                "Singapore",
                1.352,
                103.819,
                ClimateZone::Tropical,
                5_686_000,
                82_000,
                false,
            ),
            (
                12,
                "no-oslo",
                "Oslo",
                59.913,
                10.752,
                ClimateZone::Subarctic,
                709_000,
                89_000,
                false,
            ),
        ];

        let mut cities = Vec::with_capacity(specs.len());
        let mut initial_total_population = 0u64;
        for (id, region_id, name, lat_deg, lon_deg, climate, pop, gdp, playable) in specs {
            let jitter =
                ((seed ^ u64::from(id).wrapping_mul(0x9e37_79b9_7f4a_7c15)) % 9) as i16 - 4;
            initial_total_population = initial_total_population.saturating_add(pop);
            cities.push(PlanetCity {
                id,
                region_id,
                name,
                lat_deg,
                lon_deg,
                climate,
                population: pop,
                gdp_per_capita_usd: gdp,
                order_score: jitter,
                climate_stress: match climate {
                    ClimateZone::Arid => 28,
                    ClimateZone::Tropical => 22,
                    ClimateZone::Temperate => 14,
                    ClimateZone::Subarctic => 10,
                },
                pandemic_days_remaining: 0,
                pandemic_root: None,
                playable_tile: playable,
            });
        }

        let pairs: [(u32, u32); 18] = [
            (1, 3),
            (1, 5),
            (1, 10),
            (3, 4),
            (3, 12),
            (4, 7),
            (4, 6),
            (5, 6),
            (6, 7),
            (7, 8),
            (8, 11),
            (11, 2),
            (11, 9),
            (2, 10),
            (2, 9),
            (10, 9),
            (5, 10),
            (4, 12),
        ];
        let mut corridors = Vec::with_capacity(pairs.len());
        for (a, b) in pairs {
            let ca = &cities[(a - 1) as usize];
            let cb = &cities[(b - 1) as usize];
            let dist = haversine_km(ca.lat_deg, ca.lon_deg, cb.lat_deg, cb.lon_deg);
            let trade = ((ca.gdp_per_capita_usd + cb.gdp_per_capita_usd) / 2_000).max(10);
            corridors.push(TradeCorridor {
                from_city: a,
                to_city: b,
                distance_km: dist,
                daily_trade_index: trade,
            });
        }

        let goals = vec![
            PlanetGoal {
                id: 1,
                kind: 1,
                polarity: 1,
                completed: false,
                progress: 0,
                target: 20,
                title: "Global Stability",
            },
            PlanetGoal {
                id: 2,
                kind: 2,
                polarity: -1,
                completed: false,
                progress: 0,
                target: -15,
                title: "Planetary Crisis",
            },
            PlanetGoal {
                id: 3,
                kind: 3,
                polarity: 1,
                completed: false,
                progress: 0,
                target: 1,
                title: "Pandemic Contained",
            },
            PlanetGoal {
                id: 4,
                kind: 4,
                polarity: 0,
                completed: false,
                progress: 1200,
                target: 1000,
                title: "Climate Stabilized",
            },
        ];

        Self {
            seed,
            day: 0,
            sim_time: start_time,
            cities,
            corridors,
            goals,
            events: Vec::new(),
            next_seq: 1,
            initial_total_population,
            temp_anomaly_mdeg_c: 1_200,
            heatwave_days_remaining: 0,
            heatwave_delta_mdeg_c: 0,
            heatwave_root: None,
            had_pandemic: false,
        }
    }

    fn city_idx(&self, city_id: u32) -> usize {
        if city_id >= 1 && (city_id as usize) <= self.cities.len() {
            (city_id - 1) as usize
        } else {
            0
        }
    }

    /// Applies a planetary-scale intervention and returns the root event sequence number.
    pub fn apply(&mut self, intervention: PlanetIntervention) -> u64 {
        let (kind, subject) = match intervention {
            PlanetIntervention::GlobalHeatwave { .. } => ("global_heatwave", 0),
            PlanetIntervention::Pandemic { origin_city, .. } => {
                ("pandemic_started", u64::from(origin_city.max(1)))
            }
            PlanetIntervention::GlobalAid { target_city } => ("global_aid", u64::from(target_city)),
            PlanetIntervention::EconomicShock { origin_city } => {
                ("economic_shock", u64::from(origin_city.max(1)))
            }
            PlanetIntervention::ClimateAccord => ("climate_accord", 0),
        };
        let root_seq = self.push_event(kind, subject, None, format!("{intervention:?}"));

        match intervention {
            PlanetIntervention::GlobalHeatwave {
                delta_mdeg_c,
                duration_days,
            } => {
                let delta = delta_mdeg_c.clamp(-2_000, 3_000);
                let dur = duration_days.max(1);
                self.temp_anomaly_mdeg_c = (self.temp_anomaly_mdeg_c + delta).clamp(-2_000, 6_000);
                self.heatwave_delta_mdeg_c = self.heatwave_delta_mdeg_c.saturating_add(delta);
                self.heatwave_days_remaining = self.heatwave_days_remaining.max(dur);
                self.heatwave_root = Some(root_seq);
                for c in &mut self.cities {
                    let mult = match c.climate {
                        ClimateZone::Arid | ClimateZone::Tropical => 14,
                        ClimateZone::Temperate => 9,
                        ClimateZone::Subarctic => 5,
                    };
                    c.climate_stress = c.climate_stress.saturating_add(mult).min(100);
                    c.order_score = (c.order_score - 6).clamp(-100, 100);
                }
                self.push_event(
                    "heatwave_impact",
                    0,
                    Some(root_seq),
                    format!(
                        "temp anomaly now {:+.2}C",
                        f64::from(self.temp_anomaly_mdeg_c) / 1000.0
                    ),
                );
            }
            PlanetIntervention::Pandemic {
                origin_city,
                duration_days,
            } => {
                let idx = self.city_idx(origin_city);
                let dur = duration_days.max(1);
                self.had_pandemic = true;
                let city_id = self.cities[idx].id;
                let city_name = self.cities[idx].name;
                self.cities[idx].pandemic_days_remaining =
                    self.cities[idx].pandemic_days_remaining.max(dur);
                self.cities[idx].pandemic_root = Some(root_seq);
                self.cities[idx].order_score = (self.cities[idx].order_score - 16).clamp(-100, 100);
                self.push_event(
                    "pandemic_outbreak",
                    u64::from(city_id),
                    Some(root_seq),
                    format!("outbreak in {city_name} for {dur}d"),
                );
            }
            PlanetIntervention::GlobalAid { target_city } => {
                let mut aided = 0u32;
                for c in &mut self.cities {
                    if target_city == 0 || c.id == target_city {
                        c.pandemic_days_remaining = 0;
                        c.pandemic_root = None;
                        c.order_score = (c.order_score + 16).clamp(-100, 100);
                        c.climate_stress = c.climate_stress.saturating_sub(10);
                        aided += 1;
                    }
                }
                self.push_event(
                    "aid_stabilized",
                    u64::from(target_city),
                    Some(root_seq),
                    format!("{aided} cities stabilized and treated"),
                );
            }
            PlanetIntervention::EconomicShock { origin_city } => {
                let idx = self.city_idx(origin_city);
                let origin_id = self.cities[idx].id;
                let origin_name = self.cities[idx].name;
                self.cities[idx].gdp_per_capita_usd =
                    (self.cities[idx].gdp_per_capita_usd * 85 / 100).max(2_000);
                self.cities[idx].order_score = (self.cities[idx].order_score - 22).clamp(-100, 100);
                let mut neighbors = Vec::new();
                for cor in &self.corridors {
                    if cor.from_city == origin_id {
                        neighbors.push(cor.to_city);
                    } else if cor.to_city == origin_id {
                        neighbors.push(cor.from_city);
                    }
                }
                for nid in &neighbors {
                    let nidx = self.city_idx(*nid);
                    self.cities[nidx].gdp_per_capita_usd =
                        (self.cities[nidx].gdp_per_capita_usd * 95 / 100).max(2_000);
                    self.cities[nidx].order_score =
                        (self.cities[nidx].order_score - 10).clamp(-100, 100);
                }
                self.push_event(
                    "shock_contagion",
                    u64::from(origin_id),
                    Some(root_seq),
                    format!("{origin_name} shock hit {} trade partners", neighbors.len()),
                );
            }
            PlanetIntervention::ClimateAccord => {
                self.temp_anomaly_mdeg_c = (self.temp_anomaly_mdeg_c - 250).clamp(-2_000, 6_000);
                for c in &mut self.cities {
                    c.climate_stress = c.climate_stress.saturating_sub(15);
                    c.order_score = (c.order_score + 10).clamp(-100, 100);
                }
                self.push_event(
                    "accord_ratified",
                    0,
                    Some(root_seq),
                    format!(
                        "temp anomaly reduced to {:+.2}C",
                        f64::from(self.temp_anomaly_mdeg_c) / 1000.0
                    ),
                );
            }
        }
        self.evaluate_goals();
        root_seq
    }

    /// Advances the planetary simulation by `days` days (deterministic multi-year warp).
    pub fn step_days(&mut self, days: u32) {
        for _ in 0..days {
            self.day += 1;
            self.sim_time =
                SimTime::from_micros_since_epoch(self.sim_time.as_micros_since_epoch() + DAY_US);

            if self.heatwave_days_remaining > 0 {
                self.heatwave_days_remaining -= 1;
                if self.heatwave_days_remaining == 0 {
                    self.temp_anomaly_mdeg_c = (self.temp_anomaly_mdeg_c
                        - self.heatwave_delta_mdeg_c / 2)
                        .clamp(-2_000, 6_000);
                    self.heatwave_delta_mdeg_c = 0;
                    let root = self.heatwave_root.take();
                    self.push_event(
                        "heatwave_ended",
                        0,
                        root,
                        "global heatwave subsided".to_owned(),
                    );
                }
            }

            // Pandemic progression & corridor spread every 7 days.
            let infected_before: Vec<bool> = self
                .cities
                .iter()
                .map(|c| c.pandemic_days_remaining > 0)
                .collect();
            let mut spreads: Vec<(u32, u64, &'static str)> = Vec::new();
            for c in &mut self.cities {
                if c.pandemic_days_remaining > 0 {
                    c.pandemic_days_remaining -= 1;
                    if c.pandemic_days_remaining == 0 {
                        c.pandemic_root = None;
                    } else if self.day.is_multiple_of(7)
                        && let Some(root) = c.pandemic_root
                    {
                        for cor in &self.corridors {
                            let neighbor = if cor.from_city == c.id {
                                Some(cor.to_city)
                            } else if cor.to_city == c.id {
                                Some(cor.from_city)
                            } else {
                                None
                            };
                            if let Some(nid) = neighbor
                                && !infected_before[(nid - 1) as usize]
                            {
                                spreads.push((nid, root, c.name));
                                break;
                            }
                        }
                    }
                }
            }
            for (nid, root, from_name) in spreads {
                let idx = self.city_idx(nid);
                if self.cities[idx].pandemic_days_remaining == 0 {
                    self.cities[idx].pandemic_days_remaining = 30;
                    self.cities[idx].pandemic_root = Some(root);
                    self.cities[idx].order_score =
                        (self.cities[idx].order_score - 10).clamp(-100, 100);
                    let to_name = self.cities[idx].name;
                    self.push_event(
                        "pandemic_spread",
                        u64::from(nid),
                        Some(root),
                        format!("spread from {from_name} to {to_name}"),
                    );
                }
            }

            // Exact zero-sum inter-city migration every 10 days.
            if self.day.is_multiple_of(10) {
                for cor in &self.corridors {
                    let i_a = (cor.from_city - 1) as usize;
                    let i_b = (cor.to_city - 1) as usize;
                    let diff = i32::from(self.cities[i_a].order_score)
                        - i32::from(self.cities[i_b].order_score);
                    if diff.abs() >= 10 {
                        let (src, dst) = if diff > 0 { (i_b, i_a) } else { (i_a, i_b) };
                        let delta = (self.cities[src].population / 200).min(1_000);
                        if delta > 0 {
                            self.cities[src].population -= delta;
                            self.cities[dst].population += delta;
                        }
                    }
                }
            }

            // Slow climate & GDP drift.
            if self.day.is_multiple_of(30) {
                for c in &mut self.cities {
                    if self.temp_anomaly_mdeg_c > 1_400 {
                        c.climate_stress = c.climate_stress.saturating_add(1).min(100);
                    } else if self.temp_anomaly_mdeg_c <= 1_000 {
                        c.climate_stress = c.climate_stress.saturating_sub(1);
                    }
                    if c.pandemic_days_remaining == 0 && c.order_score >= 0 {
                        c.gdp_per_capita_usd = c.gdp_per_capita_usd.saturating_add(150);
                    }
                }
            }

            self.evaluate_goals();
        }
    }

    fn evaluate_goals(&mut self) {
        let snap_order = self.compute_global_order();
        let active_pandemics = self
            .cities
            .iter()
            .filter(|c| c.pandemic_days_remaining > 0)
            .count();
        let mut newly_completed: Vec<(u32, &'static str)> = Vec::new();
        for g in &mut self.goals {
            let met = match g.kind {
                1 => {
                    g.progress = snap_order;
                    snap_order >= g.target
                }
                2 => {
                    g.progress = snap_order;
                    snap_order <= g.target
                }
                3 => {
                    let done = self.had_pandemic && active_pandemics == 0;
                    g.progress = i32::from(done);
                    done
                }
                4 => {
                    g.progress = self.temp_anomaly_mdeg_c;
                    self.temp_anomaly_mdeg_c <= g.target
                }
                _ => false,
            };
            if met && !g.completed {
                g.completed = true;
                newly_completed.push((g.id, g.title));
            }
        }
        for (gid, title) in newly_completed {
            self.push_event(
                "planet_goal_completed",
                u64::from(gid),
                None,
                title.to_owned(),
            );
        }
    }

    fn compute_global_order(&self) -> i32 {
        let mut weighted: i128 = 0;
        let mut total_pop: i128 = 0;
        for c in &self.cities {
            weighted += i128::from(c.order_score) * i128::from(c.population);
            total_pop += i128::from(c.population);
        }
        if total_pop == 0 {
            0
        } else {
            (weighted / total_pop).clamp(-100, 100) as i32
        }
    }

    /// Returns a read-only planetary snapshot with deterministic FNV-1a state hash.
    #[must_use]
    pub fn snapshot(&self) -> PlanetSnapshot {
        let mut total_population = 0u64;
        let mut gdp_sum: u128 = 0;
        let mut active_pandemics = 0u32;
        for c in &self.cities {
            total_population = total_population.saturating_add(c.population);
            gdp_sum += u128::from(c.gdp_per_capita_usd) * u128::from(c.population);
            if c.pandemic_days_remaining > 0 {
                active_pandemics += 1;
            }
        }
        let global_gdp_per_capita = if total_population == 0 {
            0
        } else {
            (gdp_sum / u128::from(total_population)) as u32
        };
        let global_order = self.compute_global_order();
        let goals_completed = self.goals.iter().filter(|g| g.completed).count() as u32;

        let mut hash: u64 = 0xcbf2_9ce4_8422_2325
            ^ self.seed
            ^ self.day
            ^ (self.sim_time.as_micros_since_epoch() as u64)
            ^ (self.temp_anomaly_mdeg_c as u64);
        for c in &self.cities {
            for w in [
                u64::from(c.id),
                c.population,
                u64::from(c.gdp_per_capita_usd),
                (c.order_score as i64) as u64,
                u64::from(c.climate_stress),
                u64::from(c.pandemic_days_remaining),
            ] {
                for b in w.to_le_bytes() {
                    hash ^= u64::from(b);
                    hash = hash.wrapping_mul(0x1000_0000_01b3);
                }
            }
        }
        for g in &self.goals {
            for w in [u64::from(g.id), u64::from(g.completed), g.progress as u64] {
                for b in w.to_le_bytes() {
                    hash ^= u64::from(b);
                    hash = hash.wrapping_mul(0x1000_0000_01b3);
                }
            }
        }

        PlanetSnapshot {
            day: self.day,
            sim_time_us: self.sim_time.as_micros_since_epoch(),
            total_population,
            global_order,
            global_gdp_per_capita,
            temp_anomaly_mdeg_c: self.temp_anomaly_mdeg_c,
            active_pandemics,
            city_count: self.cities.len() as u32,
            corridor_count: self.corridors.len() as u32,
            goals_completed,
            goals_total: self.goals.len() as u32,
            event_count: self.events.len() as u64,
            state_hash: hash,
        }
    }

    /// Asserts exact global population conservation across all migration steps.
    ///
    /// # Errors
    /// Returns an error description if total population diverges from initialization.
    pub fn assert_conservation(&self) -> Result<(), String> {
        let sum: u64 = self.cities.iter().map(|c| c.population).sum();
        if sum != self.initial_total_population {
            return Err(format!(
                "planet population {sum} != initial {}",
                self.initial_total_population
            ));
        }
        Ok(())
    }

    /// Returns all modeled cities.
    #[must_use]
    pub fn cities(&self) -> &[PlanetCity] {
        &self.cities
    }

    /// Returns all trade/migration corridors.
    #[must_use]
    pub fn corridors(&self) -> &[TradeCorridor] {
        &self.corridors
    }

    /// Returns all planetary goals.
    #[must_use]
    pub fn goals(&self) -> &[PlanetGoal] {
        &self.goals
    }

    /// Returns all recorded planetary events.
    #[must_use]
    pub fn events(&self) -> &[PlanetEvent] {
        &self.events
    }

    /// Returns all events causally linked to `root_seq` (including root).
    #[must_use]
    pub fn consequences(&self, root_seq: u64) -> Vec<&PlanetEvent> {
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
        self.events.push(PlanetEvent {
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
