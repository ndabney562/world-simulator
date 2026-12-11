# World Simulator

A continuous-scale simulation of real Earth, from a single Bay Ridge street to the solar system, targeting iPhone and desktop WebGL. **[Play the desktop preview](https://ndabney562.github.io/world-simulator/)** — open the link in a desktop browser; no build required.

![Rust Core](https://img.shields.io/badge/Rust-ws--*%20crates-2563EB?style=flat-square&labelColor=0F172A)
![Unity](https://img.shields.io/badge/Unity-6000.3.26f1%20URP-2563EB?style=flat-square&labelColor=0F172A)
![ABI](https://img.shields.io/badge/ABI-v12-2563EB?style=flat-square&labelColor=0F172A)
![Save Format](https://img.shields.io/badge/Save%20Format-5-2563EB?style=flat-square&labelColor=0F172A)
![Target](https://img.shields.io/badge/Target-iPhone%2016%20Pro%20%26%20WebGL-2563EB?style=flat-square&labelColor=0F172A)

## Overview

The Vertical Slice simulates Bay Ridge block 6049 with 16 featured buildings, 36 households, and up to 120 residents (77 residents at seed `71449`), complete with schedules, L1 needs and navigation, camera LOD, calendar/sun rendering, tap-to-inspect vitals, finite illness, baseline/delta persistence, and format-5 saves. Save in the browser or download a backup before leaving.

Five god powers run through the authoritative Rust simulation core and surface in the game HUD with faith tracking, faith halos, daily goals, and procedural audio:

- **Curse** — infects a resident with a reversible illness episode.
- **Bless** — heals an active illness or relieves all four need deficits.
- **Storm** — triggers a reversible block-wide weather episode.
- **Gathering** — draws residents to a featured residential building (gains 2x reach at Faith +50).
- **Whisper (Inspire / Dread)** — nudges resident sentiment and unlocks **Miracle Ripple** at Faith +25.

| Street view | Building inspection | Resident inspection |
|---|---|---|
| <img src="docs/verification/issue-72/street.png" width="260" alt="Bay Ridge street view"> | <img src="docs/verification/issue-73/building-inspection.png" width="260" alt="Building inspection"> | <img src="docs/verification/issue-73/resident-inspection.png" width="260" alt="Resident inspection"> |

## Architecture

Rust owns authoritative world state, determinism, and format-5 persistence; Unity renders the slice, handles camera/input, and plays procedural audio over the C ABI v12 bridge (`ws-ffi`).

```mermaid
flowchart LR
  Unity["Unity 6000.3 (URP & GameHud)"] -->|"C ABI v12 (WsSliceOperation)"| FFI["ws-ffi Bridge"]
  FFI -->|"Commands & queries"| Sim["ws-sim & ws-life (Rust core)"]
  Sim -->|"Events & consequences"| Events["ws-events (Format-5 saves)"]
  Sim -->|"Render snapshot"| Unity
```

## Status and verification

- **Desktop preview:** published to GitHub Pages with durable browser saves, import/export, fail-stop recovery, faith halos, procedural audio, and release notices. Local Chromium/Firefox/WebKit checks, manual Safari smoke checks, and measurements are recorded in [release evidence](docs/verification/issue-112/release-checks.md). Phone browsers and other desktop hardware/OS combinations remain unverified; native iPhone 16 Pro acceptance remains separate.
- **Project records:** [publication record](docs/verification/issue-112/publication-proposal.md), [current workstream](docs/process/current-workstream.md), [distribution brief](docs/process/friend-distribution.md), and [tracker #77](https://github.com/ndabney562/world-simulator/issues/77).

## Documentation

- [Architecture proposal](docs/architecture/README.md)
- [Architecture decision records](docs/adr/README.md)
- [Engineering process (workflow, Definition of Done, testing, review)](docs/process/README.md)
- [Technical Prototype backlog](docs/process/technical-prototype-backlog.md)
- [Conventions for AI collaborators](AGENTS.md)
- [Shared daily development workflow](docs/process/shared-development.md)
