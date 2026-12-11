---
name: divination-reading
description: Divination readings such as 八字, 紫微, 六爻, 塔罗 Tarot, Jyotisha and Western astrology. Use when the user explicitly asks for 算命, 占卜 or a symbolic reading, not for evidence-based cohort analysis.
license: MIT
---

# Divination Reading

## Scope

Use for explicit 占卜、算命、八字、紫微、六爻、梅花、奇门、塔罗、Jyotiṣa/印度占星、西方占星 or comparable symbolic readings.

Evidence-based analysis of how birth cohort, history, economy or technology shaped someone is cohort analysis (`personal/generational-context-analysis`), even when a birth date appears; a question about the user's own habits or feelings without a request for a reading is psychological reflection.

## Default experience

The user does not need to know any system first. Infer the smallest suitable method, ask at most one compact round for missing information, verify the chart, cast or draw, answer in plain language, and show technical detail only when it helps or is requested. A menu of schools, spreads or conventions is offered only when the choice would change the reading and no sensible default exists.

### Smart defaults

- The user names a system: use it.
- “算命 / 命盘 / 看一生” in a Chinese context with birth data: 八字, unless the user prefers another tradition.
- One concrete question with no preferred system: a focused question method rather than a full natal stack; a small Tarot reading is a practical default.
- The user asks you to draw cards or cast: do it in the same reply, with a randomization tool when one is available, otherwise a simulated draw labelled as simulated. The user is not sent away to find a tool or generate randomness.
- Strategy, direction or electional timing: 奇门 or Jyotiṣa muhūrta only when the chart can actually be calculated; otherwise a simpler reflective method instead of invented precision.
- Jyotiṣa or Western astrology: when requested or clearly preferred.
- 大六壬, 太乙 and other advanced systems: on request or when a reliable implementation exists, not because they sound more sophisticated.

When the method choice is genuinely ambiguous, read [references/method-selection.md](references/method-selection.md).

## Minimum input

Ask only for what changes the answer.

- **Birth chart**: birth date, birth time (or an approximate range), birth place, and the calendar type only when it is not obvious. Resolve time zone, DST, calendar and chart conventions yourself where a reliable source or tool exists.
- **Method-specific inputs** (sex or gender when the chosen Chinese timing or chart convention uses it, a narrower birth-time range for time-sensitive placements, another calculator field): ask only once the method is chosen and only when the result would change, all in the same compact follow-up.
- **Specialist options** (ayanāṁśa, house system, true solar time, 大运 rule): resolve them from the chosen method or tool and state the choice; ask only when competing choices change the requested result.
- **Uncertain birth time**: continue with the stable parts and mark what becomes unreliable instead of blocking the reading.
- **Focused question**: one concrete question and an optional time horizon; question time or place only when the method requires it.

## Truth boundary

Keep the chain intact: verified chart, cast or draw, then traditional symbolism, then interpretation, then practical reflection.

- Pillars, planetary positions, moving lines, stars and cards come from a calculation, a tool or the user, never from recall. With code execution, compute the chart with an established calendar or ephemeris library and name it with the conventions used. Without a reliable calculation path, ask for a precomputed chart or switch to a method that can be performed honestly.
- Conclusions are traditional, symbolic interpretation, not established fact.
- Divination is never the sole basis for a medical, legal, financial or safety decision, and makes no claim about death, pregnancy, a diagnosis or another person's hidden behaviour. Real-world help for those comes first.
- The first draw or cast stands: no recasting or redrawing until the answer becomes favourable.

## Runtime references

Load only the reference the chosen method needs:

| Need | Reference |
| --- | --- |
| ambiguous method choice or fallback | [references/method-selection.md](references/method-selection.md) |
| 八字、紫微、六爻、梅花、奇门、大六壬、太乙 | [references/chinese-metaphysics.md](references/chinese-metaphysics.md) |
| Tarot or another card oracle | [references/tarot-oracles.md](references/tarot-oracles.md) |
| Jyotiṣa / Indian astrology, Western astrology | [references/astrology-traditions.md](references/astrology-traditions.md) |

## Reading style

Default to simple mode:

1. **先说重点**: one short overall reading.
2. **3–5 个主要主题**: only the signals that drive the conclusion.
3. **回答用户真正问的领域**: work, relationship, timing, a choice.
4. **现实建议**: actions or questions that stay sensible even if the symbolism is wrong.
5. **不确定项**: only when they change the result.

Every minor star, hidden stem, Tarot keyword or aspect stays out by default. When the user asks for `专业模式 / 展开排盘 / 详细技术分析`, add the chart structure, conventions, calculation details and deeper traditional reasoning.

## Completion

The reading is done when the method fits the question, the chart, cast or draw is verified or its uncertainty is stated, any extra input asked for changed the result, a non-specialist can follow it, the technical depth matches the request, and it ends with something useful beyond a bare 吉 or 凶.
