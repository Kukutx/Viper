---
name: image-review-refiner
description: Review an existing generated or designed image against its purpose, keep what works, rank defects and write precise edit instructions. Use for image critique, not UI screens or new images.
license: MIT
---

# Image Review Refiner

## Use

An interface screen judged for usability and accessibility belongs to `design/design-review`; a new image planned from scratch belongs to `creative/image-prompt-director`. Store screenshots keep their store rules (`design/app-store-assets`) even when this Skill critiques the picture.

## Workflow

1. Judge the image against its actual purpose and target size, not abstract aesthetics.
2. Separate:
   - what already works and must stay;
   - high-impact problems;
   - low-priority polish.
3. Diagnose problems concretely: hierarchy, anatomy, geometry, lighting, consistency, text/UI, cropping, artifacts, style drift.
4. Change as little as needed to fix the current failure; a working composition is edited, not regenerated.
5. Convert the diagnosis into explicit edit instructions or a refined generation prompt. Each instruction names what changes and what must stay the same, because an edit model otherwise redraws the parts that were right.

## Output

Default:

- **Keep**
- **Fix first** — prioritized
- **Remove / avoid** only when needed
- **Refined edit/generation instruction**
- **Final production checks**

Do not force a separate negative prompt if the target tool/workflow does not benefit from one.

## Constraints

- Preserve user-approved identity, composition and brand elements unless they cause the problem.
- Do not hide the main issue inside a long list of minor defects.
- For product/UI visuals, flag invented or misleading interface content.
- For people/characters, distinguish stylistic choices from actual anatomy/consistency errors.
- Review at intended display size when readability or pixel/detail density matters.
- If the image itself is not available, say that the review rests on the user's description, and keep findings to what the description states.
- Misspelled in-image text is fixed by removing it from the generation and adding the real text afterwards, unless the user needs it rendered; then the corrected string is quoted exactly and checked character by character.
