# Registered External Data Sources (`docs/data/`)

Every external data source or reference dataset used by World Simulator is registered here per [`docs/process/human-approval-gates.md`](../process/human-approval-gates.md) before any code consumes it.

## Standing Rules for All Registered Sources
1. **Cost:** `$0.00` only (no paid tiers, API keys, or credit cards without separate approval).
2. **Fixture-first & outage-resilient:** Each feature ships with a versioned, dated local fixture checked into the repo so gameplay works immediately even when external providers are unreachable after page load.
3. **Provenance labeling:** UI and docs explicitly label every shown number as **Measured**, **Inferred/Modeled**, or **Hypothetical**.

## Approved Sources

| Source | Used By | License / Terms | Cost | Approval | Integration Policy |
|---|---|---|---|---|---|
| **Open-Meteo Weather API** (`https://api.open-meteo.com/`) | Slice 2 (#1 Weather Butterfly-Effect Forker) | CC BY 4.0 (non-commercial free tier, attribution displayed on screen) | `$0.00` | Noah Dabney, 2026-12-29 (`2A` / "I agree") | Bundled dated global snapshot first (`Modeled from <date> Snapshot`); optional post-load single-batch (`12×6`) live refresh with silent fallback to bundled fixture. |
| **NASA Exoplanet Archive** (`https://exoplanetarchive.ipac.caltech.edu/`) | Slice 1b (#5 Exoplanet Allometric Biomechanics) | Public Domain (NASA / Caltech IPAC, attribution displayed) | `$0.00` | Noah Dabney, 2026-12-29 (`2A` / "I agree") | Bundled curated versioned table first (separating measured gravity/radius/star class from modeled atmosphere defaults); optional post-load TAP search fallback. |
| **NOAA ETOPO 2022 Global Relief** (`https://www.ncei.noaa.gov/products/etopo-global-relief-model`) | Slice 2b (#1 Weather Mountain Barrier / base terrain) | Public Domain (NOAA NCEI, attribution displayed) | `$0.00` | Noah Dabney, 2026-12-29 (`2A` / "I agree") | Pre-downsampled coarse static `96 × 48` elevation grid checked in as a versioned fixture (no runtime API calls). |
