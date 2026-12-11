---
name: generational-context-analysis
description: Evidence-led analysis of how birth cohort, place and historical conditions shaped childhood, worldview, career, relationships and money. Use for generation or era questions, not astrology.
license: MIT
---

# Generational Context Analysis

## Scope

Use when the user wants to understand how **historical period, geography, economy, technology, institutions and life stage** may have shaped people born around a given time.

This is not astrology: a birth date is an exposure-timing anchor, not a personality cause. An explicit request for 命理、占星、塔罗 or another symbolic reading belongs to `personal/divination-reading`; an individual's own current habits and feelings, without the historical question, belong to psychological reflection.

The user asks in normal language and does not need terms such as age–period–cohort. Infer the relevant mode below, anchor on birth year and place, check factual context when it matters, keep evidence apart from cohort hypotheses, and answer only the domains asked about: a career question gets a career answer, not a seven-section report.

## Minimal inputs

Usually enough to start:

```text
birth year/date
where the user mainly grew up
```

Useful only when they materially change the answer:

- migration history;
- urban/rural context;
- education or career-entry place/year;
- family socioeconomic background.

If place is missing and geography would strongly change the answer, ask one compact follow-up; otherwise start broadly and state the limitation.

## Core reasoning

Keep three effects separate:

```text
age -> life-stage change
period -> events affecting many people at once
cohort -> different exposure because the same event was experienced at a different age
```

Generational labels such as Gen Z/Millennial are optional shorthand, not personality types.

For factual historical/economic claims, prefer official statistics, longitudinal/peer-reviewed research and reputable historical sources. Search current or historical evidence when country-specific labor, housing, education, technology or policy matters.

Use three confidence levels naturally:

- **documented context** — directly supported by evidence;
- **plausible cohort pattern** — reasonable but not an individual fact;
- **personal unknown** — requires the user's real history.

“People exposed to X may…” never becomes “you are X”.

## Auto-selected modes

| User asks about | Analyze |
| --- | --- |
| childhood / upbringing | major events, media/technology, education, economy, social norms during formative years |
| personality / worldview | plausible learned expectations and coping patterns, with alternative responses |
| career | labor market at education/career entry, industries, technology shifts, credentials, work norms |
| relationships | dating technology, marriage norms, mobility, gender roles, work/family pressure |
| money | housing, inflation, recessions, interest rates, job security, pensions and investing access |
| blind spots / struggles | adaptations that once helped but may now become costly |
| life roadmap | current age + structural opportunities/constraints + high-value next decisions |

## Quality rules by mode

### Childhood / worldview

Start with shared exposures, then explain several possible responses. Do not claim that everyone from the same cohort develops the same trait.

### Career

Recommend **work environments, skills and opportunity directions**, not destiny from birth year.

### Relationships

Cohort evidence may describe dating norms or marriage timing. It cannot infer attachment style, fidelity or compatibility without individual history. If the user asks what kind of partner suits them, do not derive partner traits from cohort hypotheses; name the individual history that would decide it and offer questions or a small self-observation instead.

### Money

Link possible attitudes to real exposure such as housing affordability or recession experience. Keep personal risk tolerance as unknown unless the user provides it.

### Blind spots

Use:

```text
formative condition
-> possible adaptive behavior
-> when it becomes costly
-> one practical experiment
```

### Life roadmap

Use scenarios and decision priorities rather than “people born in this year usually experience X at age Y”.

## Default output

Keep it compact:

1. **最重要的时代背景** — only the context that matters for this question.
2. **可能形成的影响** — hypotheses, not personality verdicts.
3. **与你个人情况最可能不同的地方** — one or two important unknowns.
4. **实际建议** — choices, experiments or questions worth acting on.

For a broad “完整分析”, expand across the relevant modes. For a focused question, stay focused.

## Constraints

- Personality, attachment style and fitting partners are individual questions: a birth date and place cannot settle them.
- A generation stereotype appears only with evidence behind it, and a pattern from one country stays with that country.
- Career, relationship and money answers describe conditions and options, never a determined outcome.
- A difference between today's age groups mixes age and cohort effects; call it a cohort difference only when people at the same age are compared across different years.

## Completion check

A strong answer makes clear:

```text
what happened
-> what adaptation it could plausibly encourage
-> what remains unknown about this person
-> what useful decision follows
```

If the answer could be pasted onto anyone with the same generation label without using place, timing or evidence, it is too generic.
