#ifndef WS_FFI_H
#define WS_FFI_H

/* Generated with cbindgen 0.29.2; do not edit by hand. */

#include <stdarg.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

/**
 * Exact native/managed contract version.
 */
#define ABI_VERSION 12

/**
 * Successful operation.
 */
#define OK 0

/**
 * Null pointer, invalid configuration or excessive step request.
 */
#define INVALID_ARGUMENT 1

/**
 * Incompatible ABI or transport version.
 */
#define VERSION_MISMATCH 2

/**
 * Caller must provide the required output capacity.
 */
#define BUFFER_TOO_SMALL 3

/**
 * Malformed or unsupported command batch.
 */
#define INVALID_COMMAND 4

/**
 * Boundary processing or a tick failed; earlier committed work remains applied.
 */
#define STEP_FAILED 5

/**
 * Caught native unwind; handle is poisoned.
 */
#define PANIC 6

/**
 * Only diagnostics and destruction are allowed on this handle.
 */
#define POISONED 7

/**
 * A background save operation is still in progress.
 */
#define SAVE_IN_PROGRESS 8

/**
 * Opaque native handle owning a [`PlanetSimulation`].
 */
typedef struct WsPlanetHandle WsPlanetHandle;

/**
 * Opaque native handle owning a [`RegionSimulation`].
 */
typedef struct WsRegionHandle WsRegionHandle;

/**
 * Opaque serialized real-slice owner.
 */
typedef struct WsSliceHandle WsSliceHandle;

/**
 * Opaque native handle owning a [`SolarSystemSimulation`].
 */
typedef struct WsSolarHandle WsSolarHandle;

/**
 * Real-slice creation,32 bytes aligned8. Population is the pinned synthetic cohort.
 */
typedef struct {
  /**
   * Exact current native ABI12.
   */
  uint32_t abi_version;
  /**
   * Exactly32.
   */
  uint32_t struct_size;
  /**
   * Procedural seed, retaining the existing seed-generated 36–108 residents.
   */
  uint64_t seed;
  /**
   * Configured100-ms-grid SimTime; creation must be in UTC2000–2099.
   */
  int64_t start_us;
  /**
   * Zero.
   */
  uint64_t reserved;
} WsSliceConfig;

/**
 * Fixed-width C status code; numeric values retain their ABI-v1 meanings.
 */
typedef uint32_t WsStatus;

/**
 * One coarse input,64 bytes aligned8; including explicit single-resident god interventions.
 */
typedef struct {
  /**
   * Exact current ABI12.
   */
  uint32_t abi_version;
  /**
   * Exactly64.
   */
  uint32_t struct_size;
  /**
   * 1steps,2scale,3host elapsed microseconds,4camera target/radius,5illness,
   * 6bless,7storm,8gathering (ADR0038),9whisper.
   */
  uint32_t tag;
  /**
   * Zero.
   */
  uint32_t reserved;
  /**
   * Tags1–3: unsigned word0 and remaining words0. Tag4: four finite f64
   * bit patterns (ENU target metres,radius metres), last two words0.
   * Tag5: resident,severity(u32),duration_us. Tag6: resident. Tag7:
   * duration_us. Tag8: building,duration_us. Tag9: resident,positive(0|1).
   * Every unused word is zero.
   */
  uint64_t words[6];
} WsSliceOperation;

/**
 * Coherent environment output, exactly160 bytes aligned to8. Initialize only
 * abi_version/struct_size before the call; all fields are written on success.
 */
typedef struct {
  /**
   * Current ABI (11).
   */
  uint32_t abi_version;
  /**
   * Exactly160.
   */
  uint32_t struct_size;
  /**
   * Committed physical tick; pair with the render snapshot under one gate.
   */
  uint64_t tick;
  /**
   * Committed uniform-SI microseconds from the simulation epoch.
   */
  int64_t sim_time_us;
  /**
   * Canonical state hash; querying never changes it.
   */
  uint64_t state_hash;
  /**
   * Exact UTC astronomical Gregorian year.
   */
  int32_t utc_year;
  /**
   * UTC month.
   */
  uint32_t utc_month;
  /**
   * UTC day.
   */
  uint32_t utc_day;
  /**
   * UTC hour.
   */
  uint32_t utc_hour;
  /**
   * UTC minute.
   */
  uint32_t utc_minute;
  /**
   * UTC second, including60.
   */
  uint32_t utc_second;
  /**
   * UTC microsecond.
   */
  uint32_t utc_microsecond;
  /**
   * New York Gregorian year; zero if unavailable.
   */
  int32_t local_year;
  /**
   * New York month; zero if unavailable.
   */
  uint32_t local_month;
  /**
   * New York day; zero if unavailable.
   */
  uint32_t local_day;
  /**
   * New York hour; zero if unavailable.
   */
  uint32_t local_hour;
  /**
   * New York minute; zero if unavailable.
   */
  uint32_t local_minute;
  /**
   * New York second, preserving60; zero if unavailable.
   */
  uint32_t local_second;
  /**
   * New York microsecond; zero if unavailable.
   */
  uint32_t local_microsecond;
  /**
   * EST−18000/EDT−14400, or zero if unavailable.
   */
  int32_t utc_offset_seconds;
  /**
   * Committed scale0/1/10/100, never pending commands.
   */
  uint32_t scale_tag;
  /**
   * Pinned solar rule version.
   */
  uint32_t solar_version;
  /**
   * Pinned New York rule version.
   */
  uint32_t ny_policy_version;
  /**
   * Bit0=supported local/solar; all other bits zero.
   */
  uint32_t flags;
  /**
   * Embedded UTC leap table version.
   */
  uint32_t leap_table_version;
  /**
   * Registered block dataset providing the solar site.
   */
  uint64_t site_dataset_version;
  /**
   * Toward-sun east in the paired render ENU basis; zero if unavailable.
   */
  double sun_east;
  /**
   * Toward-sun north in the paired render ENU basis; zero if unavailable.
   */
  double sun_north;
  /**
   * Toward-sun up in the paired render ENU basis; zero if unavailable.
   */
  double sun_up;
  /**
   * Geometric azimuth clockwiseNorth at the fixed site; zero if unavailable.
   */
  double azimuth_deg;
  /**
   * Geometric elevation at the fixed site; zero if unavailable.
   */
  double elevation_deg;
} WsCalendarSky;

/**
 * One daily goal row, 16 bytes aligned 4 (ADR 0039 section 5).
 */
typedef struct {
  /**
   * Goal template: 1 gathering, 2 bless distinct, 3 cure, 4 storm; 0 unused.
   */
  uint32_t kind;
  /**
   * Progress needed.
   */
  uint32_t target;
  /**
   * Progress so far today.
   */
  uint32_t progress;
  /**
   * 1 once completed today, else 0.
   */
  uint32_t done;
} WsSliceGoal;

/**
 * One resident's faith row, 16 bytes aligned 8.
 */
typedef struct {
  /**
   * Resident EntityId raw value; 0 for an unused row.
   */
  uint64_t id;
  /**
   * Faith, -100 to 100.
   */
  int32_t faith;
  /**
   * Zero.
   */
  uint32_t reserved;
} WsSliceFaith;

/**
 * Resident faith and the day's goals, 2000 bytes aligned 8 (ADR 0039 section 5).
 */
typedef struct {
  /**
   * Exactly 2000; the caller sets it before the call.
   */
  uint32_t struct_size;
  /**
   * Zero.
   */
  uint32_t reserved;
  /**
   * Day number the goals belong to.
   */
  int64_t day;
  /**
   * Block faith: mean resident faith, truncated toward zero.
   */
  int32_t block_faith;
  /**
   * Goals in use, 0 to 3.
   */
  uint32_t goal_count;
  /**
   * Goal rows; rows beyond `goal_count` are zero.
   */
  WsSliceGoal goals[3];
  /**
   * Faith rows in use, 0 to 120.
   */
  uint32_t resident_count;
  /**
   * Zero.
   */
  uint32_t reserved2;
  /**
   * Faith rows in ascending resident ID; rows beyond `resident_count` are zero.
   */
  WsSliceFaith residents[120];
} WsSliceGod;

/**
 * Validated UTC input label, exactly40 bytes aligned to4.
 */
typedef struct {
  /**
   * Current ABI (11).
   */
  uint32_t abi_version;
  /**
   * Exactly40.
   */
  uint32_t struct_size;
  /**
   * Astronomical Gregorian year; conversion separately checks SimTime range.
   */
  int32_t year;
  /**
   * Month1..=12.
   */
  uint32_t month;
  /**
   * Day of month.
   */
  uint32_t day;
  /**
   * Hour0..=23.
   */
  uint32_t hour;
  /**
   * Minute0..=59.
   */
  uint32_t minute;
  /**
   * Second0..=60,60 only at a tabulated UTC leap second.
   */
  uint32_t second;
  /**
   * Microsecond0..=999999.
   */
  uint32_t microsecond;
  /**
   * Must be zero.
   */
  uint32_t reserved;
} WsUtcLabel;

/**
 * Summary metrics for a [`RegionSimulation`] at the current committed tick.
 */
typedef struct {
  /**
   * Committed 1-minute tick count.
   */
  uint64_t tick;
  /**
   * Current simulation time in microseconds since J2000 epoch.
   */
  int64_t sim_time_us;
  /**
   * Total simulated residents.
   */
  uint32_t total_residents;
  /**
   * Residents currently at L1 active LOD.
   */
  uint32_t l1_count;
  /**
   * Residents currently at L2 aggregate LOD.
   */
  uint32_t l2_count;
  /**
   * Residents currently commuting outside buildings.
   */
  uint32_t in_transit;
  /**
   * Residents currently ill.
   */
  uint32_t sick_count;
  /**
   * Mean societal order/stability score (-100..=100).
   */
  int32_t order_score;
  /**
   * Nonzero when a storm is active.
   */
  uint32_t storm_active;
  /**
   * Deterministic 64-bit FNV-1a state digest.
   */
  uint64_t state_hash;
  /**
   * Region origin latitude in WGS84 degrees.
   */
  double origin_lat_deg;
  /**
   * Region origin longitude in WGS84 degrees.
   */
  double origin_lon_deg;
} WsRegionSummary;

/**
 * One resident record streamed over FFI for rendering.
 */
typedef struct {
  /**
   * Entity raw ID.
   */
  uint64_t id;
  /**
   * Local east position in metres.
   */
  float east_m;
  /**
   * Local north position in metres.
   */
  float north_m;
  /**
   * 0 = L1Active, 1 = L2Aggregate.
   */
  uint32_t lod;
  /**
   * Activity enum index.
   */
  uint32_t activity;
  /**
   * Health 0..=100.
   */
  uint32_t health;
  /**
   * Stability -100..=100.
   */
  int32_t stability;
} WsRegionAgent;

/**
 * BuildingUse enum index, residential units, and occupancy.
 */
typedef struct {
  /**
   * Building `source_id`.
   */
  uint64_t source_id;
  /**
   * Local east centroid in metres.
   */
  float east_m;
  /**
   * Local north centroid in metres.
   */
  float north_m;
  /**
   * Roof height in metres.
   */
  float height_m;
  /**
   * Current resident occupancy.
   */
  uint32_t occupancy;
  /**
   * BuildingUse enum index.
   */
  uint32_t use_kind;
  /**
   * Residential units in building.
   */
  uint32_t residential_units;
} WsRegionBuilding;

/**
 * Aggregated demographic, economic, and goal metrics for a [`RegionSimulation`].
 */
typedef struct {
  /**
   * Total households in the region.
   */
  uint32_t household_count;
  /**
   * Total employed residents.
   */
  uint32_t employed_count;
  /**
   * Total student residents.
   */
  uint32_t student_count;
  /**
   * Total retired or preschool residents.
   */
  uint32_t retired_or_home_count;
  /**
   * Median household savings in cents.
   */
  int64_t median_savings_cents;
  /**
   * Households with high stress or negative savings.
   */
  uint32_t distressed_households;
  /**
   * Active building power outages.
   */
  uint32_t active_outages;
  /**
   * Number of completed societal goals.
   */
  uint32_t goals_completed;
  /**
   * Total tracked societal goals.
   */
  uint32_t goals_total;
  /**
   * Total causal events recorded so far.
   */
  uint64_t event_count;
} WsRegionSocietyStats;

/**
 * One societal order/disorder goal streamed over FFI.
 */
typedef struct {
  /**
   * Stable 1-based goal ID.
   */
  uint32_t id;
  /**
   * Goal kind (`1=ReachOrder`, `2=TriggerDisorder`, `3=ContainOutbreak`, `4=WeatherTheStorm`).
   */
  uint32_t kind;
  /**
   * Polarity (`1`=Order, `-1`=Disorder, `0`=Resilience).
   */
  int32_t polarity;
  /**
   * Nonzero when completed.
   */
  uint32_t completed;
  /**
   * Current progress value.
   */
  int32_t progress;
  /**
   * Target value.
   */
  int32_t target;
  /**
   * UTF-8 zero-padded goal title.
   */
  uint8_t title[48];
  /**
   * UTF-8 zero-padded goal description.
   */
  uint8_t description[80];
} WsRegionGoal;

/**
 * One causal history event streamed over FFI.
 */
typedef struct {
  /**
   * Monotonic 1-based sequence number.
   */
  uint64_t seq;
  /**
   * Simulation tick when recorded.
   */
  uint64_t tick;
  /**
   * Subject building or resident raw ID.
   */
  uint64_t subject;
  /**
   * Root intervention sequence number (`0` if root event).
   */
  uint64_t cause_seq;
  /**
   * UTF-8 zero-padded event category label.
   */
  uint8_t kind[32];
  /**
   * UTF-8 zero-padded factual detail.
   */
  uint8_t detail[96];
} WsRegionEvent;

/**
 * Summary metrics for a [`PlanetSimulation`].
 */
typedef struct {
  /**
   * Elapsed days since start.
   */
  uint64_t day;
  /**
   * Current simulation time in microseconds since J2000 epoch.
   */
  int64_t sim_time_us;
  /**
   * Total conserved global population.
   */
  uint64_t total_population;
  /**
   * Population-weighted global order score (`-100..=100`).
   */
  int32_t global_order;
  /**
   * Population-weighted GDP per capita in USD.
   */
  uint32_t global_gdp_per_capita;
  /**
   * Global temperature anomaly in millidegrees C.
   */
  int32_t temp_anomaly_mdeg_c;
  /**
   * Active city pandemics.
   */
  uint32_t active_pandemics;
  /**
   * Total modeled cities.
   */
  uint32_t city_count;
  /**
   * Total corridors.
   */
  uint32_t corridor_count;
  /**
   * Completed planetary goals.
   */
  uint32_t goals_completed;
  /**
   * Total planetary goals.
   */
  uint32_t goals_total;
  /**
   * Total causal events recorded.
   */
  uint64_t event_count;
  /**
   * Deterministic 64-bit FNV-1a state digest.
   */
  uint64_t state_hash;
} WsPlanetSummary;

/**
 * One planetary city record streamed over FFI.
 */
typedef struct {
  /**
   * 1-based city ID.
   */
  uint32_t id;
  /**
   * Macro climate zone index.
   */
  uint32_t climate;
  /**
   * WGS84 latitude in degrees.
   */
  double lat_deg;
  /**
   * WGS84 longitude in degrees.
   */
  double lon_deg;
  /**
   * Simulated urban population.
   */
  uint64_t population;
  /**
   * Nominal GDP per capita in USD.
   */
  uint32_t gdp_per_capita_usd;
  /**
   * Societal order score (`-100..=100`).
   */
  int32_t order_score;
  /**
   * Climate stress (`0..=100`).
   */
  uint32_t climate_stress;
  /**
   * Nonzero when pandemic is active in this city.
   */
  uint32_t pandemic_active;
  /**
   * Nonzero if a playable L0–L3 region tile is bundled.
   */
  uint32_t playable_tile;
  /**
   * UTF-8 zero-padded region ID.
   */
  uint8_t region_id[32];
  /**
   * UTF-8 zero-padded city name.
   */
  uint8_t name[32];
} WsPlanetCity;

/**
 * One planetary causal event record streamed over FFI.
 */
typedef struct {
  /**
   * Monotonic 1-based sequence number.
   */
  uint64_t seq;
  /**
   * Simulation day when recorded.
   */
  uint64_t day;
  /**
   * Subject city or goal ID.
   */
  uint64_t subject;
  /**
   * Root intervention sequence number (`0` if root event).
   */
  uint64_t cause_seq;
  /**
   * UTF-8 zero-padded event category label.
   */
  uint8_t kind[32];
  /**
   * UTF-8 zero-padded factual detail.
   */
  uint8_t detail[96];
} WsPlanetEvent;

/**
 * World-status meter and outbreak totals for a [`PlanetSimulation`] (additive, ABI unchanged).
 */
typedef struct {
  /**
   * People infected right now across all cities.
   */
  uint64_t total_infected;
  /**
   * People lost so far to outbreaks and disasters.
   */
  uint64_t total_dead;
  /**
   * Living population plus the dead (constant for a run).
   */
  uint64_t starting_population;
  /**
   * `0` Stable, `1` Alert, `2` Crisis, `3` Collapse (latched).
   */
  uint32_t world_status;
  /**
   * Cities with an unfolding disaster.
   */
  uint32_t active_disasters;
} WsPlanetStatus;

/**
 * One city's outbreak and disaster state, parallel to [`ws_planet_fill_cities`] order.
 */
typedef struct {
  /**
   * 1-based city ID.
   */
  uint32_t id;
  /**
   * Disaster kind `1..=4` while one is unfolding, else `0`.
   */
  uint32_t disaster_kind;
  /**
   * People infected in this city.
   */
  uint64_t infected;
  /**
   * People this city has lost.
   */
  uint64_t dead;
  /**
   * Remaining disaster aftermath days.
   */
  uint32_t disaster_days;
  /**
   * Remaining immunity days after an outbreak.
   */
  uint32_t immune_days;
} WsPlanetOutbreak;

/**
 * One trade corridor, the road an outbreak or a refugee column travels.
 */
typedef struct {
  /**
   * First city ID.
   */
  uint32_t from_city;
  /**
   * Second city ID.
   */
  uint32_t to_city;
  /**
   * Great-circle distance in km.
   */
  uint32_t distance_km;
  /**
   * Relative daily trade volume index.
   */
  uint32_t trade_index;
} WsPlanetCorridor;

/**
 * Summary metrics for a [`SolarSystemSimulation`].
 */
typedef struct {
  /**
   * Elapsed days since epoch.
   */
  uint64_t day;
  /**
   * Current simulation time in microseconds since J2000 epoch.
   */
  int64_t sim_time_us;
  /**
   * Number of celestial bodies (`10`).
   */
  uint32_t body_count;
  /**
   * Irradiance multiplier in ppm.
   */
  int32_t irradiance_ppm;
  /**
   * Induced Earth temperature delta in millidegrees C.
   */
  int32_t earth_temp_delta_mdeg_c;
  /**
   * Induced Earth societal order delta.
   */
  int32_t earth_order_delta;
  /**
   * Solar flux at 1 AU in W/m^2.
   */
  double solar_flux_wm2;
  /**
   * Nonzero while a geomagnetic storm is active.
   */
  uint32_t geomagnetic_storm_active;
  /**
   * Nonzero while an orbital threat alert is active.
   */
  uint32_t threat_alert_active;
  /**
   * Total causal events recorded.
   */
  uint64_t event_count;
  /**
   * Deterministic 64-bit FNV-1a state digest.
   */
  uint64_t state_hash;
} WsSolarSummary;

/**
 * One celestial body record streamed over FFI.
 */
typedef struct {
  /**
   * Body index (`0..=9`).
   */
  uint32_t id;
  /**
   * Semi-major axis in AU.
   */
  double semi_major_au;
  /**
   * Heliocentric ecliptic X in AU.
   */
  double x_au;
  /**
   * Heliocentric ecliptic Y in AU.
   */
  double y_au;
  /**
   * Heliocentric ecliptic Z in AU.
   */
  double z_au;
  /**
   * Distance from Sun in AU.
   */
  double distance_sun_au;
  /**
   * Mean volumetric radius in km.
   */
  double radius_km;
  /**
   * Mean orbital speed in km/s.
   */
  double orbital_speed_kms;
  /**
   * UTF-8 zero-padded body name.
   */
  uint8_t name[32];
} WsCelestialBody;

/**
 * One celestial causal event record streamed over FFI.
 */
typedef struct {
  /**
   * Monotonic 1-based sequence number.
   */
  uint64_t seq;
  /**
   * Simulation day when recorded.
   */
  uint64_t day;
  /**
   * Subject body ID.
   */
  uint64_t subject;
  /**
   * Root intervention sequence number (`0` if root event).
   */
  uint64_t cause_seq;
  /**
   * UTF-8 zero-padded event category label.
   */
  uint8_t kind[32];
  /**
   * UTF-8 zero-padded factual detail.
   */
  uint8_t detail[96];
} WsSolarEvent;

/**
 * Returns ABI version without creating a world.
 */
uint32_t ws_abi_version(void);

/**
 * Creates an explicit real slice, null on validation/construction failure or panic.
 * Creation uses the stored calendar-aligned Monday epoch; no wall clock is read.
 * # Safety
 * Non-null config points to one readable aligned initialized WsSliceConfig.
 */
WsSliceHandle *ws_slice_create(const WsSliceConfig *config);

/**
 * Destroys exactly one live slice handle; null is a no-op.
 * # Safety
 * Non-null handle is live, exclusively owned and not destroyed before.
 */
void ws_slice_destroy(WsSliceHandle *handle);

/**
 * Validates then applies one coarse operation. Failure preserves the core's
 * committed prefix and recorded stop; query the snapshot for that boundary.
 * Wire validation failure performs no domain operation. No pointers are retained.
 * # Safety
 * Handle is live/exclusive; input points to one readable aligned initialized operation.
 */
WsStatus ws_slice_apply(WsSliceHandle *handle, const WsSliceOperation *input);

/**
 * Copies the once-built static geometry. Short capacity reports required bytes
 * without touching data; other failures leave both output arguments unchanged.
 * # Safety
 * Handle is live/exclusive; non-null buffer is writable for capacity bytes;
 * written is aligned writable usize storage, disjoint from buffer/handle.
 */
WsStatus ws_slice_fill_geometry(WsSliceHandle *handle,
                                uint8_t *buffer,
                                size_t capacity,
                                size_t *written);

/**
 * Copies one pure complete committed resident/count snapshot. All serialization
 * finishes in bounded scratch storage before any caller data is written.
 * # Safety
 * Same live/exclusive/disjoint buffer contract as ws_slice_fill_geometry.
 */
WsStatus ws_slice_fill_snapshot(WsSliceHandle *handle,
                                uint8_t *buffer,
                                size_t capacity,
                                size_t *written);

/**
 * Pure160-byte slice sky query in the same fixed geometry basis. Caller initializes
 * only ABI/size; no output bytes change on validation error, poison or panic.
 * # Safety
 * Handle is live/exclusive; output is aligned writable160-byte storage disjoint
 * from the handle. Serialize across dynamic fill and this query before pairing.
 */
WsStatus ws_slice_get_calendar_sky(WsSliceHandle *handle, WsCalendarSky *output);

/**
 * Saves the real slice synchronously to a format-6 save file.
 * # Safety
 * Non-null handle is live/exclusive. Non-null path is null-terminated UTF-8.
 */
WsStatus ws_slice_save(WsSliceHandle *handle, const char *path_utf8);

/**
 * Spawns a background thread saving the real slice to a format-6 save file.
 * # Safety
 * Non-null handle is live/exclusive. Non-null path is null-terminated UTF-8.
 */
WsStatus ws_slice_save_background(WsSliceHandle *handle, const char *path_utf8);

/**
 * Queries the status of the current or most recent save operation.
 * Returns OK (0) if idle/completed, SAVE_IN_PROGRESS (8) if running,
 * or an error status on failure.
 * # Safety
 * Non-null handle is live/exclusive.
 */
WsStatus ws_slice_save_status(WsSliceHandle *handle);

/**
 * Loads a real slice from a format-6 save file; older formats are refused
 * (ADR 0040). Returns null on failure.
 * # Safety
 * Non-null path is null-terminated UTF-8.
 */
WsSliceHandle *ws_slice_load(const char *path_utf8);

/**
 * Pure read of the root EventId of the most recently accepted intervention
 * (operation tags5–8), or0 when none has been accepted. Read from the derived
 * consequence index (rebuilt from history on load), so a rejected operation
 * leaves it unchanged and it survives save/load.
 * Never steps, flushes or publishes; root is written only on success.
 * # Safety
 * Handle is live/exclusive; root is aligned writable u64 storage disjoint from the handle.
 */
WsStatus ws_slice_last_root(WsSliceHandle *handle, uint64_t *root);

/**
 * Pure read of resident faith, block faith and the day's goals (ADR 0039).
 * Never steps, flushes or publishes. The whole struct is written only on
 * success, with unused rows and reserved fields zero.
 * # Safety
 * Handle is live/exclusive; output is aligned writable 2000-byte storage
 * disjoint from the handle, with `struct_size` set to 2000.
 */
WsStatus ws_slice_god(WsSliceHandle *handle, WsSliceGod *output);

/**
 * Copies the bounded diagnostic, including on a poisoned handle. Null reads TLS.
 * # Safety
 * Non-null handle is live/exclusive; positive capacity requires a writable buffer.
 */
size_t ws_slice_last_error(WsSliceHandle *handle, char *buffer, size_t capacity);

/**
 * One pure bounded entity inspection, schema3. Short output reports its exact
 * required length; other failures zero written and leave data untouched.
 * # Safety
 * Handle is live/exclusive; buffer is writable for capacity bytes; written is
 * aligned writable usize storage. All outputs are disjoint from each other,
 * the handle and input. No pointer is retained.
 */
WsStatus ws_slice_inspect(WsSliceHandle *handle,
                          uint64_t entity_id,
                          uint8_t *buffer,
                          size_t capacity,
                          size_t *written);

/**
 * Pure bounded real-slice produced consequences with explicit causal confidence.
 * # Safety
 * Live exclusive handle; buffer and aligned written storage writable/disjoint.
 */
WsStatus ws_slice_consequences(WsSliceHandle *handle,
                               uint64_t root,
                               uint8_t *buffer,
                               size_t capacity,
                               size_t *written);

/**
 * Pure UTC configuration conversion; no world, clock read or grid rounding.
 * Only success writes output. World creation separately enforces100-ms grid.
 * Errors and caught unwinds use thread-local diagnostics; no handle is poisoned.
 * # Safety
 * Non-null input points to one initialized aligned40-byte label; non-null
 * output points to writable aligned i64 storage, disjoint from input.
 */
WsStatus ws_utc_to_sim(const WsUtcLabel *input, int64_t *out_time);

/**
 * Creates a new [`WsRegionHandle`] from UTF-8 `RegionTile` v1 JSON bytes.
 *
 * # Safety
 * `json_ptr` must point to `json_len` valid UTF-8 bytes and `out_handle` must be writable.
 */
WsStatus ws_region_create(const uint8_t *json_ptr,
                          size_t json_len,
                          uint64_t seed,
                          int64_t start_time_us,
                          WsRegionHandle **out_handle);

/**
 * Destroys a [`WsRegionHandle`] created by [`ws_region_create`].
 *
 * # Safety
 * `handle` must be null or a live pointer returned by [`ws_region_create`].
 */
void ws_region_destroy(WsRegionHandle *handle);

/**
 * Advances the region simulation by `ticks` 1-minute steps.
 */
WsStatus ws_region_step(WsRegionHandle *handle, uint32_t ticks);

/**
 * Updates the camera interest region in local ENU metres.
 */
WsStatus ws_region_set_camera(WsRegionHandle *handle,
                              double east_m,
                              double north_m,
                              double l1_radius_m);

/**
 * Applies a grounded intervention (`kind`: 1=Storm, 2=Outbreak, 3=DeliverAid, 4=PowerOutage, 5=Calm, 6=Disrupt).
 *
 * # Safety
 * `out_root_seq` may be null or writable.
 */
WsStatus ws_region_apply(WsRegionHandle *handle,
                         uint32_t kind,
                         uint64_t target_building,
                         uint32_t duration_ticks,
                         uint64_t *out_root_seq);

/**
 * Writes the current [`WsRegionSummary`].
 *
 * # Safety
 * `out_summary` must be non-null and writable.
 */
WsStatus ws_region_summary(WsRegionHandle *handle, WsRegionSummary *out_summary);

/**
 * Copies up to `capacity` resident records into `out_agents`.
 *
 * # Safety
 * `out_agents` must point to `capacity` writable [`WsRegionAgent`] slots, and `out_written` must be writable.
 */
WsStatus ws_region_fill_agents(WsRegionHandle *handle,
                               WsRegionAgent *out_agents,
                               uint32_t capacity,
                               uint32_t *out_written);

/**
 * Copies up to `capacity` building records into `out_buildings`.
 *
 * # Safety
 * `out_buildings` must point to `capacity` writable [`WsRegionBuilding`] slots, and `out_written` must be writable.
 */
WsStatus ws_region_fill_buildings(WsRegionHandle *handle,
                                  WsRegionBuilding *out_buildings,
                                  uint32_t capacity,
                                  uint32_t *out_written);

/**
 * Writes the current [`WsRegionSocietyStats`].
 *
 * # Safety
 * `out_stats` must be non-null and writable.
 */
WsStatus ws_region_society_stats(WsRegionHandle *handle, WsRegionSocietyStats *out_stats);

/**
 * Copies up to `capacity` societal goals into `out_goals`.
 *
 * # Safety
 * `out_goals` must point to `capacity` writable [`WsRegionGoal`] slots, and `out_written` must be writable.
 */
WsStatus ws_region_fill_goals(WsRegionHandle *handle,
                              WsRegionGoal *out_goals,
                              uint32_t capacity,
                              uint32_t *out_written);

/**
 * Copies up to `capacity` causal events into `out_events` in chronological order.
 * When `since_seq == 0`, returns up to the latest `capacity` events; otherwise returns events with `seq > since_seq`.
 *
 * # Safety
 * `out_events` must point to `capacity` writable [`WsRegionEvent`] slots, and `out_written` must be writable.
 */
WsStatus ws_region_fill_events(WsRegionHandle *handle,
                               uint64_t since_seq,
                               WsRegionEvent *out_events,
                               uint32_t capacity,
                               uint32_t *out_written);

/**
 * Creates a new [`WsPlanetHandle`].
 *
 * # Safety
 * `out_handle` must be non-null and writable.
 */
WsStatus ws_planet_create(uint64_t seed, int64_t start_time_us, WsPlanetHandle **out_handle);

/**
 * Destroys a [`WsPlanetHandle`] created by [`ws_planet_create`].
 *
 * # Safety
 * `handle` must be null or a live pointer returned by [`ws_planet_create`].
 */
void ws_planet_destroy(WsPlanetHandle *handle);

/**
 * Advances the planetary simulation by `days` days (capped at 3650 days per call).
 */
WsStatus ws_planet_step_days(WsPlanetHandle *handle, uint32_t days);

/**
 * Applies a planetary intervention (`kind`: 1=Heatwave, 2=Pandemic, 3=GlobalAid, 4=EconomicShock, 5=ClimateAccord, 6=Disaster with `param` 0=auto, 1=Earthquake, 2=Hurricane, 3=Wildfire, 4=Flood).
 *
 * # Safety
 * `out_root_seq` may be null or writable.
 */
WsStatus ws_planet_apply(WsPlanetHandle *handle,
                         uint32_t kind,
                         uint32_t target_city,
                         int32_t param,
                         uint64_t *out_root_seq);

/**
 * Writes the current [`WsPlanetSummary`].
 *
 * # Safety
 * `out_summary` must be non-null and writable.
 */
WsStatus ws_planet_summary(WsPlanetHandle *handle, WsPlanetSummary *out_summary);

/**
 * Copies up to `capacity` city records into `out_cities`.
 *
 * # Safety
 * `out_cities` must point to `capacity` writable [`WsPlanetCity`] slots, and `out_written` must be writable.
 */
WsStatus ws_planet_fill_cities(WsPlanetHandle *handle,
                               WsPlanetCity *out_cities,
                               uint32_t capacity,
                               uint32_t *out_written);

/**
 * Copies up to `capacity` causal planetary events into `out_events` in chronological order.
 *
 * # Safety
 * `out_events` must point to `capacity` writable [`WsPlanetEvent`] slots, and `out_written` must be writable.
 */
WsStatus ws_planet_fill_events(WsPlanetHandle *handle,
                               uint64_t since_seq,
                               WsPlanetEvent *out_events,
                               uint32_t capacity,
                               uint32_t *out_written);

/**
 * Writes the current [`WsPlanetStatus`].
 *
 * # Safety
 * `out_status` must be non-null and writable.
 */
WsStatus ws_planet_status(WsPlanetHandle *handle, WsPlanetStatus *out_status);

/**
 * Copies up to `capacity` per-city outbreak records into `out`.
 *
 * # Safety
 * `out` must point to `capacity` writable [`WsPlanetOutbreak`] slots, and `out_written` must be writable.
 */
WsStatus ws_planet_fill_outbreak(WsPlanetHandle *handle,
                                 WsPlanetOutbreak *out,
                                 uint32_t capacity,
                                 uint32_t *out_written);

/**
 * Copies up to `capacity` corridors into `out`.
 *
 * # Safety
 * `out` must point to `capacity` writable [`WsPlanetCorridor`] slots, and `out_written` must be writable.
 */
WsStatus ws_planet_fill_corridors(WsPlanetHandle *handle,
                                  WsPlanetCorridor *out,
                                  uint32_t capacity,
                                  uint32_t *out_written);

/**
 * Creates a new [`WsSolarHandle`].
 *
 * # Safety
 * `out_handle` must be non-null and writable.
 */
WsStatus ws_solar_create(uint64_t seed, int64_t start_time_us, WsSolarHandle **out_handle);

/**
 * Destroys a [`WsSolarHandle`] created by [`ws_solar_create`].
 *
 * # Safety
 * `handle` must be null or a live pointer returned by [`ws_solar_create`].
 */
void ws_solar_destroy(WsSolarHandle *handle);

/**
 * Advances the Solar System simulation by `days` Earth days (capped at 36500 days per call).
 */
WsStatus ws_solar_step_days(WsSolarHandle *handle, uint32_t days);

/**
 * Applies a celestial intervention (`kind`: 1=SolarFlare, 2=AsteroidFlyby, 3=SolarDimming, 4=DeflectThreat).
 *
 * # Safety
 * `out_root_seq` may be null or writable.
 */
WsStatus ws_solar_apply(WsSolarHandle *handle,
                        uint32_t kind,
                        uint32_t target_body,
                        int32_t param,
                        uint64_t *out_root_seq);

/**
 * Writes the current [`WsSolarSummary`].
 *
 * # Safety
 * `out_summary` must be non-null and writable.
 */
WsStatus ws_solar_summary(WsSolarHandle *handle, WsSolarSummary *out_summary);

/**
 * Copies up to `capacity` celestial bodies into `out_bodies`.
 *
 * # Safety
 * `out_bodies` must point to `capacity` writable [`WsCelestialBody`] slots, and `out_written` must be writable.
 */
WsStatus ws_solar_fill_bodies(WsSolarHandle *handle,
                              WsCelestialBody *out_bodies,
                              uint32_t capacity,
                              uint32_t *out_written);

/**
 * Copies up to `capacity` causal solar events into `out_events` in chronological order.
 *
 * # Safety
 * `out_events` must point to `capacity` writable [`WsSolarEvent`] slots, and `out_written` must be writable.
 */
WsStatus ws_solar_fill_events(WsSolarHandle *handle,
                              uint64_t since_seq,
                              WsSolarEvent *out_events,
                              uint32_t capacity,
                              uint32_t *out_written);

#endif  /* WS_FFI_H */
