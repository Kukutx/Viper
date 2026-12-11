# Style Lock and Image Prompts

Read before writing picture specs or image-generation prompts. Product identity follows the uploaded photos (entrypoint); this file owns how the look is locked and how prompts are written.

## Style Lock

Lock the look before writing details; every image in one set shares it:

- **Product identity**: packaging text, logo, colors, proportions, structure, material, key details that must not change.
- **Composition**: subject share, angle, whitespace, eye flow, whether people or props are allowed.
- **Color, light, type**: main/support/accent colors; natural, studio, hard or soft light; title/number/body hierarchy, mobile-first legibility.
- **Background and scene**: plain, studio, real scene, brand mood.
- **Reference fidelity**: with a reference image, list what must stay and what may change.
- **Negative constraints**: no added logos, accessories, textures, people, structures, efficacy symbols or invented details.

## Prompts

- **Image prompt**: self-contained — product structure/material, light, composition, whitespace, Style Lock, reference constraints, text rendering. No "same as above"; each prompt must work pasted alone into a fresh session.
- **Negative prompt**: no packaging distortion, logo errors, garbled text, added structures, malformed hands/bodies, style drift.

## Text rendering

Each card states one of two modes; the first is the default.

- **Blank layout (default)**: the prompt reserves a clean text area; copy is overlaid later by a designer or layout tool. Original packaging text and logos stay faithful; if fidelity fails, composite the original product photo.
- **Model-rendered text (exception)**: only when the user asks for it and the text is very short (≤8 Chinese characters or ≤6 English words, one title). The prompt quotes the exact string, language, font style, position and hierarchy. After generation, verify every character; any error, omission or garbled text fails and falls back to blank layout with later overlay.
