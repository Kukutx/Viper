---
name: career-surfaces
description: Keep career facts consistent across resume, LinkedIn, GitHub profile and website, each with its own audience and source. Use when a job title, date or project changes, not a resume alone.
license: MIT
---

# Career Surfaces

## Scope

Use for any change to a person's public career surfaces: usually a resume, LinkedIn, a GitHub profile and a personal website. Each surface has its own audience, language and source of truth; they refer to each other but never share one text. The facts, settled choices and per-surface rules live in configuration the user supplies, and that configuration wins over the general rules below. Writing a resume on its own stays with `writing/resume-writing`.

## Facts

- Facts come only from the user's repositories, resume, own profile text or their words. Read the material before asking anything it can answer. Job facts the user states are taken as given.
- Facts are never invented, inflated, deleted or merged, and content nobody asked for is not added. Reviewer or "best practice" advice does not override the user's wording or reference layout.
- When two surfaces disagree on a fact (a title, a date range), ask which is right; the more recent or more official-looking one is not assumed to be.
- Assets the user chose (images, music, reference-site details) are theirs to use.
- Private planning notes found in their folders never reach any surface.

## When a fact changes

One change reaches every surface that states it, each through its own rules, but only the surfaces the user asks for:

1. Confirm the fact from the user's material (repository, store listing, their words).
2. Resume: edit its source of truth, build, archive (follow the resume repository's own skill when it has one).
3. Website: content file and project media.
4. GitHub: the repository's README and description, then the profile README when it names it.
5. LinkedIn: draft the text for the user to paste.

Finish with a consistency pass: titles, dates, company and product names read the same everywhere. Report differences; change only what the user approves.

## Writing copy

- "Change the content" means the person's own content (intro, story, timeline, project texts). Template copy, template code and other surfaces stay untouched unless the user names them.
- Change only what was asked, and keep sentences that already work. When asked to improve, improve; falling back to the old text is not an improvement.
- Background the user mentions is context for tone, not a theme; a personal detail appears on the page only when they ask for it.
- **Lasting wording.** Dated past facts are fine. Present status belongs in a badge, a "Present" range or a store link; intro, story and timeline sentences use wording that stays true later. Existing present-status text is left alone unless the user raises it. Things that may disappear (specific repositories, side projects, internal tools) are described generically or left out. What the person built is in the past tense, so the sentence survives a sale, rename or rewrite.
- **Tone**: plain, calm and specific, with short sentences, concrete nouns and at most one reflective line per paragraph. No idioms or slang that translate badly, no drama, no self-praise. When the user reads the surface through a translation, check each sentence as translated.
- Reference sites inform structure and feel only; their wording, milestones and anecdotes are not copied.

Before showing anything, reread every new sentence against these rules, then show each change as original → new in plain words (with a gloss in the user's language when they read the surface's language with effort), marking which lines are yours.

## Per surface

- **Resume**: one source file, one build pipeline; generated outputs are never hand-edited. Touched only when the user names it; a website wording change does not extend to the resume.
- **LinkedIn**: About introduces a person, not a CV. No automation of any kind (scraping, cookie tools, third-party LinkedIn integrations): LinkedIn's help center keeps a list of prohibited software and extensions, and automated access puts the account at risk. Work from pasted text or the user's data export and draft section by section. Fill fields in a browser only when asked, and press Save only with the user's OK for that edit.
- **GitHub**: developers are the audience; concrete, short, in the user's tone, no recruiter phrasing. Repository descriptions use the product names used elsewhere.
- **Website**: ship through the site repository's own release process. Check motion and layout in a real browser over time and at several widths, not from static screenshots alone.

## Working style

- What the user describes is built as described: "click X to do Y" means X does Y, with no new buttons, labels or controls. Anything visible they did not name is a proposal, raised before it is built.
- Before anything ships, list every visible change and mark the ones nobody asked for.
- When asked to rewrite, rewrite everything affected, not a patch. The user's explicit choices are not rolled back.
- When a real decision is the user's, give one recommendation and ask once.
- Nothing is committed, pushed, published or saved to the user's accounts without their OK in the current conversation. Once they approve a release, carry it through to the live result.
