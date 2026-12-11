//! Integration tests for global `RegionTile` v1 validation and population synthesis.

use std::path::PathBuf;
use ws_world::region::{REGION_TILE_FORMAT_VERSION, RegionError, RegionTile};

fn region_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../data/regions")
        .join(name)
}

#[test]
fn bay_ridge_tile_validates_roundtrips_and_synthesizes_deterministically() {
    let tile = RegionTile::bay_ridge_block_6049();
    tile.validate().unwrap();
    let json = tile.to_json();
    let decoded = RegionTile::from_json(&json).unwrap();
    assert_eq!(tile, decoded);

    let pop_a = decoded.synthesize_population(71449).unwrap();
    let pop_b = decoded.synthesize_population(71449).unwrap();
    assert_eq!(pop_a, pop_b);
    assert_ne!(
        pop_a.aggregates.state_hash,
        decoded
            .synthesize_population(71450)
            .unwrap()
            .aggregates
            .state_hash
    );

    let sum: usize = pop_a.aggregates.occupancy_by_building.values().sum();
    assert_eq!(sum, pop_a.aggregates.total_residents);
    assert_eq!(sum, pop_a.residents.len());
    assert!(pop_a.aggregates.total_residents > 150);
}

#[test]
fn all_starter_global_tiles_load_roundtrip_and_conserve_population() {
    for file in [
        "us-nyc-bay-ridge.tile.json",
        "jp-tokyo-shibuya.tile.json",
        "gb-london-soho.tile.json",
    ] {
        let raw = std::fs::read_to_string(region_path(file)).unwrap();
        let tile = RegionTile::from_json(&raw).unwrap();
        assert_eq!(tile.format_version, REGION_TILE_FORMAT_VERSION);
        let roundtrip = RegionTile::from_json(&tile.to_json()).unwrap();
        assert_eq!(tile, roundtrip);

        let pop = tile.synthesize_population(42).unwrap();
        assert_eq!(pop, tile.synthesize_population(42).unwrap());
        let sum: usize = pop.aggregates.occupancy_by_building.values().sum();
        assert_eq!(sum, pop.aggregates.total_residents);
        assert_eq!(
            pop.aggregates.preschool
                + pop.aggregates.students
                + pop.aggregates.employed
                + pop.aggregates.retired,
            pop.aggregates.total_residents
        );
        assert!(pop.aggregates.total_residents >= 200, "{file}");
    }
}

#[test]
fn invalid_tiles_and_json_are_rejected() {
    let mut bad_ver = RegionTile::bay_ridge_block_6049();
    bad_ver.format_version = 99;
    assert!(matches!(
        bad_ver.validate(),
        Err(RegionError::UnsupportedVersion(99))
    ));

    let mut dup_id = RegionTile::bay_ridge_block_6049();
    dup_id.buildings[1].source_id = dup_id.buildings[0].source_id;
    assert!(matches!(
        dup_id.validate(),
        Err(RegionError::DuplicateBuildingId(_))
    ));

    let mut unclosed = RegionTile::bay_ridge_block_6049();
    unclosed.buildings[0].footprint_ring.pop();
    assert!(matches!(
        unclosed.validate(),
        Err(RegionError::InvalidBuilding { .. })
    ));

    assert!(matches!(
        RegionTile::from_json("{bad json"),
        Err(RegionError::Json(_))
    ));
}

#[test]
fn unicode_escapes_and_surrogate_pairs_decode_in_region_json() {
    let base = RegionTile::bay_ridge_block_6049();
    let json = base.to_json().replace(
        "\"Bay Ridge, New York\"",
        "\"\\u6e0b\\u8c37\\u533a \\u00e9 \\ud83c\\uddef\\ud83c\\uddf5\"",
    );
    let parsed = RegionTile::from_json(&json).unwrap();
    assert_eq!(parsed.metadata.name, "渋谷区 é 🇯🇵");
}
