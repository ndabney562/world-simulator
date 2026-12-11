//! Global open-data region tiles and multi-block population synthesis (ADR 0041).
//!
//! Unlike the single-block Bay Ridge Vertical Slice (`slice::BLOCK_BUILDINGS`),
//! [`RegionTile`] represents any neighborhood or city block anywhere on Earth
//! using WGS84 picodegree coordinates, open-data building attributes, and a
//! pedestrian/road graph, with Tier-1 deterministic population synthesis.

use crate::slice::{BLOCK_BUILDINGS, DATASET_VERSION, EXTRACT_SHA256, GeoPoint, population::Role};
use core::fmt;
use core::num::NonZeroU64;
use std::collections::{BTreeMap, BTreeSet};
use ws_ecs::EntityId;
use ws_rng::{Purpose, below, derive};

/// Current on-disk JSON format version for global [`RegionTile`] files.
pub const REGION_TILE_FORMAT_VERSION: u32 = 1;
const PDEG: i64 = 1_000_000_000_000;
const REGION_RESIDENT_ID: Purpose = Purpose::new("ws-world/region/resident-id");
const REGION_SIZE: Purpose = Purpose::new("ws-world/region/household-size");
const REGION_AGE: Purpose = Purpose::new("ws-world/region/age");

/// Functional land-use classification for an open-data building.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum BuildingUse {
    /// Primarily housing.
    Residential,
    /// Shops, offices, or hospitality.
    Commercial,
    /// Ground-floor retail with housing above.
    MixedUse,
    /// Schools, clinics, transit stations, or civic halls.
    Civic,
    /// Warehouses or light industry.
    Industrial,
    /// Unclassified or accessory structure.
    Other,
}

impl BuildingUse {
    /// Canonical lowercase JSON string representation.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Residential => "residential",
            Self::Commercial => "commercial",
            Self::MixedUse => "mixed_use",
            Self::Civic => "civic",
            Self::Industrial => "industrial",
            Self::Other => "other",
        }
    }

    /// Parses a canonical [`BuildingUse`] label.
    ///
    /// # Errors
    /// Returns [`RegionError::Json`] if `value` is not a recognized use kind.
    pub fn parse(value: &str) -> Result<Self, RegionError> {
        match value {
            "residential" => Ok(Self::Residential),
            "commercial" => Ok(Self::Commercial),
            "mixed_use" => Ok(Self::MixedUse),
            "civic" => Ok(Self::Civic),
            "industrial" => Ok(Self::Industrial),
            "other" => Ok(Self::Other),
            _ => Err(RegionError::Json(format!("unknown building use {value:?}"))),
        }
    }
}

/// Provenance and bounding metadata for one global [`RegionTile`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegionMetadata {
    /// Stable kebab-case identifier (e.g. `"jp-tokyo-shibuya"`).
    pub id: String,
    /// Human-readable display name (e.g. `"Shibuya, Tokyo"`).
    pub name: String,
    /// Local scene origin in WGS84 picodegrees.
    pub origin: GeoPoint,
    /// Southern bounding latitude in picodegrees.
    pub bbox_south_pdeg: i64,
    /// Western bounding longitude in picodegrees.
    pub bbox_west_pdeg: i64,
    /// Northern bounding latitude in picodegrees.
    pub bbox_north_pdeg: i64,
    /// Eastern bounding longitude in picodegrees.
    pub bbox_east_pdeg: i64,
    /// Open-data provenance label (e.g. `"osm-overture-v1"`).
    pub source: String,
    /// Hex SHA-256 of the source extract.
    pub dataset_sha256: String,
    /// Reference WorldPop/census population density in residents per km².
    pub population_density_per_km2: u32,
}

/// One open-data building footprint inside a [`RegionTile`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegionBuilding {
    /// Unique stable building identifier within this region tile.
    pub source_id: u64,
    /// Street address or OSM label.
    pub address: String,
    /// Functional use category.
    pub use_kind: BuildingUse,
    /// Roof height above ground in millimetres.
    pub height_mm: u32,
    /// Number of floors (>= 1).
    pub floors: u16,
    /// Residential units available for household synthesis.
    pub residential_units: u32,
    /// Building centroid in WGS84 picodegrees.
    pub centroid: GeoPoint,
    /// Closed exterior footprint polygon in WGS84 picodegrees (`first == last`).
    pub footprint_ring: Vec<GeoPoint>,
}

/// A street/pedestrian graph node in a [`RegionTile`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RegionRoadNode {
    /// Unique node identifier within this region tile.
    pub id: u64,
    /// WGS84 coordinates in picodegrees.
    pub point: GeoPoint,
}

/// A directed/bidirectional street or walkway segment between two [`RegionRoadNode`]s.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RegionRoadEdge {
    /// Source node ID.
    pub from: u64,
    /// Destination node ID.
    pub to: u64,
    /// Segment length in millimetres (> 0).
    pub length_mm: u32,
    /// Number of road lanes (0 for pedestrian paths).
    pub lanes: u8,
    /// True if pedestrian-only walkway.
    pub is_pedestrian: bool,
}

/// A versioned, self-contained global simulation region tile.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegionTile {
    /// Format version; must equal [`REGION_TILE_FORMAT_VERSION`].
    pub format_version: u32,
    /// Tile metadata and bounding box.
    pub metadata: RegionMetadata,
    /// Building footprints in this tile.
    pub buildings: Vec<RegionBuilding>,
    /// Street/pedestrian graph nodes.
    pub road_nodes: Vec<RegionRoadNode>,
    /// Street/pedestrian graph edges.
    pub road_edges: Vec<RegionRoadEdge>,
}

/// A deterministic synthetic resident generated for a [`RegionTile`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RegionResident {
    /// Procedural Tier-1 entity ID.
    pub id: EntityId,
    /// Home building `source_id`.
    pub home_source_id: u64,
    /// Zero-based unit index within the home building.
    pub unit: u32,
    /// Age in whole years.
    pub age: u8,
    /// Age-derived baseline role.
    pub role: Role,
}

/// Exact population conservation and summary metrics for a [`RegionPopulation`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegionAggregates {
    /// Total buildings in the tile.
    pub building_count: usize,
    /// Sum of residential units across all buildings.
    pub residential_units: u32,
    /// Number of occupied households synthesized.
    pub household_count: usize,
    /// Total synthesized residents.
    pub total_residents: usize,
    /// Residents aged 0–4.
    pub preschool: usize,
    /// Residents aged 5–21.
    pub students: usize,
    /// Residents aged 22–64.
    pub employed: usize,
    /// Residents aged 65+.
    pub retired: usize,
    /// Exact per-building resident occupancy map (`sum == total_residents`).
    pub occupancy_by_building: BTreeMap<u64, usize>,
    /// Deterministic 64-bit FNV-1a digest over `(region_id, seed, residents)`.
    pub state_hash: u64,
}

/// Output of [`RegionTile::synthesize_population`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RegionPopulation {
    /// Region identifier from `metadata.id`.
    pub region_id: String,
    /// World seed used for synthesis.
    pub seed: u64,
    /// Synthesized residents in deterministic order.
    pub residents: Vec<RegionResident>,
    /// Exact aggregates and state hash.
    pub aggregates: RegionAggregates,
}

/// Validation or serialization error for a [`RegionTile`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RegionError {
    /// Unsupported `format_version`.
    UnsupportedVersion(u32),
    /// Invalid or missing tile metadata.
    InvalidMetadata(&'static str),
    /// Two buildings share the same `source_id`.
    DuplicateBuildingId(u64),
    /// A building failed geometric or structural validation.
    InvalidBuilding {
        /// Offending building `source_id`.
        source_id: u64,
        /// Human-readable reason.
        reason: &'static str,
    },
    /// Two road nodes share the same `id`.
    DuplicateRoadNode(u64),
    /// A road edge references a missing node or has invalid geometry.
    InvalidRoadEdge {
        /// Edge `from` node ID.
        from: u64,
        /// Edge `to` node ID.
        to: u64,
        /// Human-readable reason.
        reason: &'static str,
    },
    /// JSON parsing or schema error.
    Json(String),
}

impl fmt::Display for RegionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnsupportedVersion(v) => write!(f, "unsupported region tile version {v}"),
            Self::InvalidMetadata(msg) => write!(f, "invalid region metadata: {msg}"),
            Self::DuplicateBuildingId(id) => write!(f, "duplicate building source_id {id}"),
            Self::InvalidBuilding { source_id, reason } => {
                write!(f, "invalid building {source_id}: {reason}")
            }
            Self::DuplicateRoadNode(id) => write!(f, "duplicate road node id {id}"),
            Self::InvalidRoadEdge { from, to, reason } => {
                write!(f, "invalid road edge {from}->{to}: {reason}")
            }
            Self::Json(msg) => write!(f, "region JSON error: {msg}"),
        }
    }
}

impl std::error::Error for RegionError {}

fn valid_point(p: GeoPoint) -> bool {
    (-180 * PDEG..=180 * PDEG).contains(&p.lon_pdeg)
        && (-90 * PDEG..=90 * PDEG).contains(&p.lat_pdeg)
}

fn nonzero_ring_area(ring: &[GeoPoint]) -> bool {
    ring.len() >= 4
        && ring.first() == ring.last()
        && ring.iter().all(|v| valid_point(*v))
        && ring
            .windows(2)
            .map(|w| {
                i128::from(w[0].lon_pdeg) * i128::from(w[1].lat_pdeg)
                    - i128::from(w[1].lon_pdeg) * i128::from(w[0].lat_pdeg)
            })
            .sum::<i128>()
            != 0
}

fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

fn role_for_age(age: u8) -> Role {
    match age {
        0..=4 => Role::Preschool,
        5..=21 => Role::Student,
        22..=64 => Role::Employed,
        _ => Role::Retired,
    }
}

impl RegionTile {
    /// Validates tile version, metadata bounds, building footprints, and road graph integrity.
    ///
    /// # Errors
    /// Returns the first [`RegionError`] encountered.
    pub fn validate(&self) -> Result<(), RegionError> {
        if self.format_version != REGION_TILE_FORMAT_VERSION {
            return Err(RegionError::UnsupportedVersion(self.format_version));
        }
        let m = &self.metadata;
        if m.id.trim().is_empty() || m.name.trim().is_empty() || m.source.trim().is_empty() {
            return Err(RegionError::InvalidMetadata(
                "id, name, and source must be non-empty",
            ));
        }
        if !valid_point(m.origin) {
            return Err(RegionError::InvalidMetadata("origin outside WGS84 bounds"));
        }
        if m.bbox_south_pdeg > m.bbox_north_pdeg || m.bbox_west_pdeg > m.bbox_east_pdeg {
            return Err(RegionError::InvalidMetadata("inverted bounding box"));
        }
        if self.buildings.is_empty() {
            return Err(RegionError::InvalidMetadata(
                "tile must contain at least one building",
            ));
        }

        let mut building_ids = BTreeSet::new();
        for b in &self.buildings {
            if !building_ids.insert(b.source_id) {
                return Err(RegionError::DuplicateBuildingId(b.source_id));
            }
            if b.height_mm == 0 || b.floors == 0 {
                return Err(RegionError::InvalidBuilding {
                    source_id: b.source_id,
                    reason: "height_mm and floors must be positive",
                });
            }
            if !valid_point(b.centroid) {
                return Err(RegionError::InvalidBuilding {
                    source_id: b.source_id,
                    reason: "centroid outside WGS84 bounds",
                });
            }
            if !nonzero_ring_area(&b.footprint_ring) {
                return Err(RegionError::InvalidBuilding {
                    source_id: b.source_id,
                    reason: "footprint_ring must be closed with >= 4 vertices and nonzero area",
                });
            }
        }

        let mut node_ids = BTreeSet::new();
        for n in &self.road_nodes {
            if !node_ids.insert(n.id) {
                return Err(RegionError::DuplicateRoadNode(n.id));
            }
            if !valid_point(n.point) {
                return Err(RegionError::InvalidMetadata(
                    "road node outside WGS84 bounds",
                ));
            }
        }
        for e in &self.road_edges {
            if e.from == e.to || e.length_mm == 0 {
                return Err(RegionError::InvalidRoadEdge {
                    from: e.from,
                    to: e.to,
                    reason: "edge must connect distinct nodes with positive length_mm",
                });
            }
            if !node_ids.contains(&e.from) || !node_ids.contains(&e.to) {
                return Err(RegionError::InvalidRoadEdge {
                    from: e.from,
                    to: e.to,
                    reason: "edge references missing road node",
                });
            }
        }
        Ok(())
    }

    /// Converts the compiled Bay Ridge block 6049 extract into a global [`RegionTile`].
    #[must_use]
    pub fn bay_ridge_block_6049() -> Self {
        let mut south = i64::MAX;
        let mut west = i64::MAX;
        let mut north = i64::MIN;
        let mut east = i64::MIN;
        let mut buildings = Vec::with_capacity(BLOCK_BUILDINGS.len());

        for src in BLOCK_BUILDINGS {
            let ring = src.footprint.polygons[0].rings[0].points.to_vec();
            for p in &ring {
                south = south.min(p.lat_pdeg);
                north = north.max(p.lat_pdeg);
                west = west.min(p.lon_pdeg);
                east = east.max(p.lon_pdeg);
            }
            let floors = ((src.floors_milli + 500) / 1000).clamp(1, u32::from(u16::MAX)) as u16;
            let use_kind = if src.residential_units > 0 && src.building_class.starts_with('S') {
                BuildingUse::MixedUse
            } else if src.residential_units > 0 {
                BuildingUse::Residential
            } else {
                BuildingUse::Commercial
            };
            buildings.push(RegionBuilding {
                source_id: u64::from(src.bin),
                address: src.address.to_owned(),
                use_kind,
                height_mm: src.height_mm,
                floors,
                residential_units: src.residential_units,
                centroid: src.centroid,
                footprint_ring: ring,
            });
        }

        Self {
            format_version: REGION_TILE_FORMAT_VERSION,
            metadata: RegionMetadata {
                id: "us-nyc-bay-ridge".to_owned(),
                name: "Bay Ridge, New York".to_owned(),
                origin: GeoPoint {
                    lon_pdeg: -74_030_160_593_242,
                    lat_pdeg: 40_622_079_256_973,
                },
                bbox_south_pdeg: south,
                bbox_west_pdeg: west,
                bbox_north_pdeg: north,
                bbox_east_pdeg: east,
                source: "nyc-open-data-v1".to_owned(),
                dataset_sha256: EXTRACT_SHA256.to_owned(),
                population_density_per_km2: 14_500,
            },
            buildings,
            road_nodes: Vec::new(),
            road_edges: Vec::new(),
        }
    }

    /// Deterministically synthesizes synthetic households and residents for every residential unit.
    ///
    /// # Errors
    /// Returns [`RegionError`] if the tile fails [`RegionTile::validate`].
    pub fn synthesize_population(&self, seed: u64) -> Result<RegionPopulation, RegionError> {
        self.validate()?;
        let region_hash = fnv1a_64(self.metadata.id.as_bytes());
        let dataset_hash = if self.metadata.dataset_sha256.is_empty() {
            region_hash
        } else {
            fnv1a_64(self.metadata.dataset_sha256.as_bytes())
        };
        let mixed_seed = seed ^ region_hash.rotate_left(17) ^ DATASET_VERSION;

        let mut sorted: Vec<&RegionBuilding> = self.buildings.iter().collect();
        sorted.sort_by_key(|b| b.source_id);

        let mut residents = Vec::new();
        let mut occupancy_by_building = BTreeMap::new();
        let mut total_units: u32 = 0;
        let mut household_count: usize = 0;
        let (mut preschool, mut students, mut employed, mut retired) =
            (0usize, 0usize, 0usize, 0usize);

        for b in sorted {
            total_units = total_units.saturating_add(b.residential_units);
            let mut building_residents = 0usize;
            for unit in 0..b.residential_units {
                household_count += 1;
                let hh_size = 1 + below(
                    derive(
                        mixed_seed,
                        REGION_SIZE,
                        &[dataset_hash, b.source_id, u64::from(unit)],
                    ),
                    NonZeroU64::new(4).unwrap(),
                );
                for member in 0..hh_size {
                    let age_draw = derive(
                        mixed_seed,
                        REGION_AGE,
                        &[dataset_hash, b.source_id, u64::from(unit), member],
                    );
                    let age = if member == 0 {
                        (22 + below(age_draw, NonZeroU64::new(54).unwrap())) as u8
                    } else {
                        below(age_draw, NonZeroU64::new(86).unwrap()) as u8
                    };
                    let role = role_for_age(age);
                    match role {
                        Role::Preschool => preschool += 1,
                        Role::Student => students += 1,
                        Role::Employed => employed += 1,
                        Role::Retired => retired += 1,
                    }
                    let id = EntityId::procedural(derive(
                        mixed_seed,
                        REGION_RESIDENT_ID,
                        &[dataset_hash, b.source_id, u64::from(unit), member],
                    ));
                    residents.push(RegionResident {
                        id,
                        home_source_id: b.source_id,
                        unit,
                        age,
                        role,
                    });
                    building_residents += 1;
                }
            }
            occupancy_by_building.insert(b.source_id, building_residents);
        }

        let mut digest = fnv1a_64(self.metadata.id.as_bytes()) ^ seed;
        for r in &residents {
            for b in r.id.raw().to_le_bytes() {
                digest ^= u64::from(b);
                digest = digest.wrapping_mul(0x100000001b3);
            }
            digest ^= u64::from(r.age);
            digest = digest.wrapping_mul(0x100000001b3);
        }

        Ok(RegionPopulation {
            region_id: self.metadata.id.clone(),
            seed,
            aggregates: RegionAggregates {
                building_count: self.buildings.len(),
                residential_units: total_units,
                household_count,
                total_residents: residents.len(),
                preschool,
                students,
                employed,
                retired,
                occupancy_by_building,
                state_hash: digest,
            },
            residents,
        })
    }

    /// Serializes this [`RegionTile`] to canonical, deterministic JSON.
    #[must_use]
    pub fn to_json(&self) -> String {
        let mut out = String::from("{\n");
        out.push_str(&format!("  \"format_version\": {},\n", self.format_version));
        out.push_str("  \"metadata\": {\n");
        let m = &self.metadata;
        out.push_str(&format!("    \"id\": {},\n", json_str(&m.id)));
        out.push_str(&format!("    \"name\": {},\n", json_str(&m.name)));
        out.push_str(&format!(
            "    \"origin\": [{}, {}],\n",
            m.origin.lon_pdeg, m.origin.lat_pdeg
        ));
        out.push_str(&format!(
            "    \"bbox_pdeg\": [{}, {}, {}, {}],\n",
            m.bbox_south_pdeg, m.bbox_west_pdeg, m.bbox_north_pdeg, m.bbox_east_pdeg
        ));
        out.push_str(&format!("    \"source\": {},\n", json_str(&m.source)));
        out.push_str(&format!(
            "    \"dataset_sha256\": {},\n",
            json_str(&m.dataset_sha256)
        ));
        out.push_str(&format!(
            "    \"population_density_per_km2\": {}\n",
            m.population_density_per_km2
        ));
        out.push_str("  },\n");

        out.push_str("  \"buildings\": [\n");
        for (idx, b) in self.buildings.iter().enumerate() {
            out.push_str("    {\n");
            out.push_str(&format!("      \"source_id\": {},\n", b.source_id));
            out.push_str(&format!("      \"address\": {},\n", json_str(&b.address)));
            out.push_str(&format!(
                "      \"use\": {},\n",
                json_str(b.use_kind.as_str())
            ));
            out.push_str(&format!("      \"height_mm\": {},\n", b.height_mm));
            out.push_str(&format!("      \"floors\": {},\n", b.floors));
            out.push_str(&format!(
                "      \"residential_units\": {},\n",
                b.residential_units
            ));
            out.push_str(&format!(
                "      \"centroid\": [{}, {}],\n",
                b.centroid.lon_pdeg, b.centroid.lat_pdeg
            ));
            out.push_str("      \"footprint_ring\": [");
            for (vi, v) in b.footprint_ring.iter().enumerate() {
                if vi > 0 {
                    out.push_str(", ");
                }
                out.push_str(&format!("[{}, {}]", v.lon_pdeg, v.lat_pdeg));
            }
            out.push_str("]\n    }");
            if idx + 1 < self.buildings.len() {
                out.push(',');
            }
            out.push('\n');
        }
        out.push_str("  ],\n");

        out.push_str("  \"road_nodes\": [");
        for (idx, n) in self.road_nodes.iter().enumerate() {
            if idx > 0 {
                out.push_str(", ");
            }
            out.push_str(&format!(
                "{{\"id\": {}, \"point\": [{}, {}]}}",
                n.id, n.point.lon_pdeg, n.point.lat_pdeg
            ));
        }
        out.push_str("],\n");

        out.push_str("  \"road_edges\": [");
        for (idx, e) in self.road_edges.iter().enumerate() {
            if idx > 0 {
                out.push_str(", ");
            }
            out.push_str(&format!(
                "{{\"from\": {}, \"to\": {}, \"length_mm\": {}, \"lanes\": {}, \"is_pedestrian\": {}}}",
                e.from, e.to, e.length_mm, e.lanes, e.is_pedestrian
            ));
        }
        out.push_str("]\n}\n");
        out
    }

    /// Parses and validates a [`RegionTile`] from JSON text.
    ///
    /// # Errors
    /// Returns [`RegionError`] on malformed JSON or invalid tile structure.
    pub fn from_json(input: &str) -> Result<Self, RegionError> {
        let mut p = JsonParser::new(input);
        let root = p.parse_value()?;
        p.skip_ws();
        if !p.eof() {
            return Err(RegionError::Json(
                "trailing characters after JSON".to_owned(),
            ));
        }
        let obj = root.as_object()?;
        let format_version = obj.req_u32("format_version")?;
        let meta_obj = obj.req("metadata")?.as_object()?;
        let origin_arr = meta_obj.req("origin")?.as_array()?;
        let origin = parse_point(origin_arr)?;
        let bbox_arr = meta_obj.req("bbox_pdeg")?.as_array()?;
        if bbox_arr.len() != 4 {
            return Err(RegionError::Json(
                "bbox_pdeg must have 4 elements".to_owned(),
            ));
        }
        let metadata = RegionMetadata {
            id: meta_obj.req_str("id")?.to_owned(),
            name: meta_obj.req_str("name")?.to_owned(),
            origin,
            bbox_south_pdeg: bbox_arr[0].as_i64()?,
            bbox_west_pdeg: bbox_arr[1].as_i64()?,
            bbox_north_pdeg: bbox_arr[2].as_i64()?,
            bbox_east_pdeg: bbox_arr[3].as_i64()?,
            source: meta_obj.req_str("source")?.to_owned(),
            dataset_sha256: meta_obj.req_str("dataset_sha256")?.to_owned(),
            population_density_per_km2: meta_obj.req_u32("population_density_per_km2")?,
        };

        let mut buildings = Vec::new();
        for item in obj.req("buildings")?.as_array()? {
            let bo = item.as_object()?;
            let mut ring = Vec::new();
            for pt in bo.req("footprint_ring")?.as_array()? {
                ring.push(parse_point(pt.as_array()?)?);
            }
            buildings.push(RegionBuilding {
                source_id: bo.req_u64("source_id")?,
                address: bo.req_str("address")?.to_owned(),
                use_kind: BuildingUse::parse(bo.req_str("use")?)?,
                height_mm: bo.req_u32("height_mm")?,
                floors: u16::try_from(bo.req_u64("floors")?)
                    .map_err(|_| RegionError::Json("floors overflow".to_owned()))?,
                residential_units: bo.req_u32("residential_units")?,
                centroid: parse_point(bo.req("centroid")?.as_array()?)?,
                footprint_ring: ring,
            });
        }

        let mut road_nodes = Vec::new();
        for item in obj.req("road_nodes")?.as_array()? {
            let no = item.as_object()?;
            road_nodes.push(RegionRoadNode {
                id: no.req_u64("id")?,
                point: parse_point(no.req("point")?.as_array()?)?,
            });
        }

        let mut road_edges = Vec::new();
        for item in obj.req("road_edges")?.as_array()? {
            let eo = item.as_object()?;
            road_edges.push(RegionRoadEdge {
                from: eo.req_u64("from")?,
                to: eo.req_u64("to")?,
                length_mm: eo.req_u32("length_mm")?,
                lanes: u8::try_from(eo.req_u64("lanes")?)
                    .map_err(|_| RegionError::Json("lanes overflow".to_owned()))?,
                is_pedestrian: eo.req("is_pedestrian")?.as_bool()?,
            });
        }

        let tile = Self {
            format_version,
            metadata,
            buildings,
            road_nodes,
            road_edges,
        };
        tile.validate()?;
        Ok(tile)
    }
}

fn json_str(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c.is_control() => out.push_str(&format!("\\u{:04x}", u32::from(c))),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn parse_point(arr: &[JsonVal]) -> Result<GeoPoint, RegionError> {
    if arr.len() != 2 {
        return Err(RegionError::Json("point must have 2 elements".to_owned()));
    }
    Ok(GeoPoint {
        lon_pdeg: arr[0].as_i64()?,
        lat_pdeg: arr[1].as_i64()?,
    })
}

enum JsonVal {
    Null,
    Bool(bool),
    Int(i64),
    Str(String),
    Array(Vec<JsonVal>),
    Object(BTreeMap<String, JsonVal>),
}

impl JsonVal {
    fn as_object(&self) -> Result<ObjRef<'_>, RegionError> {
        match self {
            Self::Object(map) => Ok(ObjRef(map)),
            _ => Err(RegionError::Json("expected JSON object".to_owned())),
        }
    }
    fn as_array(&self) -> Result<&[JsonVal], RegionError> {
        match self {
            Self::Array(v) => Ok(v),
            _ => Err(RegionError::Json("expected JSON array".to_owned())),
        }
    }
    fn as_i64(&self) -> Result<i64, RegionError> {
        match self {
            Self::Int(n) => Ok(*n),
            _ => Err(RegionError::Json("expected integer".to_owned())),
        }
    }
    fn as_bool(&self) -> Result<bool, RegionError> {
        match self {
            Self::Bool(b) => Ok(*b),
            _ => Err(RegionError::Json("expected boolean".to_owned())),
        }
    }
    fn as_str(&self) -> Result<&str, RegionError> {
        match self {
            Self::Str(s) => Ok(s),
            _ => Err(RegionError::Json("expected string".to_owned())),
        }
    }
}

struct ObjRef<'a>(&'a BTreeMap<String, JsonVal>);
impl<'a> ObjRef<'a> {
    fn req(&self, key: &str) -> Result<&'a JsonVal, RegionError> {
        self.0
            .get(key)
            .ok_or_else(|| RegionError::Json(format!("missing key {key:?}")))
    }
    fn req_str(&self, key: &str) -> Result<&'a str, RegionError> {
        self.req(key)?.as_str()
    }
    fn req_u64(&self, key: &str) -> Result<u64, RegionError> {
        u64::try_from(self.req(key)?.as_i64()?)
            .map_err(|_| RegionError::Json(format!("key {key:?} must be non-negative")))
    }
    fn req_u32(&self, key: &str) -> Result<u32, RegionError> {
        u32::try_from(self.req(key)?.as_i64()?)
            .map_err(|_| RegionError::Json(format!("key {key:?} out of u32 range")))
    }
}

struct JsonParser<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> JsonParser<'a> {
    fn new(input: &'a str) -> Self {
        Self {
            bytes: input.as_bytes(),
            pos: 0,
        }
    }
    fn eof(&self) -> bool {
        self.pos >= self.bytes.len()
    }
    fn skip_ws(&mut self) {
        while !self.eof() && matches!(self.bytes[self.pos], b' ' | b'\n' | b'\r' | b'\t') {
            self.pos += 1;
        }
    }
    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.pos).copied()
    }
    fn next(&mut self) -> Result<u8, RegionError> {
        let b = self
            .peek()
            .ok_or_else(|| RegionError::Json("unexpected end of JSON".to_owned()))?;
        self.pos += 1;
        Ok(b)
    }
    fn expect(&mut self, expected: u8) -> Result<(), RegionError> {
        let got = self.next()?;
        if got != expected {
            return Err(RegionError::Json(format!(
                "expected '{}', got '{}'",
                char::from(expected),
                char::from(got)
            )));
        }
        Ok(())
    }
    fn parse_value(&mut self) -> Result<JsonVal, RegionError> {
        self.skip_ws();
        match self.peek() {
            Some(b'{') => self.parse_object(),
            Some(b'[') => self.parse_array(),
            Some(b'"') => self.parse_string().map(JsonVal::Str),
            Some(b't') => {
                self.consume_lit(b"true")?;
                Ok(JsonVal::Bool(true))
            }
            Some(b'f') => {
                self.consume_lit(b"false")?;
                Ok(JsonVal::Bool(false))
            }
            Some(b'n') => {
                self.consume_lit(b"null")?;
                Ok(JsonVal::Null)
            }
            Some(b'-' | b'0'..=b'9') => self.parse_int(),
            _ => Err(RegionError::Json("unexpected token".to_owned())),
        }
    }
    fn consume_lit(&mut self, lit: &[u8]) -> Result<(), RegionError> {
        if self.bytes.get(self.pos..self.pos + lit.len()) == Some(lit) {
            self.pos += lit.len();
            Ok(())
        } else {
            Err(RegionError::Json("invalid literal".to_owned()))
        }
    }
    fn parse_int(&mut self) -> Result<JsonVal, RegionError> {
        let start = self.pos;
        if self.peek() == Some(b'-') {
            self.pos += 1;
        }
        while matches!(self.peek(), Some(b'0'..=b'9')) {
            self.pos += 1;
        }
        let s = core::str::from_utf8(&self.bytes[start..self.pos])
            .map_err(|_| RegionError::Json("invalid utf-8 in integer".to_owned()))?;
        let n: i64 = s
            .parse()
            .map_err(|_| RegionError::Json(format!("invalid integer {s:?}")))?;
        Ok(JsonVal::Int(n))
    }
    fn parse_string(&mut self) -> Result<String, RegionError> {
        self.expect(b'"')?;
        let mut out = String::new();
        loop {
            let b = self.next()?;
            match b {
                b'"' => return Ok(out),
                b'\\' => match self.next()? {
                    b'"' => out.push('"'),
                    b'\\' => out.push('\\'),
                    b'/' => out.push('/'),
                    b'n' => out.push('\n'),
                    b'r' => out.push('\r'),
                    b't' => out.push('\t'),
                    b'u' => {
                        let code = self.parse_hex4()?;
                        if (0xD800..=0xDBFF).contains(&code) {
                            if self.next()? != b'\\' || self.next()? != b'u' {
                                return Err(RegionError::Json(
                                    "unpaired high surrogate in \\u escape".to_owned(),
                                ));
                            }
                            let low = self.parse_hex4()?;
                            if !(0xDC00..=0xDFFF).contains(&low) {
                                return Err(RegionError::Json(
                                    "invalid low surrogate in \\u escape".to_owned(),
                                ));
                            }
                            let cp = 0x10000
                                + ((u32::from(code) - 0xD800) << 10)
                                + (u32::from(low) - 0xDC00);
                            let ch = char::from_u32(cp).ok_or_else(|| {
                                RegionError::Json("invalid unicode scalar".to_owned())
                            })?;
                            out.push(ch);
                        } else {
                            let ch = char::from_u32(u32::from(code)).ok_or_else(|| {
                                RegionError::Json("invalid unicode scalar".to_owned())
                            })?;
                            out.push(ch);
                        }
                    }
                    _ => return Err(RegionError::Json("unsupported escape".to_owned())),
                },
                _ => {
                    let start = self.pos - 1;
                    while !self.eof() && !matches!(self.bytes[self.pos], b'"' | b'\\') {
                        self.pos += 1;
                    }
                    let slice = core::str::from_utf8(&self.bytes[start..self.pos])
                        .map_err(|_| RegionError::Json("invalid utf-8 string".to_owned()))?;
                    out.push_str(slice);
                }
            }
        }
    }
    fn parse_hex4(&mut self) -> Result<u16, RegionError> {
        let mut val: u16 = 0;
        for _ in 0..4 {
            let d = match self.next()? {
                b @ b'0'..=b'9' => u16::from(b - b'0'),
                b @ b'a'..=b'f' => u16::from(b - b'a' + 10),
                b @ b'A'..=b'F' => u16::from(b - b'A' + 10),
                _ => {
                    return Err(RegionError::Json(
                        "invalid hex digit in \\u escape".to_owned(),
                    ));
                }
            };
            val = (val << 4) | d;
        }
        Ok(val)
    }
    fn parse_array(&mut self) -> Result<JsonVal, RegionError> {
        self.expect(b'[')?;
        let mut arr = Vec::new();
        self.skip_ws();
        if self.peek() == Some(b']') {
            self.pos += 1;
            return Ok(JsonVal::Array(arr));
        }
        loop {
            arr.push(self.parse_value()?);
            self.skip_ws();
            match self.next()? {
                b',' => continue,
                b']' => return Ok(JsonVal::Array(arr)),
                _ => return Err(RegionError::Json("expected ',' or ']'".to_owned())),
            }
        }
    }
    fn parse_object(&mut self) -> Result<JsonVal, RegionError> {
        self.expect(b'{')?;
        let mut map = BTreeMap::new();
        self.skip_ws();
        if self.peek() == Some(b'}') {
            self.pos += 1;
            return Ok(JsonVal::Object(map));
        }
        loop {
            self.skip_ws();
            let key = self.parse_string()?;
            self.skip_ws();
            self.expect(b':')?;
            let val = self.parse_value()?;
            map.insert(key, val);
            self.skip_ws();
            match self.next()? {
                b',' => continue,
                b'}' => return Ok(JsonVal::Object(map)),
                _ => return Err(RegionError::Json("expected ',' or '}'".to_owned())),
            }
        }
    }
}
