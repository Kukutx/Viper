---
name: art-animation
description: Animate art with code for an explainer or art-history film, with one locked style, narration grammar, shot list and camera rules. Use when frames must move, not for a script-only package.
license: MIT. LICENSE.txt has the upstream notices
---

# Art Animation

## Use

The picture itself must move: an art-history or explainer video rendered in a recognisable art style, a narration-driven animation built from a voiceover script, a breakdown and code recreation of an existing animation, or a scene that passes through several art styles.

A script package with no rendered film, or a sourced knowledge short whose look is secondary, belongs to `creative/knowledge-video`. A marketing video belongs to `creative/promo-video`. A still image or a prompt for one belongs to `creative/image-prompt-director`.

Write the script and on-screen text in the user's language.

## First decision: lock the look before a single frame

One film, one art style, one colour palette, from the first frame to the last. A clean, slightly slideshow-like film beats a collage that changes style every shot.

- **Style** in one sentence, used for the whole film.
- **Palette** of three to six colours from one set; no blue-purple gradients, deep-purple starfields or neon violet light unless the user explicitly asks for them.
- **Characters.** Either AI-generated frames that pass a quality check, or hands and backs of heads only. Generic code-drawn cartoon people and faces on objects (a coin, a ball, an ion) read as cheap and are not used; a flat-cartoon style may use original semantic SVG characters when that style is explicitly chosen.
- **Real material first.** Screenshots, photos, footage and source documents go full-frame; code explains, labels and moves the camera. Only a section with genuinely no material is drawn entirely in code or AI-generated.
- **Three directions first.** A new character interpretation or style direction is shown as three options with different compositions, not three recolourings, and the user picks before production.
- **A deliberate pass through styles** ("one scene in many styles", "one character walking through painting after painting") is a long scroll: one segment per world, the character walking left to right, the style changing at each boundary, the crossing itself made into the character's action. Style changes for decoration are not.

## Shot list

Write the shot list before building, one row per shot:

| Time | What is on screen (nouns) | What it does (verbs) | Camera | On-screen text (8 words or fewer) | How it is made |
| --- | --- | --- | --- | --- | --- |

- The first three seconds are a concrete small scene (a pair of hands, one object doing one relevant thing), not a title card.
- One concrete example runs through the whole film.
- One shot lasts 2–6 seconds; a single parameterised segment holds at most 8 seconds, longer is split.
- Text-led shots are at most 30% of the film.
- Adjacent shots change composition, never the art style.
- Every row names a concrete object and its action. A row with no object is not built yet.

## Camera

The camera is punctuation, not decoration for every line. Before moving it, answer three questions: what should the viewer look at now, is this a transition or an accent, and what did the previous shot do.

- **If it is already readable, do not move.** When the picture itself moves (a line being drawn, a curve growing, footage playing) or the viewer is reading text, hold still. Long still stretches in an explainer are correct, not a fault.
- **Transitions are slow, accents are fast.** Slow push to guide the eye to a detail, lateral move to walk between things, pull back to show the whole or close a section. Fast push, smash-in and whip are accents, reserved for reveals, reversals, key numbers and jokes, and countable in one film.
- **Come back out.** After pushing in, pull out, move sideways, or cut to a different framing. Never push in three shots in a row.
- **One rhythm per film is a failure.** The same slow push every shot reads as slides; a fast push every shot reads as frantic. The camera follows the section's mood: steady for plain exposition, faster at turns and climaxes.
- **Still does not mean empty.** A rejected cut was described as "background too plain, nothing to watch". Something must always be happening: an object moving, material moving, something new being revealed, the camera guiding the eye.
- **Art-style footage is always alive.** One main action per scene plus two repeating motifs, camera allowed to drift slowly. A film that is only still images with transitions between them is not a finished film.

## Narration grammar and style study

Pick the narration grammar by what must be explained, not by what looks impressive; at most two segment grammars per film, all on the same theme and palette. Read [references/grammars-and-styles.md](references/grammars-and-styles.md) when choosing a grammar or building an art style that is new to the film.

## Delivery checklist

1. **Shot list written and locked** against the look and list rules above.
2. **Stills check** — pull frames at two or three timestamps per shot and lay them in a row against the shot list. Any frame that looks borrowed from another film is remade in the film's style.
3. **Normal-speed watch** — watch the whole film at normal speed. Camera smoothness cannot be judged from stills.
4. **Six failure modes, checked before delivery:**
   - Slide-deck film: fixed header, page numbers, bullet points fading in, the same camera move every shot, ending on a centred quote card.
   - Copied demo: composition, character or material lifted from a demo film or sample.
   - No concrete object: an abstract concept rendered only as words and icons.
   - Dead background: large flat colour or starfield that never changes, the subject absent from the frame.
   - Real material redrawn in code instead of shown full-frame.
   - Obvious AI look: blue-purple gradients, a style collage, code-drawn cartoon people, faces on objects.
5. **Independent review** — someone who did not make the film watches only the finished film and writes the problems down before delivery.
6. **Determinism** — every random value uses a seed, so the same moment renders identically twice.

A film is finished only when every step above is done; until then it is delivered as a draft with the missing steps named.
