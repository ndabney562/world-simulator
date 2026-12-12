# Handoff

- **Goal:** A playable god simulator with a fun interface ([#122](https://github.com/ndabney562/world-simulator/issues/122)). Assistants open issues, implement, review and merge under the [standing delegation](docs/process/human-approval-gates.md#standing-delegation-2026-10-29).
- **Done:** 2026-12-12: Shipped all 4 post-ADR-0041 polish/expansion items across PRs #193 and #194:
  - 8 playable global cities (`us-nyc-bay-ridge`, `jp-tokyo-shibuya`, `gb-london-soho`, `fr-paris`, `br-sao-paulo`, `eg-cairo`, `in-mumbai`, `au-sydney`) with dynamic `EnterFocusedCity()` routing (`#193`).
  - Floating city/planet world-space labels, progression milestone toast (`+/-25`, `+/-50`, goal completion), 12 moving perimeter vehicles, 28 rooftop units, night-time warm window emission, and procedural looping city/storm/space ambient audio (`#194`).
  - Rebuilt & published WebGL to `gh-pages` (`b454f0e`) with 0 console errors; built iOS `libws_ffi.a` and exported `apps/unity/Builds/iOS-RealBlock/Unity-iPhone.xcodeproj`; closed legacy issue `#13`.
- **In progress:** none.
- **Next step (exact):** Open `apps/unity/Builds/iOS-RealBlock/Unity-iPhone.xcodeproj` in Xcode to sign/upload to TestFlight or run on iPhone 16 Pro, and playtest live WebGL at https://ndabney562.github.io/world-simulator/.
- **Blockers:** none.
- **Last test result:** `sh scripts/build-native-macos.sh`, `sh scripts/build-native-ios.sh`, `cargo test --locked`, 103/103 Unity EditMode tests, `check_unity_project.py`, `check_docs.py`, 72/72 Python tests, 4/4 web tests passed, live WebGL Playwright 0 errors (2026-12-12).
- **Last commit hash:** ed1aa58 (before docs handoff update).
- **Model + timestamp:** Antigravity (Gemini 4 Neon Medium), 2026-12-12.
