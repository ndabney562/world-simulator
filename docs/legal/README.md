# Distribution notices

Noah approved MIT for his original code on 2026-10-28, recorded on #112. [LICENSE](../../LICENSE) covers that code; third-party software and data retain their own terms.

The desktop build collects local Rust crate/package notice texts, the pinned Rust standard-library copyright inventory, Unity package notices and the registered NYC attribution into the export. Some editor/build-only packages are included conservatively; this is not a minimal runtime dependency inventory.

Unity 6000.3.26f1 Player WebGL/IL2CPP third-party notices (removed in ADR 0044 (removal amendment), see git history) are copied unchanged from the [version-specific release page](https://unity.com/releases/editor/whats-new/6000.3.26f1), Player-Windows-WebGL-IL2CPP link. Its cover identifies version 6000.3.26f1 / commit de8167e7440c. The build includes the PDF as `UNITY_PLAYER_NOTICES.pdf`.

Checked 2026-10-28: [Unity's current Editor terms](https://unity.com/legal/editor-terms-of-service/software) permit Unity 6 runtime distribution subject to eligibility and compliance; the free Personal tier has a $200,000 trailing-12-month Total Finances threshold. This is a developer eligibility condition, not a fee charged to friends. Noah must confirm his applicable tier before publication. No new terms are accepted, subscription purchased or account changed by this work.

Release review must check attribution visibility, any packages without collected license text, original-code authorship, and the version-specific engine notices. A collection script does not certify legal compliance. Native iPhone distribution and device gates remain separate.

The web prototype's Earth, planet and sky textures are CC BY 4.0 from Solar System Scope: see [third-party-textures](third-party-textures.md).

## Data: world coasts (Godot slice)

The Godot slice's coastlines (`apps/godot/data/land.json`) are derived from [Natural Earth](https://www.naturalearthdata.com/) 1:10m land and lake polygons, which are in the public domain ([terms of use](https://www.naturalearthdata.com/about/terms-of-use/)). No attribution is required; the source is named in `scripts/build_godot_land.py` and the Godot README.

## Data: world places (ADR 0050)

The planet board (`data/places/places.tsv`) is derived from [Natural Earth](https://www.naturalearthdata.com/) populated places and admin-0 countries, which are in the public domain ([terms of use](https://www.naturalearthdata.com/about/terms-of-use/)). No attribution is required; the source is credited in [data/places/README.md](../../data/places/README.md).
