---
name: xtool-f1-engraving
description: xTool F1 laser engraving artwork with material-aware detail, laser choice, vector vs raster, layer plan and test grid. Use for engraving or cutting files, not general illustration prompts.
license: MIT
---

# xTool F1 Engraving

## Goal

Produce artwork that survives real engraving on the user's object, not a generic illustration.

A general illustration or marketing image with no engraving step belongs to `creative/image-prompt-director`. Another laser machine gets the same material and artwork rules, with work area and laser types taken from that machine's own spec.

## Machine facts that change the design

Read on xTool's product pages (2026-12); check the page for the user's exact model when a limit decides the job.

| Model | Lasers | Standard work area |
| --- | --- | --- |
| F1 | 10 W 455 nm blue diode and 2 W 1064 nm infrared, one at a time | 115 × 115 mm (115 × 400 mm with the slide extension), 113 mm max height |
| F1 Ultra | 20 W diode and 20 W fiber | 220 × 220 mm |

- **Pick the laser by material.** On the F1 the infrared laser marks metals and plastics; the diode engraves wood, leather, coated or painted metal, dark glass, stone and ceramic.
- **Cutting on the F1 is thin stock only**: the diode cuts about 3 mm basswood, black acrylic up to about 5 mm, leather and card; xTool lists only dark, opaque acrylic for the diode, and the F1 does not cut metal. Anything outside that is engraved, not cut, unless the user's model is verified to cut it.
- The usable area on a real object is smaller than the work area: curvature, fixture and focus decide it, so frame on the object instead of assuming a universal margin.
- Settings come from the material library in xTool's software (xTool Studio replaced XCS as the maintained app in 2025) and a test on the same material.

## Inputs that decide the result

Read them from the conversation first; ask only for what is missing and cannot be inferred:

```text
model and laser module
material and coating
object shape and usable area
engrave / mark / cut intent
final physical size
text or QR readability needs
```

## Material safety

PVC and other chlorine-containing vinyl, polycarbonate, and leather or foam of unknown composition stay out of the laser: they release toxic fumes or damage the machine (xTool's material guidance). An unidentified material is treated the same way until its composition or safety sheet is known. Give no absolute power, speed or frequency as the setting for a job; give the preset to start from and a test grid with ranges, because the right values depend on the exact laser, material, finish, focus and fixture.

## Artwork rules

- Detail follows the material's actual response. Small formats want bold silhouettes, clear line art and readable filled regions.
- Strong contrast and clear negative space; no gradients or soft shadows unless the process reproduces them (photo or dither work on a tested material).
- There is no universal minimum line width or text height; the threshold comes from the test, and important text and strokes stay comfortably above it.
- Cut work: closed, unambiguous contours, no fragile bridges or tiny isolated islands.
- Each layer names its process (engrave, fill, mark, cut); colour is never the only process indicator.
- Production text is outlined; QR and barcodes are scanned after engraving at final size.
- Large fills are weighed against heat, time and the material's response.

## Vector vs raster

Vector for logos, type, line art, borders, geometry and every cut path. Raster for photos, dither, halftone and tonal artwork. Auto-tracing a complex raster into thousands of nodes is done only when it improves the result.

## Workflow

1. Simplify the composition for its physical size on the object.
2. Separate layers: primary engraving or marking, optional secondary detail, cut only when the model and material support it.
3. Prepare vector or raster artwork with one process per layer.
4. Frame and preview on the real object.
5. Run a test grid on the same material, or a spare of the same object, before the final piece.
6. When detail fails, change the artwork before raising complexity elsewhere.

## Output

1. **Object, material, usable area, laser**
2. **Concept and composition**
3. **Layer plan** with the process of each layer
4. **Vector or raster direction**
5. **Prompt**, when an image generator helps make the source art
6. **Test plan and final checks**

## Completion checks

- A generated image is source art, not an engraving-ready file; the deliverable is the prepared vector or raster with layers.
- Physical-size readability, framed fit, hidden or duplicate paths, open cut contours, and raster threshold or dither are checked.
- When a failure would waste the object, the plan includes the test before the final run.
