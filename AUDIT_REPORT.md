# World Simulator efficiency audit

- **Date:** 2026-10-31
- **Auditor:** Claude Code (Opus 5.5) with 5 read-only subagents
- **Code audited:** worktree `.worktrees/claude` at `92c1403`, which is main `569f524` plus open PR #137 (GP-004)
- **Method:** read-only. No code was changed. The only writes were this file and timed builds into a throwaway target directory in the session scratchpad.
- **Hypothesis tested:** "the project is being built inefficiently."
- **Skills and agents used:**
  - `engineering:tech-debt`, to categorise and prioritise findings.
  - Four `general-purpose` area subagents: architecture and code, dependencies and performance, tests and tooling, process and docs.
  - One fresh `general-purpose` verifier for the High findings.
  - Tool inventories from `~/Desktop/AI.Stuff/Claude.Stuff/SHORTLIST.md`: no project-specific audit tool is listed there.

## 1. Verdict

The answer is **partly**. The code itself is lean and disciplined:
- 2 runtime dependencies;
- clean crate layering, enforced by a script;
- no dead-code markers;
- measured performance well inside the desktop budgets;
- PRs merge in a median of 28 minutes, with 0 reverts.

The biggest waste is the **verification feedback loop**. Every Rust test runs unoptimised:
- the suite takes **14 minutes locally** and **15–35 minutes per CI leg**;
- with `opt-level = 2` I measured the same 583 tests passing in **119 s instead of 845 s** (7.1× faster);
- the change is one line.

The second waste is **carrying legacy for a single in-repo consumer**:
- an old "toy" simulation is still maintained end to end (about 9.6k lines of Rust source, about 15k lines in total, and about 336 s of CI test time);
- every ABI version and save format is still kept loadable, with its fixtures.

The process overhead per feature is real but moderate. Its review steps caught a real Critical bug in GP-004, so it is not pure ceremony.

## 2. Baseline metrics

| Metric | Value | Evidence / note |
|---|---|---|
| Tracked files | 653 | `git ls-files \| wc -l` |
| Lines by language | Rust 51,590 (about 18,082 in test files), C# 6,374, Markdown 8,852 (137 files), Python 2,007, C 1,329, C headers 728, JSON 5,551, shell 239 | `git ls-files '*.ext' \| xargs cat \| wc -l` |
| Hex fixtures | 64 files, 13,819 lines | `git ls-files '*.hex'` |
| Rust crates | 11 | `core/Cargo.toml` members |
| Dependencies, direct runtime | 2 external: `libm`, `rusqlite` (bundled SQLite) | per-crate `Cargo.toml` |
| Dependencies, dev | `proptest`, `criterion` (default features off) | crate `Cargo.toml` dev-deps |
| Dependencies, transitive | 87 external packages in the lockfile, including wasm and Windows target-only ones | `cargo metadata --locked --offline` |
| Unity packages | 6 manifest entries | `apps/unity/Packages/manifest.json` |
| Install time | n/a: no install step. The pinned toolchain (`rust-toolchain.toml` 1.97.0) is preinstalled | — |
| Cold build (dev, 86 crates, M1 Pro, 8 cores) | **5.5 s**; test binaries +12 s | `cargo build --workspace` into an empty target directory: "Finished `dev` … in 5.51s" |
| Rust test run (debug, local M1 Pro) | **845 s and 826 s**; 583 passed, 0 failed, 5 ignored | two back-to-back `cargo test --workspace` runs |
| Rust test run at `opt-level=2` (local) | **119 s** (test build 48 s); 583 passed, 0 failed | `CARGO_PROFILE_{TEST,DEV}_OPT_LEVEL=2 cargo test --workspace` |
| CI Rust "Test" step | ubuntu-latest 894 s, ubuntu-24.04-arm 1,352 s, macos-15-intel 2,128 s; 90–96 % of each job | run 41209920811 step times (verified independently) |
| CI wall time, PR critical path | 2,373 s (40 min), set by the Intel macOS leg | same run |
| CI outcomes, last 100 runs | 30 PR runs succeeded (mean 3,566 s); 31 cancelled (23,252 s of runner wall time); 5 failed, all because a macOS runner was never provided, 0 from code | `gh run list --limit 100`, `gh run view <id> --json jobs` |
| Unity EditMode tests | 107/107 passed; reported duration 1.85 s (test execution only, without editor start) | `TestResults-EditMode.xml` from 2026-10-31 |
| Unity frame time (desktop editor) | mean 1.56 ms, p95 2.31 ms at x1 (16.7 ms budget) | PR #135 body, `SlicePerformanceTests` |
| Native binary size (release, macOS) | `libws_ffi.dylib` 3.1 MB; `libws_ffi.a` 23.7 MB (includes SQLite) | `cargo build -p ws-ffi --release`, `ls -l` |
| Coverage % | **not measured** | No coverage tool is installed, and installing one was out of scope. Path coverage was judged qualitatively (§4). |
| Startup time, idle CPU and memory | **not measured** | Needs a Unity player run, which writes `Library/`. No iPhone measurement exists in the repo either (see PF-1). |
| Git history | 179 commits on main from 2026-10-14 to 10-31: docs 39, feat 33, fix 15, ci 12, adr 12, test 6, perf 4. **0 reverts.** 76 PRs (73 merged). Median open-to-merge 28 min. | `git log`, `gh pr list` |
| Churn hotspots | `docs/architecture/CHANGELOG.md` 43, `docs/adr/README.md` 39, `docs/process/ci.md` 36, `ws-sim/README.md` 26, `ci.yml` 24 | `git log --name-only \| sort \| uniq -c` |
| Branches | 68 remote branches. About 4 are orphans; the rest are squash-merged PR heads, plus `gh-pages` | `git branch -r` compared with PR heads |

## 3. Findings

IDs are prefixed by area: AR architecture, CO code, DE dependencies, PF performance, TE tests, TO tooling, PR process, DO docs. ✔ means verified by an independent subagent or by my own measurement or reproduction.

| ID | Area | Finding | Evidence | Severity | Effort (h) | Payoff | Confidence |
|---|---|---|---|---|---|---|---|
| TE-1 ✔ | Tests | Every Rust test runs at `opt-level 0`. The suite takes 14 min locally and 15–35 min per CI leg, and it dominates `verify-local-apple-silicon.sh`. Optimised, the same suite passes **7.1× faster**. | `core/Cargo.toml` has only `[profile.release]` and there is no `.cargo/config.toml`. Measured locally: 845 s debug vs 119 s at opt-level 2, both 583/0/5. CI Test step 894, 1,352 and 2,128 s (run 41209920811). | **High** | 1–2 | About 12 min saved per local verify and an estimated 10–25 min per CI leg. That is hours per week at the current cadence of 4–6 PRs a day. | High (measured locally; CI gain extrapolated) |
| TE-2 ✔ | Tests | Five test binaries take 771 s of the 893 s CI test time: `ws-life` camera.rs 240 s (7 × 864,000 = 6,048,000 ticks), `ws-world` lod.rs 173 s, `ws-sim` clock_properties.rs 163 s (2,048 proptest cases), `ws-ffi` lib 111 s, `ws-sim` lib 84 s. About 336 s of the 771 s tests only the toy world. | ubuntu job log (`finished in` lines); `camera.rs:290`, `clock_properties.rs:15`. Local debug run matches: 249.75 s, 156.43 s, 144.54 s. | **High** | 2–4 | Of all test time, 86 % is in 5 binaries. Moving them to the nightly job or a release tier, or cutting cases, gives a further cut beyond TE-1. | High |
| AR-1 ✔ | Architecture | A second, older "toy" simulation is maintained end to end beside the slice that the game uses. The RealBlock game calls none of the toy simulation entry points. The toy-only code is about 9.6k lines of Rust source and about 15k with integration tests, Unity code and the scene. Some pieces are shared and must stay: `NativeWorld.RequireVersion` and `UtcToSim`, `ToyMeshes`, `clock.rs`, `ids.rs` and `environment.rs`. | Verifier's line-range table (scratchpad `audit-verify.md`). `NativeSlice.cs` declares only `ws_slice_*`. `WebBuild.cs:42` and `IosBuild.cs:24-27` build RealBlock. `EditorBuildSettings.asset` lists only the toy Bootstrap scene. | **High** (needs Noah's decision) | 12–24 | Every ABI or save-format bump, review and test run gets smaller. Removes about 336 s of CI test time. | Med (estimated line count, not compiled) |
| TO-1 | Tooling | The Intel macOS leg (`macos-15-intel`) is the PR critical path: test 2,128 s, job 2,351 s of 2,373 s wall. It is not the shipping architecture (iPhone is arm64). All 5 "failed" runs were macOS runner-acquisition timeouts with 0 steps run. | `gh run view 40721207891 --json jobs` shows 0 steps, cancelled after 15:01. `ci.md` "Temporary free-runner fallback" section. | Med | 1–2 | With TE-1, the critical path drops to the ARM leg. Removes the spurious failures. | High |
| TO-2 | Tooling | There is no `paths:` filter. The roughly 25 docs- and ADR-only PRs run the full 3-OS Rust matrix. 31 of 100 runs were cancelled, about 6.5 runner-hours. Cancellation itself is correct for superseded pushes; the 40-minute runs make it more frequent. | `grep -n paths .github/workflows/*.yml` returns nothing. Cancelled runs in the last 100: n=31, sum 23,252 s. | Med | 1–2 | Docs PRs give feedback in seconds. Less runner waste. | Med (branch-protection check names need care) |
| AR-2 | Architecture | ABI and fixture churn. Each feature bumps an exact-match ABI number (v7 to v10 across ADRs 0033–0039), although its only consumer is built from the same commit. Each bump keeps every old sample: 8 C smoke files (abi-v3..v10, 1,124 lines, only v10 compiled) and 65 hex fixtures, mostly byte-identical. 13 of the v10 fixtures were hand-edited rather than generated. | `ws-ffi/src/lib.rs:14` (`ABI_VERSION: u32 = 10`), lib.rs:166 (exact match). `fixtures/README.md` ("byte-identical to v9 beyond the ABI word", "not generator-confirmed"). `ci.yml:127` compiles only abi-v10. | Med | 4–6 | 6–13 fewer files touched per feature. No misleading fixtures. | High |
| AR-3 | Architecture | Six save formats are kept loadable. Formats 1–3 belong to the toy world, and `load_v3` is a 395-line function (`store.rs:1854`). The project is 17 days old and no player save exists outside the repo. | `header.rs:12` (`FORMAT_VERSION = 6`), `store.rs:1802` / `:1854`, `tests/saves/toy-v1..3.wssave` | Med | 6–10 (falls out of AR-1) | About 2k lines of `ws-persist`. Format bumps get cheaper. | Med |
| DO-1 ✔ | Docs | Docs a new agent reads contradict the code: `ws-persist/README.md:17,19` says "Writers always write format 3" / `user_version` (`3`) while `FORMAT_VERSION = 6`. `apps/unity/README.md:5` says ABI5 and "gameplay UI not implemented". `current-workstream.md:3,9` is dated 2026-10-30 and names Codex as the implementer. | `grep` output reproduced in this session | Med | 1–2 | Stops agents acting on wrong facts. Adding a `check_docs.py` rule comparing "format N" / "ABI N" with the constants prevents recurrence. | High |
| PR-1 | Process | One status fact is hand-copied into 6–11 docs per feature (ADR, ADR index, architecture doc, CHANGELOG, ci.md, current-workstream, 4 crate READMEs, Unity README). These are the top churn files. The CHANGELOG (3,962 words) largely restates PR bodies. | churn counts in §2. `git diff --stat 569f524 92c1403 -- docs '*README.md'`: 112 doc lines in the GP-004 PR. | Med | 3–4 | Less bookkeeping per PR and fewer conflicts. Root cause of DO-1. | Med |
| PR-2 | Process | Per-feature process volume. GP-004 used about 22 subagent runs (8 implementers, about 9 task reviews, the final review twice because a session paused, 1 fix wave, 1 re-review). Its working folder holds 19,106 lines, 17.3k of them copies of diffs that git already has, for 3.3k lines of non-fixture code. Value is real (a Critical bug was caught), but small mechanical tasks got the same review as the logic core. | `wc -l .superpowers/sdd/2026-10-31-gp-004-faith-goals/*` gives 19,106; `progress.md` is 89 lines; the review diff is 8,881 lines | Med | 1 (policy) | Fewer agent runs per feature, at lower token and wall-clock cost | Med |
| PR-3 | Process | Design-first split: about a third of PRs are ADR-only, and each is followed by a separate implementation PR running another 40-minute CI. The first player-usable god powers arrived on day 17 (#131); the real block rendered on day 7. | PR classification (`gh pr list`). ADR sizes: 0017 is 8,091 words, 0039 is 1,726. | Med | 0.5 (policy) | Half the CI runs per feature | Med (may be intentional) |
| PR-4 ✔ | Process | Deferred review items live only in a git-ignored ledger that the handoff says to `rm -rf` after merge: R11 (a vacuous Unity test case) and 19 deferred minor items. They will be lost unless they become GitHub issues first. | `.git/info/exclude` (`.superpowers/`); `HANDOFF.md` next step (3); `progress.md` | Med | 0.5 | Keeps known defects tracked | High |
| PF-1 | Performance | **Resolved 2026-10-31 (#145):** RealBlock measured on the iPhone 16 Pro: 59.9 fps mean over 18.5 min, thermal nominal, process memory 239–323 MB (`docs/spikes/vertical-slice-exit.md`). Earlier: toy-world run only (TP-011). | `docs/verification/issue-76/` | — | Done | Budgets now measured at slice scale | High |
| PF-2 | Performance | Event history grows without bound, and saves copy it (`records().to_vec()`). The README admits long sessions exceed the memory budget (100k records = 80.8 MB against a 100–150 MB budget). | `ws-sim/src/slice/restore.rs:105-116`; `ws-sim/README.md:74`; `ws-events/src/lib.rs:1538-1571` | Med | 6–12 | Prevents memory blow-up and save hitches in long iPhone sessions | Med |
| TE-3 | Tests | Unity EditMode tests (107) never run in CI. The front end is checked only by hand or by agent runs. | `ci.yml` jobs (Unity job is static, 8 s); `ci.md` follow-up blocked on S-6 licence question | Med | 4–8 | Catches bridge regressions automatically | Med (licence-dependent) |
| TO-3 | Tooling | `verify-local-apple-silicon.sh` refuses any untracked file, so `docs/superpowers` must be moved aside on every run (a recorded blocker; a subagent once restored it one level too deep). It also repeats the full debug test suite that CI runs. | Script clean-tree check at the top; HANDOFF "Blockers" line | Med | 1–2 | Removes a recurring manual step and its failure mode. Gains from TE-1 automatically. | High |
| CO-1 | Code | Several very long functions sit in code that every new power touches: `prepare` (436 lines, `ws-events/src/lib.rs:919`), slice `from_parts` (281, `restore.rs:125`), `put_payload` (248, `codec.rs:600`). | Function-length scan by the area agent | Low | 8–16 | Smaller agent context per edit | Med |
| CO-2 | Code | Seven ABI smoke programs, `abi-v3..v9-smoke.c` (1,004 lines), are compiled by neither CI nor the verify script. | `grep -rln "abi-v[3-9]-smoke" scripts core .github` returns nothing | Low | 0.5 | Less dead weight | Med |
| CO-3 | Code | Browser-spike leftovers: `docs/verification/browser-core-probe/` is a full Cargo project, and `tests/web/run_browser_spike.sh` is unreferenced. `docs/verification` holds 90 files and 13k lines. | `grep` across .github, scripts and docs/process returns only ADR 0035 prose | Low | 1–2 | A smaller tree to search | Med (may be a deliberate archive) |
| CO-4 ✔ | Code | Unity's only Build Settings scene is the toy Bootstrap, pinned by `ProjectSkeletonTests.cs:121`, and the "Build iOS performance spike" menu builds it. The game builds use RealBlock. | `EditorBuildSettings.asset`; `IosBuild.cs:14-27` | Low | 1 (with AR-1) | Avoids building or measuring the wrong scene | High |
| AR-4 | Architecture | `check_core_deps.py`'s LAYERS table lists 9 planned crates that don't exist. | `scripts/check_core_deps.py` (LAYERS, about lines 36–62) compared with 11 members | Low | 0.5 | An honest table | High |
| PF-3 | Performance | `GameHud.Refresh()` allocates a tuple array every frame and has no allocation test, while the rule in doc 15 §16.5 says no per-frame allocations. | `UI/GameHud.cs:263-271` | Low | 1 | Less GC pressure on iPhone and WebGL | Med |
| DE-1 | Dependencies | `ws-cli` declares `ws-ecs` but never uses it. Unity modules `audio` and `jsonserialize` have no C# references. | `ws-cli/Cargo.toml:9`; `grep` over `ws-cli/src` and the Unity Assets | Low | 0.5 | Cosmetic, possibly a smaller WebGL build | High / Low |
| PR-5 | Process | Handoff state is kept in three places: `HANDOFF.md` (92 lines, 5+ superseded sections), `current-workstream.md` and `PROJECT.md`/`RESTART.md`, the last two in the main checkout only and not visible in worktrees. The global rule "never commit to main without approval" differs from the repo's standing delegation. | `HANDOFF.md` headings; `~/agent-rules/AGENTS.md` vs repo `AGENTS.md` item 8 | Low | 1 | One source of truth for the next agent | High |
| PR-6 | Process | Review happens in subagents and is recorded only locally. PRs #128–#137 show 0 GitHub reviews, while AGENTS.md describes a review of the actual diff on GitHub. | `gh pr list` reviews column; `AGENTS.md:27-28` | Low | 0.5 | Practice and the written rule agree | Med |
| DO-2 | Docs | Doc sprawl: 137 Markdown files. Backlog docs duplicate GitHub issues, `ci-runner-fallback-proposal.md` overlaps `ci.md`, `shared-development.md` keeps a historical section that every session reads. There is also no one-page "how to run everything" quickstart. | `find docs -name '*.md' \| xargs wc -w`; `docs/process/README.md` is an index only | Low | 3 | About 6k fewer words in the set every agent reads | Med |

**Verification (Phase 3).**
- A fresh subagent that had not seen the area reports re-checked the three original High findings:
  - **TE-2: VERIFIED.**
  - **TE-1: PARTLY VERIFIED.** The test share is 90–96 %, not the claimed 94–98 %. The speedup was then measured directly: 7.1×.
  - **AR-1: PARTLY VERIFIED.** Some items are shared with the slice. The toy-only size was corrected upward, from 6–9k lines to about 9.6k Rust source and about 15k in total.
- DO-1, PR-4 and CO-4 were reproduced by me or the verifier. Nothing was dropped.

## 4. What is already done well

- **Minimal dependencies.** Runtime uses only `libm` and `rusqlite`. Dev dependencies have default features off, and there are only two transitive duplicate versions (upstream pins).
- **Enforced architecture.** `scripts/check_core_deps.py` uses `cargo metadata` to reject upward or same-layer crate dependencies, and `ws-ffi` is the only crate allowed `unsafe` (`ws-ffi/src/lib.rs:2`). `ws-ecs` is small and load-bearing, not an abandoned experiment.
- **No debt markers.** `grep allow(dead_code)|TODO|FIXME|HACK` over `core/`, the Unity Assets and `scripts/` finds nothing.
- **Compilation is cheap.** A cold dev build takes 5.5 s locally, and the CI cache hits (Clippy 4 s, Build 14–85 s).
- **Performance work is measured and inside budget on desktop.** `world_step/5000` went from 2.7 ms to 0.36 ms (#48), LOD transitions take 1.7–1.9 ms against a 4 ms target, and a quiet slice tick takes about 7 ns (`ws-sim/README.md:39-128`). There is one FFI fill per frame, and HUD polls run at 1 Hz. `DrawInstances` is test-asserted to allocate nothing (`SlicePerformanceTests.cs:52`). Saves are written off the hot path on a background thread.
- **Critical paths are well covered.** Determinism and replay are tested in the same process, in a separate process and across 3 operating systems. Save/load has corrupt-file rejection tests, the C ABI has a smoke test plus a header check, and there is an iOS static-library build. Proptests use fixed seeds, and none of the CI failures came from code.
- **Fast, low-rework PRs.** Median open-to-merge is 28 min, there have been 0 reverts, and few PRs needed more than 3 review objects. The PR template is followed (#128–#137).
- **Review earns its cost at the core.** GP-004's Task 3+4 review caught a Critical bug: `EventError::Order` when two goals complete in one batch. A probe reproduced it.
- **Context files are modest.** The must-read chain is about 5.6k words (about 8k tokens). `CLAUDE.md` is just an `@AGENTS.md` include, with no duplication.

## 5. Ranked action plan (payoff ÷ effort)

1. **Optimise test builds (TE-1).** Add `[profile.dev] opt-level = 2`, keeping `debug-assertions` and `overflow-checks` on, to `core/Cargo.toml`. Run `cargo test --workspace` and confirm 583 pass in about 2 min, then push and compare the CI Test step times. *About 1 h; measured 845 s → 119 s locally.*
2. **File the deferred items before they are deleted (PR-4).** Open one GitHub issue listing R11 (`SliceBridgeTests` "done below target" should set offset 48 to 0), R9 and the 19 deferred minor items from the GP-004 ledger. Do this before the workspace is removed. *30 min.*
3. **Take Intel macOS off the PR critical path (TO-1).** In `ci.yml`, make the `macos-15-intel` Rust leg run only the cheap cross-OS determinism subset (CLI replay, golden hashes, ABI smoke) on PRs, and the full suite in `nightly.yml`. *1–2 h; removes the 40-minute critical path and the runner-acquisition "failures".*
4. **Fix the three stale docs and add a guard (DO-1).** Correct `ws-persist/README.md` (format 6), `apps/unity/README.md:5` (ABI 10, HUD exists) and `current-workstream.md` (owner and date). Then add a `check_docs.py` rule that fails when a README's "format N" or "ABI N" disagrees with `FORMAT_VERSION` or `ABI_VERSION`. *About 2 h.*
5. **Move the 5 slowest test binaries to a slow tier (TE-2).** Gate `camera.rs`'s week-long tick test, `lod_soak_short` and `clock_properties` at 2,048 cases behind an `#[ignore]` (or a feature flag) that `nightly.yml` runs in release, and keep a reduced-case version on PRs. *2–4 h; compounds with step 1.*

The toy removal (AR-1, AR-3, CO-4) is the largest single payoff, but it needs a decision first (Open question 1), so it is not in this list.

## 6. Open questions (I need your intent before judging)

1. **Is the toy world still wanted for anything**, such as an ABI-refusal fixture, a performance baseline or history? If not, AR-1, AR-3, CO-2 and CO-4 become one deletion issue of about 15k lines. That would remove surface defined by accepted ADRs (0016, 0017, 0019–0022, 0025), so it needs your call.
2. **Must old saves and old ABI versions stay loadable before the first release?** No player save exists outside the repo. If not, the "keep every prior format and ABI sample" rule can go (AR-2, AR-3).
3. **Is the ADR-then-implementation PR split meant as a gate you review?** Your note says you don't review PRs, in which case it only gates agents (PR-3).
4. **Do you want the full per-task review cadence (about 22 agent runs per feature) as standard**, or one review at the logic core plus the final review (PR-2)?
5. **Is the 3-OS full suite on every PR a determinism requirement**, or would a cross-OS replay subset do on PRs, with the full suite nightly (TO-1)?
6. **Is anyone using `docs/architecture/CHANGELOG.md`**, or can it go in favour of git log and PR bodies (PR-1)?
7. **Can you run the iPhone 16 Pro measurement (TP-011)?** All performance evidence is desktop-only (PF-1).
