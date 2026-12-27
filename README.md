<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ndabney562/ndabney562/main/assets/banners/world-simulator-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/ndabney562/ndabney562/main/assets/banners/world-simulator-light.svg">
  <img alt="World Simulator" src="https://raw.githubusercontent.com/ndabney562/ndabney562/main/assets/banners/world-simulator-dark.svg" width="100%">
</picture>

<br/>

<p><a href="https://ndabney562.github.io/world-simulator/"><b>Play in Browser</b></a> · <a href="#what-this-is">What This Is</a> · <a href="#how-it-works">How It Works</a> · <a href="#for-developers">For Developers</a> · <a href="https://github.com/ndabney562">← Noah Dabney</a></p>

</div>

## What This Is

**World Simulator** is a living 3D Earth simulation. Opening [ndabney562.github.io/world-simulator](https://ndabney562.github.io/world-simulator/) redirects to the live browser prototype (`/prototype/`), where you can start an outbreak on the globe and zoom down to street and cellular scales while a new version is built in Godot.

- **Continuous scale:** The live browser version zooms from the solar system down to street level, a `60 µm` cell, and a `250 nm` pathogen; the upcoming Godot build extends the same unbroken zoom from the cosmic web down to an atom.
- **Live browser prototype:** Seed an outbreak, deploy aid, or trigger a disaster anywhere on Earth, then zoom down to street and cellular views; building- and resident-level schedule inspection lives in the Rust vertical-slice core.

## Visual Preview

<a href="docs/media/gameplay.mp4"><img src="docs/media/gameplay.gif" width="100%" alt="An outbreak starting in Madrid and spreading across the globe"></a>

<p align="center"><i>The browser version: one tap starts an outbreak, shown at 2x speed. Tap the clip for the video.</i></p>

<img src="https://raw.githubusercontent.com/ndabney562/ndabney562/main/assets/projects/world-simulator.jpg" width="100%" alt="Four views from one zoom: the solar system, Earth, a New York street and an atom's nucleus">

*The new version, being built in Godot. The browser link above opens the earlier web version, pictured below.*

| 63 µm Human Cell | Planet Earth | 11 AU Solar System |
|---|---|---|
| <img src="docs/screenshots/world-cell.jpg" width="280" alt="63 µm human cell with blood cells"> | <img src="docs/screenshots/world-earth.jpg" width="280" alt="Planet Earth at night with city lights"> | <img src="docs/screenshots/world-solar.jpg" width="280" alt="11 AU solar system and asteroid belt"> |

## How It Works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ndabney562/ndabney562/main/assets/diagrams/world-simulator-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/ndabney562/ndabney562/main/assets/diagrams/world-simulator-light.svg">
  <img alt="How World Simulator works" src="https://raw.githubusercontent.com/ndabney562/ndabney562/main/assets/diagrams/world-simulator-dark.svg" width="100%">
</picture>


<a id="for-developers"></a>
<details>
<summary><b>For Developers — Technical Architecture, Setup &amp; Tests</b></summary>

<br/>

## Overview

The live browser prototype (`web/prototype/`) is a global multi-scale outbreak and intervention sandbox—cast Outbreak, Disaster, or Aid from orbit, Smite/Bless/Infect/Panic/Calm at street level, or fight pathogens at cellular scale—built on top of the earlier Rust Bay Ridge vertical-slice core (`core/`).

The underlying Rust vertical-slice core (`core/`) models Bay Ridge block 6049 with 16 featured buildings, 36 households, and up to 120 residents (77 residents at seed `71449`), complete with schedules, L1 needs and navigation, camera LOD, calendar/sun rendering, tap-to-inspect vitals, finite illness, baseline/delta persistence, and format-6 saves. Five god powers (**Curse**, **Bless**, **Storm**, **Gathering**, and **Whisper**) live in that vertical-slice core with faith halos and daily goals.

| Street view | Building inspection | Resident inspection |
|---|---|---|
| <img src="docs/verification/issue-72/street.png" width="260" alt="Bay Ridge street view"> | <img src="docs/verification/issue-73/building-inspection.png" width="260" alt="Building inspection"> | <img src="docs/verification/issue-73/resident-inspection.png" width="260" alt="Resident inspection"> |

## Architecture

Active development is in the Godot 4.8 client (`apps/godot/`). The earlier browser prototype (`web/prototype/`, CesiumJS and three.js) loads the Rust simulation core (`core/`) through WebAssembly (`ws-wasm`) and autosaves to `localStorage` so you can resume your last run. The Rust core uses deterministic versioned persistence (format 6 as of GP-004). The earlier Unity client and its C bridge (`ws-ffi`) were removed ([ADR 0044](docs/adr/0044-web-front-end-and-wasm-sim.md)).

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

</details>

## Connected Projects

- **HiveMind (Phone App)** — Ask Apple, Claude & ChatGPT from one iPhone screen · [**Try it**](https://ndabney562.github.io/hivemind-app/) · [About](https://github.com/ndabney562/hivemind-app)
- **Agent Builder** — Hatch a custom AI helper in 9 easy steps · [**Try it**](https://agent-builder.drapery-21-land.workers.dev) · [About](https://github.com/ndabney562/agent-builder)

<br/>

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ndabney562/ndabney562/main/assets/dividers/rule-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/ndabney562/ndabney562/main/assets/dividers/rule-light.svg">
  <img alt="" src="https://raw.githubusercontent.com/ndabney562/ndabney562/main/assets/dividers/rule-dark.svg" width="100%">
</picture>

<sub><a href="https://github.com/ndabney562">Noah Dabney (@ndabney562)</a> · Brooklyn, NY</sub>

</div>
