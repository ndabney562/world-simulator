# GP-004 Faith and Daily Goals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give each resident a faith value changed by the player's powers, a block faith meter, and one to three daily goals whose completion raises faith, all in the Rust core, saved, replayed and shown in the HUD.

**Architecture:** A new pure `ws-sim::slice::god` module owns faith and the day's goals. It plans its changes from each commit's candidate facts (command batches and physical ticks), returning the next state plus any `GoalCompleted` facts appended to the same commit, as `powers::storm_tick` does. Save format 6 and ABI 10 (`ws_slice_god`) carry it. Unity reads it once a second for a meter, a goal list, a card line and a feed line.

**Tech Stack:** Rust (core workspace, pinned toolchain), SQLite via `ws-persist`, C ABI (`ws-ffi`), Unity 6000.3.26f1 C# (UI Toolkit, EditMode tests).

**Spec:** `docs/adr/0039-faith-and-daily-goals.md` (Accepted). Builds on ADR 0027 (schedule epoch), 0034, 0036 and 0038.

**Branch:** `claude/127-faith-goals` from main `569f524` (ADR commits `9da7702`, `d523a78` already on it). Leave Noah's uncommitted Unity URP/graphics assets out of every commit.

## Global Constraints

- Faith: `i16`, −100..=100, start 0, clamped after every change. Rules: 14 BlessApplied → resident +15; 13 SliceIllnessApplied with `affected = 1` → resident −20; 17 StayedInside → resident −5 per row; 21 JoinedGathering → resident +10; 23 GoalCompleted → every retained resident +10.
- Block faith: mean of all retained residents' faith, truncated toward zero, `i32`.
- Day: `floor((now − schedule_epoch) / 86_400_000_000 µs)` (Euclidean floor for times before the epoch).
- Goal RNG: `ws_rng::Stream::new(seed, Purpose::new("ws-sim/slice/goals"), &[day as u64])`, draws numbered from 0 in the order: count, permutation, targets.
- Goal kinds and targets: 1 gathering 3 + r mod 3 capped by best home reach (150 000 mm, ADR 0038 D2 integer rule), infeasible at cap 0; 2 bless-distinct 2 + r mod 2 capped by living residents; 3 cure 1; 4 storm 3 + r mod 4 capped by max(1, residents / 5).
- `GoalCompleted { day: i64, slot: u8, kind: u8, target: u8 }` is payload tag 23, system 87, `Origin::System`, `ContributedTo` the triggering event, excluded from every consequence index (`INDEX_EXCLUDED` gains 23). Projection words: day, slot, kind, target, 0.
- Expiry is silent: no event, no faith change.
- The `god` hash block is appended to `state_hash` only when any faith ≠ 0 or any goal has progress or is done. Every existing golden and test hash stays byte-identical when no power is used.
- Save `FORMAT_VERSION` 5 → 6; loader reads 4, 5, 6; writers write 6; formats 4/5 load with faith 0 and the current day's goals generated as at a day boundary.
- `ABI_VERSION` 9 → 10; keep v9 fixtures and `abi-v9-smoke.c`; add v10 ones. `WsSliceGod` is exactly 560 bytes.
- No per-entity FFI calls; Unity reads `ws_slice_god` at most once a second.
- Integer simulation time only; canonical ascending-ID iteration; no hash-map iteration that affects results.

## Decision this plan adds (record in the PR body)

- **D1, faith storage.** ADR 0039 §4 says faith is appended to each resident's slice row. Format 6 instead stores it in a new `slice_faith (resident_id INTEGER PRIMARY KEY, faith INTEGER)` table beside `slice_goals`, leaving the existing row codecs untouched. Amend ADR §4's sentence in Task 8.

## Review Focus

1. **Midnight during a fast run.** At x100 a batch crosses midnight: the old goals expire silently (no event, no faith change), the new set is generated exactly once, and that tick's events count for the new day. Test: Task 3 `midnight_regenerates_once_and_counts_tick_for_new_day`.
2. **Save mid-day with partial progress, then load.** Progress, blessed IDs and faith survive; stepping both worlds to completion gives equal hashes and the same `GoalCompleted`. Test: Task 4 `format6_round_trips_partial_goal_and_faith`.
3. **Loading an old save.** A format-5 save loads with faith 0 and goals equal to a fresh generation for that day. Test: Task 4 `format5_save_loads_with_fresh_goals`.
4. **Blessing the same resident repeatedly.** Kind 2 counts that resident once; their faith clamps at 100. Test: Task 2 `repeat_bless_counts_once_and_faith_clamps`.
5. **Few residents near any home.** Kind 1's target is capped to the reachable count and still completes; a cap of 0 skips the template, so a day may have fewer goals than `count`. Test: Task 2 `gathering_goal_capped_and_skipped_when_unreachable`.

---

### Task 1: GoalCompleted event (ws-events)

**Files:**
- Modify: `core/crates/ws-events/src/lib.rs` (`Payload` after `GatheringEnded`; `kind_name` "god.goal_completed", `tag` 23, `importance` as `Recovered`, projection sink, codec in the same file)
- Modify: `core/crates/ws-ffi/src/slice_bridge/inspection.rs` (`event_words` arm: day as u64, slot, kind, target, 0)
- Test: `core/crates/ws-events/tests/powers.rs` (append)

**Interfaces:**
- Produces `Payload::GoalCompleted { day: i64, slot: u8, kind: u8, target: u8 }`, tag 23.

- [ ] **Step 1:** Write `goal_completed_tag_name_and_words`: tag 23, name "god.goal_completed", projection `[day as u64, slot, kind, target, 0]` for day −1 and 7, and `root_intervention` does not treat it as a root.
- [ ] **Step 2:** Run `cd core && cargo test -p ws-events goal_completed`. Expected: FAIL (no variant).
- [ ] **Step 3:** Implement the variant and every match arm the compiler requires across the workspace (persist codec arms may return an "unsupported until format 6" error for now; Task 4 replaces them).
- [ ] **Step 4:** Run `cd core && cargo test --workspace --locked`. Expected: PASS, no existing test changed.
- [ ] **Step 5:** Commit `feat(events): add GoalCompleted payload (#127)`.

### Task 2: Pure faith and goal rules (ws-sim)

**Files:**
- Create: `core/crates/ws-sim/src/slice/god.rs`
- Modify: `core/crates/ws-sim/src/slice.rs` (`mod god;` and re-exports only)
- Test: unit tests in `god.rs` (`#[cfg(test)] mod tests`)

**Interfaces:**
- `pub const FAITH_MIN: i16 = -100; pub const FAITH_MAX: i16 = 100; pub const MAX_GOALS: usize = 3;`
- `#[repr(u8)] pub enum GoalKind { Gathering = 1, BlessDistinct = 2, Cure = 3, Storm = 4 }`
- `pub struct Goal { pub kind: GoalKind, pub target: u8, pub progress: u8, pub done: bool }`
- `pub struct Goals { pub day: i64, len: u8, slots: [Goal; 3], blessed: [EntityId; 3], blessed_len: u8 }` with `pub fn goals(&self) -> &[Goal]`, `pub fn blessed(&self) -> &[EntityId]`, and `pub fn from_parts(day, goals: &[Goal], blessed: &[EntityId]) -> Result<Self, GodError>` for restore.
- `pub struct Caps { pub gathering_reach: u32, pub living: u32, pub residents: u32 }`
- `pub fn day_of(now: SimTime, epoch: SimTime) -> i64`
- `pub fn generate(seed: u64, day: i64, caps: Caps) -> Goals`
- `pub struct God { faith: Vec<(EntityId, i16)> /* ascending ID */, goals: Goals }` with `pub fn new(residents: &[EntityId], goals: Goals) -> Self`, `pub fn faith(&self) -> &[(EntityId, i16)]`, `pub fn goals(&self) -> &Goals`, `pub fn block_faith(&self) -> i32`, `pub fn touched(&self) -> bool`, `pub fn hash(&self) -> u64` (purpose `"ws-sim/slice-god/v1"`), `pub fn from_parts(faith, goals) -> Result<Self, GodError>`.
- `pub struct Observed<'a> { pub index: usize, pub payload: &'a Payload }` — a candidate's position in its commit batch and payload.
- `pub fn plan(&self, batch: &[Observed], cure_residents: &[EntityId]) -> (God, Vec<GoalFact>)` where `pub struct GoalFact { pub slot: u8, pub kind: GoalKind, pub target: u8, pub trigger: usize }` (batch index of the triggering candidate). Pure: applies the §1 rules in batch order, updates progress (kind 1 from `JoinedGathering` counts per gathering root — take the gathering's running joined count from the payload stream; kind 2 from distinct `BlessApplied.resident`; kind 3 from `cure_residents`; kind 4 from `StormKeptInside.count`, max over storms), marks a goal done at the first candidate that reaches its target, emits one `GoalFact`, and applies +10 to everyone after that candidate.
- `pub fn roll_day(&self, day: i64, fresh: Goals) -> God` — replaces goals, keeps faith.

Algorithm notes (the tests pin them):
- `generate`: `count = 1 + d(0) % 3`; permutation of `[1,2,3,4]` by Fisher–Yates with `j = d(1 + i) % (4 - i)` for i in 0..3; then targets from draws 4.. in chosen order, one draw per kept template; skip a template whose cap is 0 without consuming a target draw.
- Gathering progress: the largest single-gathering joined count today; track per gathering root as joins arrive within today (a gathering spanning midnight counts only joins recorded today).

- [ ] **Step 1:** Write `generate_is_deterministic_and_bounded`: for seed 71449 and days −2..=30, two calls are equal; `1 <= len <= 3`; kinds distinct; targets within each kind's range and caps.
- [ ] **Step 2:** Write `generate_golden_days`: pin `(kind, target)` lists for seed 71449, days 0, 1, 2 with `Caps { gathering_reach: 7, living: 30, residents: 30 }` (fill the expected values from the first green run, then freeze; note this in the test comment).
- [ ] **Step 3:** Write `faith_rules`: a batch [BlessApplied(a), SliceIllnessApplied(b, affected 1), SliceIllnessApplied(c, affected 0), StayedInside(d) ×2, JoinedGathering(e)] gives a +15, b −20, c 0, d −10, e +10; `block_faith` is the truncated mean.
- [ ] **Step 4:** Write `repeat_bless_counts_once_and_faith_clamps` (Review Focus 4): eight blesses of one resident → faith 100, kind-2 progress 1.
- [ ] **Step 5:** Write `completion_emits_one_fact_and_raises_everyone`: kind 2 target 2, two distinct blesses → one `GoalFact` with `trigger` = second bless index; everyone +10 after it; a third bless emits nothing.
- [ ] **Step 6:** Write `gathering_goal_capped_and_skipped_when_unreachable` (Review Focus 5): `gathering_reach: 2` caps target to 2; `gathering_reach: 0` never yields kind 1.
- [ ] **Step 7:** Write `day_of_floors_before_epoch`: −1 µs → day −1; 0 → 0; 86 400 000 000 → 1.
- [ ] **Step 8:** Run `cd core && cargo test -p ws-sim god::`. Expected: FAIL.
- [ ] **Step 9:** Implement.
- [ ] **Step 10:** Run again. Expected: PASS. Commit `feat(sim): pure faith and daily goal rules (#127)`.

### Task 3: Wire god into the slice (ws-sim)

**Files:**
- Modify: `core/crates/ws-sim/src/slice.rs` (field `god: god::God`; create; `physical_step` before `self.events.prepare`; `state_hash`; accessor), `core/crates/ws-sim/src/slice/powers.rs` and `illness.rs` (command commits for bless, storm, gather, afflict run the same plan step), `illness.rs` (`INDEX_EXCLUDED` = `&[17, 23]`)
- Test: `core/crates/ws-sim/tests/slice_god.rs` (new)

**Interfaces:**
- Consumes Task 2's API.
- `SliceSimulation::god(&self) -> &god::God` (persistence, FFI).
- `fn caps(&self) -> god::Caps` computed from current state: `gathering_reach` = max over featured residential homes of living residents whose home is within 150 000 mm (reuse `powers::distance_ok`); `living` = living residents; `residents` = retained residents.

Behaviour:
- In every commit (command batch or physical tick), after the batch's candidates are final and sorted, and before `events.prepare`: if `day_of(now) != god.goals().day`, `roll_day(day, generate(seed, day, caps()))` first. Then `plan` over the batch; append one `GoalCompleted` candidate per `GoalFact`, linked `ContributedTo` the trigger candidate by the existing in-batch link mechanism (as bless effects link their in-batch root). Commit `god` only after the events commit succeeds.
- `cure_residents`: residents with a `Recovered` candidate in the same command batch as a `BlessApplied` for them.
- `state_hash`: after the powers block, append `hash(purpose "ws-sim/slice-state/v5", [state, god.hash()])` only when `god.touched()`.
- Creation generates the current day's goals.

- [ ] **Step 1:** Write `untouched_world_stays_untouched`: create at the standard seed, step across two midnights with no casts; assert `god().touched()` is false and no `GoalCompleted` exists. The pre-existing golden hash tests, left unedited, prove the hash is unchanged.
- [ ] **Step 2:** Write `bless_goal_completes_and_records_event`: pick a day whose goals include kind 2 (search days from the seed with `generate`), set the clock there, bless the required number of distinct living residents; assert one `GoalCompleted` in history with the right words, all faith raised, and no consequence group contains tag 23.
- [ ] **Step 3:** Write `cure_goal_needs_bless_cure`: curse then bless the same resident → kind 3 done; bless a healthy resident → not done.
- [ ] **Step 4:** Write `storm_and_gathering_goals_complete` from fixed seeds (gather at 21:00 at the rowhouse; storm across the 08:00 departures), asserting progress from `JoinedGathering` and `StormKeptInside`.
- [ ] **Step 5:** Write `midnight_regenerates_once_and_counts_tick_for_new_day` (Review Focus 1).
- [ ] **Step 6:** Write `god_replays_same_and_separate_process` following `tests/replay.rs`.
- [ ] **Step 7:** Run `cd core && cargo test -p ws-sim --test slice_god`. Expected: FAIL.
- [ ] **Step 8:** Implement.
- [ ] **Step 9:** Run `cd core && cargo test --workspace --locked`. Expected: PASS with every pre-existing test unchanged.
- [ ] **Step 10:** Commit `feat(sim): faith and daily goals in the slice (#127)`.

### Task 4: Save format 6 (ws-persist)

**Files:**
- Modify: `core/crates/ws-persist/src/header.rs` (`FORMAT_VERSION = 6`), `src/store.rs` (`TABLES_V6_SLICE` = V5 plus `slice_faith`, `slice_goals`; schema; reader for 4/5/6), `src/codec.rs` (`put/get_slice_goals`; payload codec for tag 23), `core/crates/ws-sim/src/slice/restore.rs` (`SliceParts.god: Option<god::God>`; `None` → faith 0 and generated goals for the restored day)
- Test: `core/crates/ws-persist/tests/slice_roundtrip.rs` (append)

**Interfaces:**
- `slice_faith (resident_id INTEGER PRIMARY KEY, faith INTEGER NOT NULL)`, one row per retained resident, ascending.
- `slice_goals (id INTEGER PRIMARY KEY CHECK (id = 0), day INTEGER NOT NULL, data BLOB NOT NULL)`; blob: `len u8`, then per goal `kind u8, target u8, progress u8, done u8`, then `blessed_len u8`, then `blessed_len × u64 LE`. Validate ranges on read (kind 1..=4, done 0/1, progress ≤ 255, len ≤ 3, blessed_len ≤ 3) through `god::Goals::from_parts`.

- [ ] **Step 1:** Write `format6_round_trips_partial_goal_and_faith` (Review Focus 2).
- [ ] **Step 2:** Write `format5_save_loads_with_fresh_goals` (Review Focus 3), using `save_slice_with_version(..., 5)`.
- [ ] **Step 3:** Extend `slice_payload_codec_round_trips_every_slice_tag` to tag 23.
- [ ] **Step 4:** Write `rejects_corrupt_goal_blob` (kind 0, len 4, done 2).
- [ ] **Step 5:** Run `cd core && cargo test -p ws-persist`. Expected: FAIL.
- [ ] **Step 6:** Implement.
- [ ] **Step 7:** Run again. Expected: PASS. Commit `feat(persist): save format 6 for faith and goals (#127)`.

### Task 5: `ws_slice_god` and ABI 10 (ws-ffi)

**Files:**
- Modify: `core/crates/ws-ffi/src/lib.rs` (`ABI_VERSION = 10`, re-export), `src/slice_bridge.rs` (export next to `ws_slice_last_root`), `include/ws_ffi.h` (struct and prototype with doc comments)
- Create: `core/crates/ws-ffi/tests/abi-v10-smoke.c`; regenerate fixtures with `tests/generate-slice-fixtures.py` into a v10 set, keeping v9
- Test: `core/crates/ws-ffi/src/slice_bridge/tests.rs`

**Interfaces:**
- `#[repr(C)] pub struct WsSliceGoal { pub kind: u32, pub target: u32, pub progress: u32, pub done: u32 }`
- `#[repr(C)] pub struct WsSliceFaith { pub id: u64, pub faith: i32, pub reserved: u32 }`
- `#[repr(C)] pub struct WsSliceGod { pub struct_size: u32, pub reserved: u32, pub day: i64, pub block_faith: i32, pub goal_count: u32, pub goals: [WsSliceGoal; 3], pub resident_count: u32, pub reserved2: u32, pub residents: [WsSliceFaith; 30] }` — `size_of == 560` asserted at compile time.
- `pub unsafe extern "C" fn ws_slice_god(handle: *mut WsSliceHandle, output: *mut WsSliceGod) -> WsStatus`: null → `INVALID_ARGUMENT`; `struct_size != 560` → `VERSION_MISMATCH`; poisoned → `POISONED`; fills under the same lock and panic guard as `ws_slice_last_root`; unused rows zero.

- [ ] **Step 1:** Write `abi9_config_is_refused`.
- [ ] **Step 2:** Write `god_struct_reports_goals_faith_and_zeroes_unused`: after two blesses, `block_faith` and the two residents' rows match `SliceSimulation::god()`; rows beyond `resident_count` and goals beyond `goal_count` are zero.
- [ ] **Step 3:** Write `god_rejects_wrong_size_and_null`.
- [ ] **Step 4:** Run `cd core && cargo test -p ws-ffi`. Expected: FAIL.
- [ ] **Step 5:** Implement; regenerate fixtures; add the v10 smoke test (calls `ws_slice_god` and checks `struct_size` round-trip); run `sh scripts/check-ffi-header.sh`.
- [ ] **Step 6:** Run `cd core && cargo fmt --all --check && cargo clippy --workspace --all-targets --locked -- -D warnings && cargo test --workspace --locked && python3 ../scripts/check_core_deps.py`. Expected: all clean.
- [ ] **Step 7:** Commit `feat(ffi): ws_slice_god and ABI 10 (#127)`.

### Task 6: Unity bridge

**Files:**
- Modify: `apps/unity/Assets/WorldSim/Bridge/NativeSlice.cs` (ABI 10; P/Invoke `ws_slice_god`), `Rendering/SliceHost.cs` (`God()` pass-through), `Rendering/SliceDemo.cs` (`public SliceGod God()` throwing when no host)
- Create: `apps/unity/Assets/WorldSim/Bridge/SliceGod.cs` (+ `.meta`)
- Test: `apps/unity/Assets/WorldSim/Tests/EditMode/SliceBridgeTests.cs`

**Interfaces:**
- `public struct SliceGoal { public uint Kind, Target, Progress; public bool Done; }`
- `public sealed class SliceGod { public long Day; public int BlockFaith; public SliceGoal[] Goals; public (ulong Id,int Faith)[] Faith; public int FaithOf(ulong id) /* 0 if absent */; }`
- `NativeSlice.God() : SliceGod` validating: `struct_size == 560`, `goal_count ≤ 3`, kinds 1..4, progress ≤ target unless done, `resident_count ≤ 30`, ascending IDs, faith in −100..100, `block_faith` equals the truncated mean, unused rows zero; throws `InvalidOperationException` otherwise.

- [ ] **Step 1:** Rebuild the native library: `sh scripts/build-native-macos.sh`.
- [ ] **Step 2:** Write `GodReadsGoalsAndFaithAfterBless` (bless two residents through `NativeSlice`, read `God()`, assert their faith 15 and `BlockFaith == 1`).
- [ ] **Step 3:** Write `GodValidatorRejectsCorruptRows` on a crafted byte struct (unsorted IDs, faith 101, wrong mean).
- [ ] **Step 4:** Run EditMode (command in `apps/unity/README.md`). Expected: new tests FAIL.
- [ ] **Step 5:** Implement. Run again. Expected: all pass.
- [ ] **Step 6:** Commit `feat(unity): bridge for faith and goals (#127)`.

### Task 7: HUD faith meter, goals, card and feed

**Files:**
- Modify: `apps/unity/Assets/WorldSim/UI/GameHud.cs` (meter and goal list in the controls box; card faith line; poll `demo.God()` at most once a second; feed line when a goal turns done), `UI/HudText.cs`, `UI/README.md`
- Test: `apps/unity/Assets/WorldSim/Tests/EditMode/HudTextTests.cs`

Copy (fixed here so tests pin it):

| Item | Text |
|---|---|
| Meter | `Faith +12` / `Faith 0` / `Faith -7` |
| Kind 1 | `Bring {N} people to a gathering` |
| Kind 2 | `Bless {N} different people` |
| Kind 3 | `Cure someone with a blessing` |
| Kind 4 | `Keep {N} people inside during a storm` |
| Progress | `{goal} — {p}/{N}`; done: `Done: {goal}` |
| Card | `Faith: devoted` (≥ 40), `trusting` (≥ 10), `unsure` (> −10), `wary` (> −40), `fearful` |
| Feed | `Goal complete: {goal}` |

- [ ] **Step 1:** Write `GoalAndFaithTextIsExact` for every row above, plus N = 1 (a capped target): `Bring 1 person to a gathering`, `Bless 1 person`, `Keep 1 person inside during a storm`.
- [ ] **Step 2:** Write `FaithWordBoundaries` at 40, 39, 10, 9, −9, −10, −39, −40.
- [ ] **Step 3:** Write scene test `BlessUpdatesMeterAndCard`: bless a tapped resident through the HUD; within 2 s real time the card shows `Faith: trusting` (+15) and the meter text equals `HudText.Faith(demo.God().BlockFaith)` (one bless across 30 residents truncates to `Faith 0`).
- [ ] **Step 4:** Run, implement, run again (EditMode). Expected: FAIL, then PASS. Run `python3 scripts/check_unity_project.py`.
- [ ] **Step 5:** Commit `feat(ui): faith meter, daily goals and card faith (#127)`.

### Task 8: Docs, full checks and PR

**Files:**
- Modify: `docs/adr/0039-faith-and-daily-goals.md` (§4 storage sentence per D1, marked as an amendment), `docs/architecture/13-god-interventions.md`, `docs/architecture/CHANGELOG.md`, READMEs of `ws-events`, `ws-sim`, `ws-persist`, `ws-ffi` (new state, event and invariants), `docs/process/current-workstream.md`

- [ ] **Step 1:** Update the docs.
- [ ] **Step 2:** Run every check in `docs/process/ci.md`, `sh scripts/verify-local-apple-silicon.sh`, then Unity EditMode. Expected: all pass.
- [ ] **Step 3:** Push; open PR "GP-004: faith and daily goals (#127)" with D1 under "Decisions".
- [ ] **Step 4:** Fresh-context final review; fix; latest-head green CI; merge (Noah's standing order).
