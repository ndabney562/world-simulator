//! Planet-scale continuous globe simulation over the whole Earth (ADR 0041, ADR 0050).
//!
//! The board is every place in [`crate::places`]: a few thousand real towns and cities covering
//! every inhabited region, each standing for its share of the world's people. Outbreaks grow in a
//! place, spread to its land neighbours and fly along air links between big cities; disasters,
//! aid and the other interventions act on a place (aid on the places around it too). Population
//! is conserved exactly (alive + dead), iteration is in place-id order, and every roll comes from
//! a counter-based hash keyed by the seed, the day and the place ids involved.

use crate::pathogen::Pathogen;
use crate::places::{self, PlaceTable, great_circle_km};
use ws_exo::{PlanetCoupling, PlanetEnvironment, evaluate_planet_coupling};
use ws_time::SimTime;

const DAY_US: i64 = 86_400_000_000;
/// A new outbreak (or a spread) infects one resident in this many.
const SEED_DIVISOR: u64 = 20_000;

/// Residents infected when an outbreak is seeded: a sliver of the place, at least one, never more
/// than live there.
fn seed_count(population: u64) -> u64 {
    (population / SEED_DIVISOR).max(1).min(population)
}
/// Days after burning out that a recovered place resists reinfection.
const IMMUNITY_DAYS: u32 = 150;
/// World status: deaths in basis points of the starting population that mean Crisis and Collapse.
const CRISIS_DEAD_BP: u64 = 5;
const COLLAPSE_DEAD_BP: u64 = 30;
/// World status: infected people, parts per million of the living, that mean Crisis.
const CRISIS_INFECTED_PPM: u64 = 500;
/// World status: the global order that means Crisis.
const CRISIS_ORDER: i32 = -25;
/// Aid treats the target place and every place within this distance of it.
pub const AID_RADIUS_KM: f64 = 350.0;
/// Land spread: a neighbour's daily chance is the pathogen's base divided by this ...
const LAND_BASE_DIVISOR: u64 = 8;
/// ... plus this many ppm per part per million of the source's people infected (capped by the
/// pathogen's `spread_max_ppm`).
const LAND_PREVALENCE_FACTOR: u64 = 20;
/// Air spread: a hub's daily chance per air link is the pathogen's base divided by this, plus
/// prevalence (capped at half the land maximum).
const AIR_BASE_DIVISOR: u64 = 16;
const AIR_PREVALENCE_FACTOR: u64 = 10;
/// An outbreak carried to a new place runs this percentage of the pathogen's spread duration.
const SPREAD_DURATION_PCT: u32 = 165;
/// Recent flights the snapshot can show (oldest dropped first).
const FLIGHT_MEMORY: usize = 48;

/// Köppen-level macro climate zone of a place.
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

/// One place on the planetary board.
#[derive(Debug, Clone, PartialEq)]
pub struct Place {
    /// 1-based place id (index in [`places::table`] + 1).
    pub id: u32,
    /// Place name.
    pub name: &'static str,
    /// WGS84 latitude in degrees.
    pub lat_deg: f64,
    /// WGS84 longitude in degrees.
    pub lon_deg: f64,
    /// Country index in [`places::table`]`().countries`.
    pub country: u16,
    /// Continent tag (index into [`places::CONTINENTS`]).
    pub continent: u8,
    /// Macro climate zone.
    pub climate: ClimateZone,
    /// Living people the place stands for.
    pub population: u64,
    /// Nominal GDP per capita in USD.
    pub gdp_per_capita_usd: u32,
    /// Societal order/stability score (`-100..=100`).
    pub order_score: i16,
    /// Climate stress index (`0..=100`).
    pub climate_stress: u8,
    /// Remaining days of active outbreak (`0` = none).
    pub pandemic_days_remaining: u32,
    /// Causal root event sequence for the active outbreak.
    pub pandemic_root: Option<u64>,
    /// People currently infected (`0` = none). Always `<= population`.
    pub infected: u64,
    /// People this place has lost to outbreaks and disasters. Removed from `population`.
    pub dead: u64,
    /// Remaining days of an active natural disaster (`0` = none).
    pub disaster_days_remaining: u32,
    /// The active or most recent disaster kind (`None` = never struck).
    pub disaster: Option<DisasterKind>,
    /// Days of immunity left after an outbreak burned out; the place cannot be reinfected.
    pub immune_days_remaining: u32,
    /// What the active outbreak is (`Virus` when none; ADR 0048).
    pub pathogen: Pathogen,
    /// Whether an outbreak has ever reached this place in this run.
    pub reached: bool,
}

/// Natural disaster kinds a god can unleash on a place.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum DisasterKind {
    /// Sudden quake: heaviest immediate toll, long aftermath.
    Earthquake = 1,
    /// Tropical cyclone: wide displacement, floods the water supply.
    Hurricane = 2,
    /// Firestorm: lower toll, large economic damage.
    Wildfire = 3,
    /// River or coastal flood: moderate toll, disease-friendly.
    Flood = 4,
}

impl DisasterKind {
    /// Decodes the FFI tag (`1..=4`); `None` for anything else.
    #[must_use]
    pub fn from_tag(tag: u32) -> Option<Self> {
        match tag {
            1 => Some(Self::Earthquake),
            2 => Some(Self::Hurricane),
            3 => Some(Self::Wildfire),
            4 => Some(Self::Flood),
            _ => None,
        }
    }

    /// The disaster that suits a climate zone, used when the player does not pick one.
    #[must_use]
    pub fn for_climate(climate: ClimateZone) -> Self {
        match climate {
            ClimateZone::Temperate => Self::Earthquake,
            ClimateZone::Tropical => Self::Hurricane,
            ClimateZone::Arid => Self::Wildfire,
            ClimateZone::Subarctic => Self::Flood,
        }
    }

    /// Short lowercase label for event details.
    #[must_use]
    pub fn label(self) -> &'static str {
        match self {
            Self::Earthquake => "earthquake",
            Self::Hurricane => "hurricane",
            Self::Wildfire => "wildfire",
            Self::Flood => "flood",
        }
    }

    /// `(immediate deaths per 100 000 residents, days of aftermath, GDP loss percent)`.
    fn profile(self) -> (u64, u32, u32) {
        match self {
            Self::Earthquake => (300, 21, 10),
            Self::Hurricane => (120, 14, 8),
            Self::Wildfire => (50, 10, 12),
            Self::Flood => (150, 14, 6),
        }
    }
}

/// How worried the world should be, from calm to lost.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
#[repr(u8)]
pub enum WorldStatus {
    /// No outbreak or disaster is active.
    Stable = 0,
    /// Something is active but contained.
    Alert = 1,
    /// Spreading: a large share infected, heavy losses or collapsing order.
    Crisis = 2,
    /// Civilization has collapsed. Latched: the run is lost.
    Collapse = 3,
}

/// Grounded planetary-scale interventions. Place ids out of range fall back to place 1.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlanetIntervention {
    /// Global heatwave shifting temperature anomaly by `delta_mdeg_c` millidegrees Celsius.
    GlobalHeatwave {
        /// Temperature shift in millidegrees C (clamped to `-2000..=3000`).
        delta_mdeg_c: i32,
        /// Duration in days.
        duration_days: u32,
    },
    /// Outbreak of the virus starting at place `origin`.
    Pandemic {
        /// Origin place id.
        origin: u32,
        /// Duration in days.
        duration_days: u32,
    },
    /// Outbreak of a chosen [`Pathogen`] (ADR 0048); `Pandemic` is the same with the virus.
    PandemicOf {
        /// Origin place id.
        origin: u32,
        /// Duration in days.
        duration_days: u32,
        /// What spreads.
        pathogen: Pathogen,
    },
    /// Humanitarian & medical aid to place `target` and every place within [`AID_RADIUS_KM`]
    /// (`target == 0` aids every place).
    GlobalAid {
        /// Target place id, or `0` for all places.
        target: u32,
    },
    /// Macro-economic shock at place `origin`, radiating to its land neighbours.
    EconomicShock {
        /// Origin place id.
        origin: u32,
    },
    /// International climate accord reducing warming anomaly and boosting order.
    ClimateAccord,
    /// Natural disaster striking one place; survivors flee to a neighbour.
    Disaster {
        /// Target place id.
        place: u32,
        /// Disaster kind; `None` picks the one that suits the place's climate.
        kind: Option<DisasterKind>,
    },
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
    /// Subject place or goal ID.
    pub subject: u64,
    /// Root intervention sequence number if downstream consequence.
    pub cause_seq: Option<u64>,
    /// Human-readable factual detail.
    pub detail: String,
}

/// An outbreak carried along an air link (the page draws an arc for the recent ones).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Flight {
    /// Day it landed.
    pub day: u64,
    /// Place id it left.
    pub from: u32,
    /// Place id it seeded.
    pub to: u32,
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
    /// Living people across all places.
    pub total_population: u64,
    /// Population-weighted global order score (`-100..=100`).
    pub global_order: i32,
    /// Population-weighted GDP per capita in USD.
    pub global_gdp_per_capita: u32,
    /// Global temperature anomaly in millidegrees Celsius (e.g. `1200` = `+1.20°C`).
    pub temp_anomaly_mdeg_c: i32,
    /// Places with an active outbreak.
    pub active_pandemics: u32,
    /// Places modelled.
    pub place_count: u32,
    /// Undirected land links.
    pub land_link_count: u32,
    /// Undirected air links.
    pub air_link_count: u32,
    /// Completed planetary goals.
    pub goals_completed: u32,
    /// Total planetary goals.
    pub goals_total: u32,
    /// Total causal events recorded.
    pub event_count: u64,
    /// Deterministic 64-bit FNV-1a digest of planetary state.
    pub state_hash: u64,
    /// People infected right now.
    pub total_infected: u64,
    /// People lost so far to outbreaks and disasters.
    pub total_dead: u64,
    /// Places with a disaster still unfolding.
    pub active_disasters: u32,
    /// World status meter (latched at `Collapse`).
    pub world_status: WorldStatus,
    /// Places an outbreak has ever reached this run.
    pub places_reached: u32,
    /// Countries with a reached place.
    pub countries_reached: u32,
    /// Continents with a reached place.
    pub continents_reached: u32,
}

/// Continuous-globe planetary simulation driver.
#[derive(Debug, Clone)]
pub struct PlanetSimulation {
    seed: u64,
    day: u64,
    sim_time: SimTime,
    places: Vec<Place>,
    goals: Vec<PlanetGoal>,
    events: Vec<PlanetEvent>,
    flights: Vec<Flight>,
    next_seq: u64,
    initial_total_population: u64,
    temp_anomaly_mdeg_c: i32,
    heatwave_days_remaining: u32,
    heatwave_delta_mdeg_c: i32,
    heatwave_root: Option<u64>,
    had_pandemic: bool,
    collapsed: bool,
    env: PlanetEnvironment,
}

fn fnv(hash: u64, word: u64) -> u64 {
    (hash ^ word).wrapping_mul(0x0000_0100_0000_01b3)
}

impl PlanetSimulation {
    /// Creates a deterministic planet over every place in [`places::table`].
    #[must_use]
    pub fn new(seed: u64, start_time: SimTime) -> Self {
        let table = places::table();
        let mut places = Vec::with_capacity(table.places.len());
        let mut initial_total_population = 0u64;
        for (i, p) in table.places.iter().enumerate() {
            let id = i as u32 + 1;
            let jitter =
                ((seed ^ u64::from(id).wrapping_mul(0x9e37_79b9_7f4a_7c15)) % 9) as i16 - 4;
            let country = &table.countries[usize::from(p.country)];
            initial_total_population += p.population;
            places.push(Place {
                id,
                name: p.name.as_str(),
                lat_deg: p.lat_deg,
                lon_deg: p.lon_deg,
                country: p.country,
                continent: country.continent,
                climate: p.climate,
                population: p.population,
                gdp_per_capita_usd: country.gdp_per_capita_usd,
                order_score: jitter,
                climate_stress: match p.climate {
                    ClimateZone::Arid => 28,
                    ClimateZone::Tropical => 22,
                    ClimateZone::Temperate => 14,
                    ClimateZone::Subarctic => 10,
                },
                pandemic_days_remaining: 0,
                pandemic_root: None,
                infected: 0,
                dead: 0,
                disaster_days_remaining: 0,
                disaster: None,
                immune_days_remaining: 0,
                pathogen: Pathogen::Virus,
                reached: false,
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
            places,
            goals,
            events: Vec::new(),
            flights: Vec::new(),
            next_seq: 1,
            initial_total_population,
            temp_anomaly_mdeg_c: 1_200,
            heatwave_days_remaining: 0,
            heatwave_delta_mdeg_c: 0,
            heatwave_root: None,
            had_pandemic: false,
            collapsed: false,
            env: PlanetEnvironment::EARTH,
        }
    }

    /// Current planetary surface gravity and sea-level atmospheric density.
    #[must_use]
    pub fn planet_environment(&self) -> PlanetEnvironment {
        self.env
    }

    /// Coupled biome-flyer and planetary air-travel/habitability evaluation for the current world.
    #[must_use]
    pub fn planet_coupling(&self) -> PlanetCoupling {
        evaluate_planet_coupling(self.env.g_earth, self.env.rho_air)
    }

    /// Updates planetary gravity (`g_earth`) and sea-level air density (`rho_air`), returning the
    /// coupled biome-flyer, habitability, and air-travel spread multiplier.
    pub fn set_planet_environment(&mut self, g_earth: f64, rho_air: f64) -> PlanetCoupling {
        let coupling = evaluate_planet_coupling(g_earth, rho_air);
        self.env = coupling.env;
        coupling
    }

    fn idx(&self, place_id: u32) -> usize {
        if place_id >= 1 && (place_id as usize) <= self.places.len() {
            (place_id - 1) as usize
        } else {
            0
        }
    }

    /// The place nearest to a point, as `(place id, km)` (the nearest coast or island place on
    /// open ocean). Ties keep the lower id.
    #[must_use]
    pub fn nearest_place(&self, lat: f64, lon: f64) -> (u32, f64) {
        let (i, km) = places::table().nearest(lat, lon);
        (i as u32 + 1, km)
    }

    /// Applies a planetary-scale intervention and returns the root event sequence number.
    pub fn apply(&mut self, intervention: PlanetIntervention) -> u64 {
        self.apply_caused_by(intervention, None)
    }

    /// Applies an intervention whose root event is caused by `cause_seq` (an event raised by a
    /// layer above, such as the campaign's `world_strikes`), so `consequences(cause_seq)` reaches
    /// the intervention. Returns the intervention's root sequence number.
    pub fn apply_caused_by(
        &mut self,
        intervention: PlanetIntervention,
        cause_seq: Option<u64>,
    ) -> u64 {
        // Place subjects name the place the intervention actually hits (out-of-range ids fall back
        // to the first place in `idx`), so the root event and its consequences agree.
        let resolved = |id: u32| u64::from(self.places[self.idx(id)].id);
        let (kind, subject) = match intervention {
            PlanetIntervention::GlobalHeatwave { .. } => ("global_heatwave", 0),
            PlanetIntervention::Pandemic { origin, .. }
            | PlanetIntervention::PandemicOf { origin, .. } => {
                ("pandemic_started", resolved(origin))
            }
            PlanetIntervention::GlobalAid { target } => {
                ("global_aid", if target == 0 { 0 } else { resolved(target) })
            }
            PlanetIntervention::EconomicShock { origin } => ("economic_shock", resolved(origin)),
            PlanetIntervention::ClimateAccord => ("climate_accord", 0),
            PlanetIntervention::Disaster { place, .. } => ("disaster_struck", resolved(place)),
        };
        let root_seq = self.push_event(kind, subject, cause_seq, format!("{intervention:?}"));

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
                for c in &mut self.places {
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
                origin,
                duration_days,
            }
            | PlanetIntervention::PandemicOf {
                origin,
                duration_days,
                ..
            } => {
                let pathogen = match intervention {
                    PlanetIntervention::PandemicOf { pathogen, .. } => pathogen,
                    _ => Pathogen::Virus,
                };
                let idx = self.idx(origin);
                let dur = duration_days.max(1);
                self.had_pandemic = true;
                let p = &mut self.places[idx];
                p.pandemic_days_remaining = p.pandemic_days_remaining.max(dur);
                p.pandemic_root = Some(root_seq);
                if p.infected == 0 {
                    p.pathogen = pathogen;
                }
                p.order_score = (p.order_score - 16).clamp(-100, 100);
                let seeded = seed_count(p.population);
                p.infected = p.infected.max(seeded);
                p.reached |= p.infected > 0;
                let (id, name) = (p.id, p.name);
                self.push_event(
                    "pandemic_outbreak",
                    u64::from(id),
                    Some(root_seq),
                    match pathogen {
                        Pathogen::Virus => format!("outbreak in {name} for {dur}d"),
                        other => format!(
                            "{} outbreak in {name} for {dur}d",
                            other.label().to_lowercase()
                        ),
                    },
                );
            }
            PlanetIntervention::GlobalAid { target } => {
                let (aided, name) = self.aid(target);
                self.push_event(
                    "aid_stabilized",
                    subject,
                    Some(root_seq),
                    match name {
                        Some(name) => {
                            format!("{aided} places around {name} stabilized and treated")
                        }
                        None => format!("{aided} places stabilized and treated"),
                    },
                );
            }
            PlanetIntervention::EconomicShock { origin } => {
                let idx = self.idx(origin);
                let table = places::table();
                let p = &mut self.places[idx];
                let (origin_id, origin_name) = (p.id, p.name);
                p.gdp_per_capita_usd = (p.gdp_per_capita_usd * 85 / 100).max(500);
                p.order_score = (p.order_score - 22).clamp(-100, 100);
                let neighbours = table.land(idx);
                for &n in neighbours {
                    let q = &mut self.places[n as usize];
                    q.gdp_per_capita_usd = (q.gdp_per_capita_usd * 95 / 100).max(500);
                    q.order_score = (q.order_score - 10).clamp(-100, 100);
                }
                self.push_event(
                    "shock_contagion",
                    u64::from(origin_id),
                    Some(root_seq),
                    format!("{origin_name} shock hit {} neighbours", neighbours.len()),
                );
            }
            PlanetIntervention::Disaster { place, kind } => {
                self.strike_disaster(place, kind, root_seq);
            }
            PlanetIntervention::ClimateAccord => {
                self.temp_anomaly_mdeg_c = (self.temp_anomaly_mdeg_c - 250).clamp(-2_000, 6_000);
                for c in &mut self.places {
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

    /// Whether place `id` lies within [`AID_RADIUS_KM`] of place `centre` (aid's reach).
    #[must_use]
    pub fn within_aid_radius(&self, centre: u32, id: u32) -> bool {
        let (a, b) = (&self.places[self.idx(centre)], &self.places[self.idx(id)]);
        great_circle_km(a.lat_deg, a.lon_deg, b.lat_deg, b.lon_deg) <= AID_RADIUS_KM
    }

    /// Treats `target` and the places within [`AID_RADIUS_KM`] (every place for `0`): ends their
    /// outbreaks and lifts their order. Returns how many places and the target's name.
    fn aid(&mut self, target: u32) -> (u32, Option<&'static str>) {
        let centre = (target != 0).then(|| {
            let p = &self.places[self.idx(target)];
            (p.lat_deg, p.lon_deg, p.name)
        });
        let mut aided = 0u32;
        for c in &mut self.places {
            if let Some((lat, lon, _)) = centre
                && great_circle_km(lat, lon, c.lat_deg, c.lon_deg) > AID_RADIUS_KM
            {
                continue;
            }
            c.pandemic_days_remaining = 0;
            c.pandemic_root = None;
            c.infected = 0;
            c.pathogen = Pathogen::Virus;
            c.order_score = (c.order_score + 16).clamp(-100, 100);
            c.climate_stress = c.climate_stress.saturating_sub(10);
            aided += 1;
        }
        (aided, centre.map(|c| c.2))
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

            self.step_outbreaks();
            self.step_disasters();

            // Slow climate & GDP drift.
            if self.day.is_multiple_of(30) {
                let warm = self.temp_anomaly_mdeg_c > 1_400;
                let cool = self.temp_anomaly_mdeg_c <= 1_000;
                for c in &mut self.places {
                    if warm {
                        c.climate_stress = c.climate_stress.saturating_add(1).min(100);
                    } else if cool {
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
        let active = self.places.iter().any(|c| c.pandemic_days_remaining > 0);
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
                    let done = self.had_pandemic && !active;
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
        for c in &self.places {
            weighted += i128::from(c.order_score) * i128::from(c.population);
            total_pop += i128::from(c.population);
        }
        if total_pop == 0 {
            0
        } else {
            (weighted / total_pop).clamp(-100, 100) as i32
        }
    }

    /// The day reached (cheaper than [`PlanetSimulation::snapshot`]).
    #[must_use]
    pub fn day(&self) -> u64 {
        self.day
    }

    /// Deterministic FNV-1a digest of the planet's state (word-wise).
    #[must_use]
    pub fn state_hash(&self) -> u64 {
        let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
        for w in [
            self.seed,
            self.day,
            self.sim_time.as_micros_since_epoch() as u64,
            i64::from(self.temp_anomaly_mdeg_c) as u64,
        ] {
            hash = fnv(hash, w);
        }
        for c in &self.places {
            for w in [
                c.population,
                u64::from(c.gdp_per_capita_usd),
                i64::from(c.order_score) as u64,
                u64::from(c.climate_stress),
                u64::from(c.pandemic_days_remaining),
                c.infected,
                c.dead,
                u64::from(c.disaster_days_remaining),
                c.disaster.map_or(0, |d| u64::from(d as u8)),
                u64::from(c.immune_days_remaining),
                (u64::from(c.pathogen as u8) << 1) | u64::from(c.reached),
            ] {
                hash = fnv(hash, w);
            }
        }
        for g in &self.goals {
            for w in [
                u64::from(g.id),
                u64::from(g.completed),
                i64::from(g.progress) as u64,
            ] {
                hash = fnv(hash, w);
            }
        }
        let mut hash = fnv(hash, u64::from(self.collapsed));
        if !self.env.is_earth_baseline() {
            let env_word = (u64::from(self.env.g_milli()) << 16) | u64::from(self.env.rho_milli());
            hash = fnv(hash, env_word);
        }
        hash
    }

    /// Returns a read-only planetary snapshot with deterministic state hash.
    #[must_use]
    pub fn snapshot(&self) -> PlanetSnapshot {
        let table = places::table();
        let mut total_population = 0u64;
        let mut gdp_sum: u128 = 0;
        let (mut active_pandemics, mut active_disasters, mut reached) = (0u32, 0u32, 0u32);
        let (mut total_infected, mut total_dead) = (0u64, 0u64);
        let mut countries = vec![false; table.countries.len()];
        let mut continents = [false; places::CONTINENTS.len()];
        for c in &self.places {
            total_population += c.population;
            total_infected += c.infected;
            total_dead += c.dead;
            gdp_sum += u128::from(c.gdp_per_capita_usd) * u128::from(c.population);
            active_pandemics += u32::from(c.pandemic_days_remaining > 0);
            active_disasters += u32::from(c.disaster_days_remaining > 0);
            if c.reached {
                reached += 1;
                countries[usize::from(c.country)] = true;
                continents[usize::from(c.continent)] = true;
            }
        }
        let global_gdp_per_capita = if total_population == 0 {
            0
        } else {
            (gdp_sum / u128::from(total_population)) as u32
        };
        PlanetSnapshot {
            day: self.day,
            sim_time_us: self.sim_time.as_micros_since_epoch(),
            total_population,
            global_order: self.compute_global_order(),
            global_gdp_per_capita,
            temp_anomaly_mdeg_c: self.temp_anomaly_mdeg_c,
            active_pandemics,
            place_count: self.places.len() as u32,
            land_link_count: table.land_link_count as u32,
            air_link_count: table.air_link_count as u32,
            goals_completed: self.goals.iter().filter(|g| g.completed).count() as u32,
            goals_total: self.goals.len() as u32,
            event_count: self.events.len() as u64,
            state_hash: self.state_hash(),
            total_infected,
            total_dead,
            active_disasters,
            world_status: self.world_status(),
            places_reached: reached,
            countries_reached: countries.iter().filter(|&&c| c).count() as u32,
            continents_reached: continents.iter().filter(|&&c| c).count() as u32,
        }
    }

    /// Asserts exact global population conservation.
    ///
    /// # Errors
    /// Returns an error description if total population diverges from initialization.
    pub fn assert_conservation(&self) -> Result<(), String> {
        let alive: u64 = self.places.iter().map(|c| c.population).sum();
        let dead: u64 = self.places.iter().map(|c| c.dead).sum();
        if alive + dead != self.initial_total_population {
            return Err(format!(
                "planet population {alive} + dead {dead} != initial {}",
                self.initial_total_population
            ));
        }
        if let Some(c) = self.places.iter().find(|c| c.infected > c.population) {
            return Err(format!("place {} has more infected than residents", c.id));
        }
        Ok(())
    }

    /// Every place on the board, by id order.
    #[must_use]
    pub fn places(&self) -> &[Place] {
        &self.places
    }

    /// Place `id`, if it exists.
    #[must_use]
    pub fn place(&self, id: u32) -> Option<&Place> {
        id.checked_sub(1).and_then(|i| self.places.get(i as usize))
    }

    /// The static place table the board is built on (links, countries).
    #[must_use]
    pub fn table(&self) -> &'static PlaceTable {
        places::table()
    }

    /// Recent air spreads, oldest first (at most the last few dozen).
    #[must_use]
    pub fn flights(&self) -> &[Flight] {
        &self.flights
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

    /// Current world status: latched `Collapse`, else read live from the global shares.
    #[must_use]
    pub fn world_status(&self) -> WorldStatus {
        if self.collapsed {
            return WorldStatus::Collapse;
        }
        let (mut alive, mut infected, mut dead, mut disasters) = (0u64, 0u64, 0u64, false);
        for c in &self.places {
            alive += c.population;
            infected += c.infected;
            dead += c.dead;
            disasters |= c.disaster_days_remaining > 0;
        }
        if u128::from(infected) * 1_000_000 >= u128::from(alive) * u128::from(CRISIS_INFECTED_PPM)
            || dead * 10_000 >= self.initial_total_population * CRISIS_DEAD_BP
            || self.compute_global_order() <= CRISIS_ORDER
        {
            WorldStatus::Crisis
        } else if infected > 0 || disasters {
            WorldStatus::Alert
        } else {
            WorldStatus::Stable
        }
    }

    /// Deterministic roll in `0..1_000_000` keyed by the seed, day and a stable salt.
    fn roll_ppm(&self, salt: u64) -> u64 {
        let mut x = self.seed
            ^ self.day.wrapping_mul(0x9e37_79b9_7f4a_7c15)
            ^ salt.wrapping_mul(0xbf58_476d_1ce4_e5b9);
        x ^= x >> 30;
        x = x.wrapping_mul(0xbf58_476d_1ce4_e5b9);
        x ^= x >> 27;
        x = x.wrapping_mul(0x94d0_49bb_1331_11eb);
        x ^= x >> 31;
        x % 1_000_000
    }

    /// Moves `n` residents from place `from` to `to` (zero-sum).
    fn move_people(&mut self, from: usize, to: usize, n: u64) {
        let n = n.min(self.places[from].population);
        self.places[from].population -= n;
        self.places[to].population += n;
        let kept = self.places[from].infected.min(self.places[from].population);
        self.places[from].infected = kept;
    }

    /// Records `n` deaths in place `idx`, clamped so population never underflows.
    fn kill(&mut self, idx: usize, n: u64) -> u64 {
        let p = &mut self.places[idx];
        let n = n.min(p.population);
        p.population -= n;
        p.dead += n;
        p.infected = p.infected.min(p.population);
        n
    }

    /// Seeds an outbreak carried from `src` into `dst` (a spread, a flight or refugees).
    fn seed_from(&mut self, src: usize, dst: usize) {
        let (pathogen, root) = (self.places[src].pathogen, self.places[src].pandemic_root);
        let d = &mut self.places[dst];
        d.infected = seed_count(d.population);
        d.pathogen = pathogen;
        d.pandemic_days_remaining =
            pathogen.profile().spread_duration_days * SPREAD_DURATION_PCT / 100;
        d.pandemic_root = root;
        d.order_score = (d.order_score - 10).clamp(-100, 100);
        d.reached |= d.infected > 0;
    }

    /// Daily outbreak step: growth, deaths, burn-out, and spread over land and air.
    fn step_outbreaks(&mut self) {
        let mut ended: Vec<usize> = Vec::new();
        for idx in 0..self.places.len() {
            let c = &self.places[idx];
            if c.pandemic_days_remaining == 0 {
                continue;
            }
            let pop = u128::from(c.population.max(1));
            let infected = u128::from(c.infected);
            let profile = c.pathogen.profile();
            let rate = if c.disaster_days_remaining > 0 {
                profile.growth_disaster_pct
            } else {
                profile.growth_pct
            };
            let fresh = (infected * rate * (pop - infected.min(pop)) / (100 * pop)) as u64;
            let deaths = (c.infected * profile.lethality_per_mille).div_ceil(1_000);
            let c = &mut self.places[idx];
            c.infected = (c.infected + fresh).min(c.population);
            // Outbreak victims come out of the infected, not the healthy; subtract before
            // `kill` clamps infected to the surviving population so nobody is counted twice.
            c.infected -= deaths.min(c.infected);
            self.kill(idx, deaths);
            let c = &mut self.places[idx];
            c.pandemic_days_remaining -= 1;
            if c.pandemic_days_remaining == 0 || c.infected == 0 {
                ended.push(idx);
            }
        }
        for &idx in &ended {
            let c = &mut self.places[idx];
            let root = c.pandemic_root.take();
            c.pandemic_days_remaining = 0;
            c.infected = 0;
            c.pathogen = Pathogen::Virus;
            c.immune_days_remaining = IMMUNITY_DAYS;
            let (id, name, dead) = (c.id, c.name, c.dead);
            self.push_event(
                "pandemic_ended",
                u64::from(id),
                root,
                format!("outbreak in {name} burned out, {dead} dead"),
            );
        }

        // Spread: every infected place rolls once a day for each land neighbour and air link that
        // could still catch it, in id order. Rolls are keyed by (source, destination, route).
        let table = places::table();
        let air_permille = u64::from(self.planet_coupling().air_spread_permille);
        let mut spreads: Vec<(usize, usize, bool)> = Vec::new();
        for src in 0..self.places.len() {
            let s = &self.places[src];
            if s.infected == 0 || s.pandemic_days_remaining == 0 {
                continue;
            }
            let prevalence_ppm =
                u64::try_from(u128::from(s.infected) * 1_000_000 / u128::from(s.population.max(1)))
                    .unwrap_or(u64::MAX);
            let profile = s.pathogen.profile();
            let land = (profile.spread_base_ppm / LAND_BASE_DIVISOR
                + prevalence_ppm.saturating_mul(LAND_PREVALENCE_FACTOR))
            .min(profile.spread_max_ppm);
            let air_raw = profile.spread_base_ppm / AIR_BASE_DIVISOR
                + prevalence_ppm.saturating_mul(AIR_PREVALENCE_FACTOR);
            for &dst in table.land(src) {
                let d = &self.places[dst as usize];
                if d.infected > 0 || d.immune_days_remaining > 0 || d.population == 0 {
                    continue;
                }
                let salt = ((src as u64) << 33) | (u64::from(dst) << 1);
                if self.roll_ppm(salt) < land {
                    spreads.push((src, dst as usize, false));
                }
            }
            if air_permille > 0 {
                for (&dst, &weight) in table.air(src).iter().zip(table.air_weights(src)) {
                    let d = &self.places[dst as usize];
                    if d.infected > 0 || d.immune_days_remaining > 0 || d.population == 0 {
                        continue;
                    }
                    let w = u64::from(weight);
                    let chance = if air_permille == 1_000 {
                        let air_cap =
                            (profile.spread_max_ppm / 2 * w / 50).min(profile.spread_max_ppm);
                        (air_raw * w / 50).min(air_cap)
                    } else {
                        let scaled_raw = air_raw.saturating_mul(air_permille) / 1_000;
                        let air_cap = ((profile.spread_max_ppm / 2 * w / 50)
                            .saturating_mul(air_permille)
                            / 1_000)
                            .min(profile.spread_max_ppm);
                        (scaled_raw * w / 50).min(air_cap)
                    };
                    let salt = ((src as u64) << 33) | (u64::from(dst) << 1) | 1;
                    if self.roll_ppm(salt) < chance {
                        spreads.push((src, dst as usize, true));
                    }
                }
            }
        }
        for (src, dst, by_air) in spreads {
            if self.places[dst].infected > 0 {
                continue; // an earlier source in id order got there first today
            }
            self.seed_from(src, dst);
            let (root, to_id, to_name, from_name) = (
                self.places[dst].pandemic_root,
                self.places[dst].id,
                self.places[dst].name,
                self.places[src].name,
            );
            if by_air {
                if self.flights.len() == FLIGHT_MEMORY {
                    self.flights.remove(0);
                }
                self.flights.push(Flight {
                    day: self.day,
                    from: self.places[src].id,
                    to: to_id,
                });
            }
            self.push_event(
                if by_air {
                    "pandemic_flight"
                } else {
                    "pandemic_spread"
                },
                u64::from(to_id),
                root,
                if by_air {
                    format!("a flight carried it from {from_name} to {to_name}")
                } else {
                    format!("spread from {from_name} to {to_name}")
                },
            );
        }
        // A day of immunity passes (after today's spread checks) for every place except those that
        // burned out today, so a recovered place resists reinfection for the next IMMUNITY_DAYS
        // days, not one fewer.
        let mut e = ended.iter().peekable();
        for (i, c) in self.places.iter_mut().enumerate() {
            if e.peek() == Some(&&i) {
                e.next();
            } else {
                c.immune_days_remaining = c.immune_days_remaining.saturating_sub(1);
            }
        }
        self.check_collapse();
    }

    /// Ticks disaster aftermath timers down.
    fn step_disasters(&mut self) {
        for c in &mut self.places {
            c.disaster_days_remaining = c.disaster_days_remaining.saturating_sub(1);
        }
    }

    /// Latches `Collapse` the first time losses pass the line.
    fn check_collapse(&mut self) {
        if self.collapsed {
            return;
        }
        let dead: u64 = self.places.iter().map(|c| c.dead).sum();
        if dead * 10_000 >= self.initial_total_population * COLLAPSE_DEAD_BP {
            self.collapsed = true;
            self.push_event(
                "civilization_collapse",
                0,
                None,
                format!("{dead} dead: civilization has collapsed"),
            );
        }
    }

    /// Applies a disaster to one place and sends survivors fleeing to a land neighbour.
    fn strike_disaster(&mut self, place: u32, kind: Option<DisasterKind>, root_seq: u64) {
        let idx = self.idx(place);
        let kind = kind.unwrap_or_else(|| DisasterKind::for_climate(self.places[idx].climate));
        let (per_100k, days, gdp_loss) = kind.profile();
        let toll =
            u64::try_from(u128::from(self.places[idx].population) * u128::from(per_100k) / 100_000)
                .unwrap_or(0)
                .max(1);
        let killed = self.kill(idx, toll);
        let c = &mut self.places[idx];
        c.disaster = Some(kind);
        c.disaster_days_remaining = days;
        c.order_score = (c.order_score - 18).clamp(-100, 100);
        c.gdp_per_capita_usd = (c.gdp_per_capita_usd * (100 - gdp_loss) / 100).max(500);
        let (id, name, pop) = (c.id, c.name, c.population);
        self.push_event(
            "disaster_struck",
            u64::from(id),
            Some(root_seq),
            format!("{} in {name}: {killed} dead", kind.label()),
        );
        // Survivors flee to the best-ordered land neighbour (ties: lowest id).
        let mut best: Option<usize> = None;
        for &o in places::table().land(idx) {
            let o = o as usize;
            if best.is_none_or(|b| self.places[o].order_score > self.places[b].order_score) {
                best = Some(o);
            }
        }
        let displaced = (pop / 200).min(5_000);
        if let Some(to) = best.filter(|_| displaced > 0) {
            let carries = self.places[idx].infected > 0
                && self.places[to].infected == 0
                && self.places[to].immune_days_remaining == 0;
            self.move_people(idx, to, displaced);
            let to_name = self.places[to].name;
            self.push_event(
                "disaster_refugees",
                u64::from(self.places[to].id),
                Some(root_seq),
                format!("{displaced} flee {name} for {to_name}"),
            );
            if carries {
                self.seed_from(idx, to);
                let (tid, root) = (self.places[to].id, self.places[to].pandemic_root);
                self.push_event(
                    "pandemic_spread",
                    u64::from(tid),
                    root,
                    format!("refugees carried the outbreak from {name} to {to_name}"),
                );
            }
        }
        self.check_collapse();
    }

    /// Records a causal event raised by a layer above the planet (the campaign rules, ADR 0045)
    /// in the same log, so the feed and provenance see it. Returns its sequence number.
    pub fn record_event(
        &mut self,
        kind: &'static str,
        subject: u64,
        cause_seq: Option<u64>,
        detail: String,
    ) -> u64 {
        self.push_event(kind, subject, cause_seq, detail)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seeding_never_infects_more_than_live_in_the_place() {
        assert_eq!(seed_count(0), 0);
        assert_eq!(seed_count(1), 1);
        assert_eq!(seed_count(19_999), 1);
        assert_eq!(seed_count(40_000), 2);

        let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
        sim.places[0].population = 0;
        sim.apply(PlanetIntervention::Pandemic {
            origin: 1,
            duration_days: 30,
        });
        assert_eq!(sim.places[0].infected, 0);
        assert!(!sim.places[0].reached);
    }

    #[test]
    fn a_disaster_that_displaces_nobody_logs_no_refugees() {
        let mut sim = PlanetSimulation::new(42, SimTime::EPOCH);
        sim.places[3].population = 150; // after the toll, fewer than 200 live: nobody flees
        let root = sim.apply(PlanetIntervention::Disaster {
            place: 4,
            kind: Some(DisasterKind::Flood),
        });
        assert!(
            sim.consequences(root)
                .iter()
                .all(|e| e.kind != "disaster_refugees")
        );
    }

    #[test]
    fn thin_air_grounds_all_air_spread_flights_and_earth_stays_identical() {
        let mut earth = PlanetSimulation::new(9, SimTime::EPOCH);
        let mut mars = PlanetSimulation::new(9, SimTime::EPOCH);
        let mut high_g = PlanetSimulation::new(9, SimTime::EPOCH);
        let nairobi = earth.nearest_place(-1.29, 36.82).0;
        mars.set_planet_environment(0.38, 0.05);
        high_g.set_planet_environment(2.0, 1.225);
        assert_ne!(earth.state_hash(), mars.state_hash());

        for sim in [&mut earth, &mut mars, &mut high_g] {
            sim.apply(PlanetIntervention::Pandemic {
                origin: nairobi,
                duration_days: 120,
            });
            sim.step_days(90);
        }

        assert!(!earth.flights().is_empty(), "Earth baseline has flights");
        assert!(
            mars.flights().is_empty(),
            "Mars thin air (0.05 kg/m³) grounds all air spread"
        );
        let flight_events = |s: &PlanetSimulation| {
            s.events()
                .iter()
                .filter(|e| e.kind == "pandemic_flight")
                .count()
        };
        assert!(
            flight_events(&high_g) < flight_events(&earth),
            "High gravity strictly reduces planetary air spread ({} vs {})",
            flight_events(&high_g),
            flight_events(&earth)
        );
    }
}
