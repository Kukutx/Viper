# Threejs Game Development sources

Maintenance-only.

## Upstream inspiration

- [majidmanzarpour/threejs-game-skills](https://github.com/majidmanzarpour/threejs-game-skills) (Majid Manzarpour), snapshot reviewed 2026-11-24, MIT.
  - Adapted and condensed: the scope bar (small arcade vs premium), the design-brief-first workflow, gameplay systems, graphics authorship and render budget, UI, audio, debugging, and release QA with the premium scorecard.
  - Not included: the 9 per-skill files kept separate upstream, the scaffolding and canvas-inspection scripts, and the asset-generation credential probe. Reasons: the 9 skills were folded into one Skill by design; scripts are host tooling.

Upstream license (applies to the adapted portions): MIT; see the upstream repository for the full license text.

## Source register

| Source | Canonical URL | Used for | Last reviewed |
| --- | --- | --- | --- |
| majidmanzarpour/threejs-game-skills | https://github.com/majidmanzarpour/threejs-game-skills | upstream scope; MIT licence; the premium scorecard lives in its `threejs-aaa-graphics-builder` skill with calibration screenshots | 2026-12 |

## Not verified

- The upstream premium scorecard's ten categories and thresholds (the Skill used to quote "no category below 2, average at least 2.3" without naming the categories). The 2026-12 review could not open the upstream rubric file, so the Skill now uses a check derived from its own Graphics section instead of the unnamed scorecard. Re-open `skills/threejs-aaa-graphics-builder/` upstream before restoring a numeric scorecard, and copy the category names with it.
