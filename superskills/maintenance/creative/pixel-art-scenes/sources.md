# Pixel Art Scenes sources

Maintenance-only.

| Source | Canonical URL | Used for | Last reviewed |
| --- | --- | --- | --- |
| xikhar/pixelcore 0.3.0 (commit 8c77ab4) | https://github.com/xikhar/pixelcore | the plan row per visible thing, light kept out of the base colour, ramps, value planes, cluster and stipple limits, the look rounds, motion laws and the seam verdict | 2026-12 |
| Kukutx/github-profile-forge, `src/renderers/loop.ts` | https://github.com/Kukutx/github-profile-forge | the dissolve that closes the loop of a simulation; measured there on two scenes: the seam fell from 3.0 and 6.7 times the mean step to 1.2 and 1.5 times | 2026-12 |

Upstream license (applies to the adapted portions): MIT. The full notice ships in the Skill's `LICENSE.txt`, which is the only copy.

Not included: the WebGL2 engine, its scripts, its budget clock and handover gates (tooling of that harness), the character rigs (owned by the sprite and Godot Skills), and the gallery. The engine stays an option for a browser scene that needs live lighting; it is not a dependency of this Skill.

The limits in "Measured checks" are the upstream author's measurements on their own frames, not a study: treat them as places to look.

## Comparison with a no-Skill baseline (2026-12-22)

One Sonnet run per arm, same prompt and round limit; numbers are measured on the first frame of the delivered GIF. This is a small sample, not a replay of the authored case, and says nothing about triggering.

| Scene (320x180, 30 frames) | Skill | Colours | Checker dither | Lone pixels on flat | Seam |
| --- | --- | --- | --- | --- | --- |
| noodle shop, rainy night | without | 233 | 8.49 % | 0.65 % | passes |
| noodle shop, rainy night | with | 66 | 1.10 % | 0.04 % | passes |
| seaside station, summer | without | 114 | 1.47 % | 0.05 % | passes |
| seaside station, summer | with | 71 | 0.21 % | 0.00 % | passes |

- The Skill changes the drawing: a smaller palette, cleaner clusters, and near, middle and far planes. The baseline night scene has the richer lamp light.
- The Skill does not change the loop: the baseline closed both periodic loops. Asked how to loop a simulation, it also gave a sound answer (cut between two moments that are nearly alike), which the reference now puts before the dissolve.
- Both pictures drawn with the Skill had a sky region of 10 to 12 %, without harm, so that limit was widened for sky and water.
