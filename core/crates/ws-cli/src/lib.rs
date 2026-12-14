//! Standard-library-only headless runner for the Vertical Slice (ADR 0040).
use ws_sim::{
    EntityId, SimTime,
    slice::{CameraInterest, Operation, Point, SliceConfig, SliceSimulation},
};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
fn require(ok: bool, message: &str) -> Result<()> {
    if ok { Ok(()) } else { Err(message.into()) }
}
/// Runs the command-line entry point; argument errors never silently choose defaults.
pub fn main_entry(args: Vec<String>) -> Result<()> {
    if args.is_empty() || args[0] == "--help" {
        println!(
            "ws-cli run --seed S --ticks N [--hash-every K] [--script FILE]\nws-cli save --seed S --ticks N --out FILE [run options]\nws-cli load --file FILE [--ticks N] [--hash-every K]\nws-cli region-info --file FILE [--seed S]\nws-cli region-run --file FILE --seed S --ticks N [--hash-every K]\nws-cli planet-run [--days N] [--seed S]\nws-cli solar-run [--days N] [--seed S]"
        );
        return Ok(());
    }
    let mode = &args[0];
    require(
        [
            "run",
            "save",
            "load",
            "region-info",
            "region-run",
            "planet-run",
            "solar-run",
        ]
        .contains(&mode.as_str()),
        "unknown mode",
    )?;
    let mut opts = std::collections::BTreeMap::new();
    let mut i = 1;
    while i < args.len() {
        require(i + 1 < args.len(), "option needs a value")?;
        require(
            opts.insert(args[i].as_str(), args[i + 1].as_str())
                .is_none(),
            "duplicate option",
        )?;
        i += 2;
    }
    require(
        opts.keys().all(|k| match mode.as_str() {
            "run" | "save" => {
                ["--seed", "--ticks", "--hash-every", "--script"].contains(k)
                    || (mode == "save" && *k == "--out")
            }
            "load" => ["--file", "--ticks", "--hash-every"].contains(k),
            "region-info" => ["--file", "--seed"].contains(k),
            "region-run" => ["--file", "--seed", "--ticks", "--hash-every"].contains(k),
            "planet-run" | "solar-run" => ["--days", "--seed"].contains(k),
            _ => false,
        }),
        "unknown option/mode",
    )?;
    if mode == "load" {
        return load_and_continue(&opts);
    }
    if mode == "region-info" {
        return region_info(&opts);
    }
    if mode == "region-run" {
        return region_run(&opts);
    }
    if mode == "planet-run" {
        return planet_run(&opts);
    }
    if mode == "solar-run" {
        return solar_run(&opts);
    }
    let out = opts.get("--out").copied();
    require(
        (mode == "save") == out.is_some(),
        "save requires --out, and only save accepts it",
    )?;
    if let Some(out) = out {
        require(
            !std::path::Path::new(out).exists(),
            "the --out file already exists; a save is never silently overwritten",
        )?;
    }
    let seed = opts.get("--seed").ok_or("run requires --seed")?.parse()?;
    let ticks: u64 = opts.get("--ticks").ok_or("run requires --ticks")?.parse()?;
    let every: u64 = opts.get("--hash-every").unwrap_or(&"1").parse()?;
    require(every > 0, "hash interval must be positive")?;
    run_slice(seed, ticks, every, opts.get("--script").copied(), out)
}
fn run_slice(
    seed: u64,
    ticks: u64,
    every: u64,
    script_path: Option<&str>,
    out: Option<&str>,
) -> Result<()> {
    let config = SliceConfig::calendar_aligned_v1(seed, SimTime::EPOCH).or_else(|_| {
        SliceConfig::calendar_aligned_v1(seed, SimTime::from_micros_since_epoch(1_000_000_000))
    })?;
    let mut sim = SliceSimulation::new(config)?;

    if let Some(path) = script_path {
        let text = std::fs::read_to_string(path)?;
        for line in text.lines() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let parts: Vec<&str> = line.split_whitespace().collect();
            match parts.as_slice() {
                ["step", n] => {
                    let count: u64 = n.parse()?;
                    sim.apply(Operation::Steps(count))?;
                }
                ["afflict", who, severity, rest @ ..] => {
                    let resident = if *who == "first" {
                        sim.population().residents().ids()[0]
                    } else {
                        EntityId::from_raw(who.parse()?)?
                    };
                    let sev: u32 = severity.parse()?;
                    let duration_us = if rest.is_empty() {
                        10_000_000
                    } else {
                        rest[0].parse()?
                    };
                    sim.apply(Operation::Afflict {
                        resident,
                        severity: sev,
                        duration_us,
                    })?;
                }
                ["camera", east, north, radius] => {
                    sim.apply(Operation::CameraInterest(CameraInterest {
                        center: Point {
                            east: east.parse()?,
                            north: north.parse()?,
                        },
                        radius_mm: radius.parse()?,
                    }))?;
                }
                _ => return Err(format!("invalid script line: {line}").into()),
            }
        }
    }

    while sim.clock().steps() < ticks {
        sim.step()?;
        if sim.clock().steps().is_multiple_of(every) {
            println!(
                "tick={} state={:016x}",
                sim.clock().steps(),
                sim.state_hash()
            );
        }
    }

    println!(
        "complete tick={} state={:016x} journal={} events={}",
        sim.clock().steps(),
        sim.state_hash(),
        sim.operation_digest(),
        sim.events().records().len()
    );

    if let Some(out) = out {
        ws_persist::save_slice(&sim, std::path::Path::new(out))?;
        println!(
            "saved {out} tick={} state={:016x}",
            sim.clock().steps(),
            sim.state_hash()
        );
    }
    Ok(())
}

/// `load`: restores a current-format slice save, then optionally continues it
/// for `--ticks` more. Older formats are refused by `ws-persist` (ADR 0040).
fn load_and_continue(opts: &std::collections::BTreeMap<&str, &str>) -> Result<()> {
    let path = std::path::Path::new(opts.get("--file").ok_or("load requires --file")?);
    let more: u64 = opts.get("--ticks").unwrap_or(&"0").parse()?;
    let every: u64 = opts.get("--hash-every").unwrap_or(&"1").parse()?;
    require(every > 0, "hash interval must be positive")?;

    let mut sim = ws_persist::load_slice(path)?;
    println!(
        "loaded tick={} state={:016x} journal={} events={}",
        sim.clock().steps(),
        sim.state_hash(),
        sim.operation_digest(),
        sim.events().records().len()
    );
    let end = sim
        .clock()
        .steps()
        .checked_add(more)
        .ok_or("tick budget overflows")?;
    while sim.clock().steps() < end {
        sim.step()?;
        if sim.clock().steps().is_multiple_of(every) {
            println!(
                "tick={} state={:016x}",
                sim.clock().steps(),
                sim.state_hash()
            );
        }
    }
    Ok(())
}

/// `region-info`: loads a global `RegionTile` JSON file and prints deterministic population summary.
fn region_info(opts: &std::collections::BTreeMap<&str, &str>) -> Result<()> {
    let path = std::path::Path::new(opts.get("--file").ok_or("region-info requires --file")?);
    let seed: u64 = opts.get("--seed").unwrap_or(&"71449").parse()?;
    let raw = std::fs::read_to_string(path)?;
    let tile = ws_world::region::RegionTile::from_json(&raw)?;
    let pop = tile.synthesize_population(seed)?;
    let a = &pop.aggregates;
    println!(
        "region={} name=\"{}\" buildings={} units={} households={} residents={} hash=0x{:016x}",
        tile.metadata.id,
        tile.metadata.name,
        a.building_count,
        a.residential_units,
        a.household_count,
        a.total_residents,
        a.state_hash
    );
    Ok(())
}

/// `region-run`: runs a headless multi-block `RegionSimulation` and prints deterministic snapshots.
fn region_run(opts: &std::collections::BTreeMap<&str, &str>) -> Result<()> {
    let path = std::path::Path::new(opts.get("--file").ok_or("region-run requires --file")?);
    let seed: u64 = opts
        .get("--seed")
        .ok_or("region-run requires --seed")?
        .parse()?;
    let ticks: u64 = opts
        .get("--ticks")
        .ok_or("region-run requires --ticks")?
        .parse()?;
    let every: u64 = opts.get("--hash-every").unwrap_or(&"60").parse()?;
    require(every > 0, "hash interval must be positive")?;

    let raw = std::fs::read_to_string(path)?;
    let tile = ws_world::region::RegionTile::from_json(&raw)?;
    let mut sim = ws_sim::region::RegionSimulation::new(tile, seed, SimTime::EPOCH)?;
    sim.assert_conservation()
        .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
    for _ in 0..ticks {
        sim.step();
        let snap = sim.snapshot();
        if snap.tick.is_multiple_of(every) {
            sim.assert_conservation()
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            println!(
                "tick={} residents={} l1={} l2={} order={} state={:016x}",
                snap.tick,
                snap.total_residents,
                snap.l1_count,
                snap.l2_count,
                snap.order_score,
                snap.state_hash
            );
        }
    }
    println!("complete tick={ticks}");
    Ok(())
}

/// `planet-run`: runs a headless L4–L6 `PlanetSimulation` warp and prints deterministic summary.
fn planet_run(opts: &std::collections::BTreeMap<&str, &str>) -> Result<()> {
    let seed: u64 = opts.get("--seed").unwrap_or(&"71449").parse()?;
    let days: u32 = opts.get("--days").unwrap_or(&"365").parse()?;
    let mut sim = ws_sim::planet::PlanetSimulation::new(seed, SimTime::EPOCH);
    sim.step_days(days);
    sim.assert_conservation()
        .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
    let snap = sim.snapshot();
    println!(
        "day={} places={} pop={} order={} temp_mdeg={} state={:016x}",
        snap.day,
        snap.place_count,
        snap.total_population,
        snap.global_order,
        snap.temp_anomaly_mdeg_c,
        snap.state_hash
    );
    Ok(())
}

/// `solar-run`: runs a headless Keplerian `SolarSystemSimulation` warp and prints deterministic summary.
fn solar_run(opts: &std::collections::BTreeMap<&str, &str>) -> Result<()> {
    let seed: u64 = opts.get("--seed").unwrap_or(&"71449").parse()?;
    let days: u32 = opts.get("--days").unwrap_or(&"365").parse()?;
    let mut sim = ws_sim::solar_system::SolarSystemSimulation::new(seed, SimTime::EPOCH);
    sim.step_days(days);
    let snap = sim.snapshot();
    println!(
        "day={} bodies={} flux={:.1} state={:016x}",
        snap.day, snap.body_count, snap.solar_flux_wm2, snap.state_hash
    );
    Ok(())
}
