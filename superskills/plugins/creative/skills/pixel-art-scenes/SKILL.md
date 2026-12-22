---
name: pixel-art-scenes
description: Compose pixel-art scenes, stills and seamless loops with a plan, computed light, palette ramps and measured checks. Use to draw a whole pixel scene, not sprite sheets or game engine setup.
license: MIT. LICENSE.txt has the upstream notices
---

# Pixel Art Scenes

## Use

The deliverable is a picture made of pixels: a scene, a still, a looping background or GIF, a pixel title screen, drawn in code or painted in an editor. Any renderer will do (canvas, WebGL, a software rasterizer, an engine viewport).

Character frames, slicing and packing belong to `development/sprite-animation-pipeline`; import settings, cameras and runtime behaviour to the engine side (`development/godot-2d-game-development` for Godot).

## Plan before pixels

Write one row per visible thing. A cell that stays empty is the thing that will look flat, stamped or dead:

```text
PLANE | SHAPE | FORM (which way its faces turn) | MATERIAL (its ramp) | LIGHT (what lights it) | MOTION (what drives it)
```

Then read the plan once and ask whether it would fit any similar request. If it would, change the subject, the angle or the light until it fits only this one. Unasked defaults to replace: synthwave sunset, neon rain alley, glowing mushrooms, cosy cottage with fireflies, a hooded figure with a lantern, god rays and dust in every scene.

## Rules that decide whether it reads as pixel art

- **One pixel size.** Choose the internal resolution once, draw everything at it and show it at a whole-number scale. A scaled sprite beside native art, a rotated bitmap or text off the grid is the commonest giveaway of fake pixel art. Rotate by mapping each target pixel back to the source; mapping forward leaves a lattice of holes.
- **Light is planned or computed, never painted into the base colour.** Paint each surface at its unlit middle step; the light moves it along its ramp. One key direction holds for the whole scene, and every large mass shows a lit side and a shaded side.
- **Ramps, not gradients.** Each material has 4 to 10 steps, dark to light: darks lean cool and share one near-black, lights lean warm. Shade by whole steps. A colour the light creates (lamp on stone, haze over sky) gets its own ramp in the palette, or it snaps to an unrelated hue.
- **Three planes with gaps in value**: a dark near frame with some form in it, a middle plane that holds the detail and contrast, a far plane with fewer, closer tones. About 70 % of the frame stays calm and 30 % is busy; calm means two or three large soft shapes, not one empty fill.
- **Clusters, not speckle.** Marks are clumps and strokes of 2 px or more; a 1 px line survives only when it is connected. Per-pixel random noise on a surface, wide checker dither and an outline round every object are the usual mistakes. Stars, sparks and glints are the exception.
- **Nothing is stamped.** Vary the outline first, then the size; no two equal silhouettes in view, no row of equal shapes on one baseline.
- **Glow is rare and real.** An emissive accent also lights what stands around it.
- **Deterministic.** Same seed and time, same frame: seeded random numbers only, no wall clock. Stills, tests and loop checks depend on it.

## Order of work

```text
blockout in 3 or 4 values -> key light -> forms and materials -> fill, accents, haze -> motion -> finish
```

Add one light at a time and look after each. A round of looking is the whole frame at 1x beside its reference (or the plan) plus 4x crops of the busiest and the calmest place; write the three largest differences as `problem -> change`, fix those, look again. Stop when the differences left are smaller than a viewer will notice at the shown size.

Anything that moves, and any GIF, video or background that repeats: read [references/motion-and-loops.md](references/motion-and-loops.md).

## Measured checks

Numbers find where to look; the eye decides. A subject such as a glass roof or a starfield breaks them for a good reason, which is then stated.

| Check | Working limit |
| --- | --- |
| lone pixels on a flat field | under 0.15 % of the frame |
| checker-dither areas | under 0.25 % of the frame |
| colours in a full scene | 24 to 96, all from the ramps |
| largest single-colour region, plain page background left out | about 2.5 % of the frame; one band of open sky or water up to about 12 % |
| near-black pixels outside a night scene | close to none |

## Done when

- The final frame has been looked at in the delivered format, at the size it will be shown and at 4x, not only in the working view.
- Every row of the plan can be pointed at in the frame.
- A repeating clip has passed the seam check in the reference.
- Limits missed on purpose, and anything not looked at, are named with the reason.
