# ADR 0053 — Godot front end: one deep slice

- Status: Accepted
- Date: 2026-12-20

## Context

Noah rated World Simulator 2/10 on 2026-12-20. The web front end (ADR 0044, reaffirmed 2026-12-13
and in ADR 0051) spread effort across 62 orders of magnitude and many verbs, and no single scale
reached the quality he asked for. On 2026-12-20 he said yes to Asks #11: rebuild the front end in
Godot 4 with Blender assets as one deep slice, keep the Rust simulation in `core/`, pause web work,
and add nothing until he rates the slice 8/10 on his iPhone 16 Pro.

## Decision

- The front end for new work is `apps/godot/` (Godot 4.8, Mobile renderer). This reverses the
  2026-12-13 decision to stay web-only and the ADR 0051 removal of the Godot experiment.
- Scope is one slice: Planet, Street and Cell joined by one unbroken zoom (`L` from 7.6 to -6.0)
  around one focus point (the back of one person's hand on 72nd St, Bay Ridge), with one outbreak
  started by one user action and visible at every level.
- `core/` stays the authoritative simulation (ADR 0008 and the Rust guardrails are unchanged).
  The slice's outbreak is a presentation curve until the core is linked; linking is the next step
  after the gate, not part of this slice.
- `web/prototype/` is frozen: it stays published but gets no new features.
- The only quality gate is Noah's rating of the slice on his iPhone 16 Pro. Rendered frames and
  recordings are the evidence; test counts are not.

## Consequences

- AGENTS.md's "web front end owns rendering" guardrail is superseded for new work by this ADR.
- Nothing is added to the slice (new scales, verbs, cities) until Noah rates it 8/10.
- An iOS export and a core link (GDExtension or a coarse snapshot boundary, per the existing
  commands-in / snapshots-out rule) are follow-ups once the gate is passed.

## Amendment 2026-12-20: interventions are part of the slice

Noah rated the first slice recording 3/10 on 2026-12-20, naming four gaps: "scale is not fully
accounted for - detail is not good enough - movement isn't present - no interventions shows or
indicated". The slice's scope therefore includes two player interventions, a vaccine and masks with
distancing, as on-screen toggles whose effect shows at every level. They are part of reaching the
gate, not additions after it. The rule that nothing else is added before 8/10 is unchanged.

Amended 2026-12-21: the bar is one small scene scored 9.5/10 by Noah before any level, place or character is added; it replaces the 8/10 above.
