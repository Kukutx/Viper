# Chinese Editing sources

Maintenance-only.

| Source | Canonical URL | Used for | Last reviewed |
| --- | --- | --- | --- |
| op7418/Humanizer-zh, commit f4518a8e (2026-09-23) | https://github.com/op7418/Humanizer-zh | The Chinese pattern list with a case to keep for each, facts and certainty before style, the protected parts of a file | 2026-12 |
| Humanizer-zh pull request 39 (open; its groups are in the commit above) | https://github.com/op7418/Humanizer-zh/pull/39 | The checks for Chinese syntax: stacked 的, 进行 plus a verb, 被 sentences, four-character runs | 2026-12 |
| blader/humanizer 5.0.2, commit 772ddef0 | https://github.com/blader/humanizer | Leaving informal writing alone, checking the rewrite for the same patterns, not replacing a cut moral with another one | 2026-12 |
| xy200303/pubkit, humanizer-zh-patterns.md | https://github.com/xy200303/pubkit | Pointed us to the two projects above; the idea that a technical text needs its own examples. Ideas only, no text taken | 2026-12 |

Upstream license (applies to the portions adapted from op7418/Humanizer-zh and blader/humanizer): MIT; full texts in the Skill's `LICENSE.txt`.

## What was changed

- The upstream lists are ordered by form (25 patterns, then Chinese additions). Here they are ordered by cause, because a writer who knows only the forms replaces one with the next. All examples are new.
- 翻译腔 is a group of its own and wider than upstream: prepositional frames, superfluous 一个/它/们, abstract nouns as subjects, translated connectives.
- Not taken: pubkit's own writing Skill around the list. It asks for scenes that create empathy, which conflicts with adding nothing the author did not say.

## Why the entrypoint is about facts

Without the Skill, current models remove the stock words unasked and spoil the text by adding to it, so the entrypoint holds the rules about facts and restraint and the pattern list is a reference. The trial and its numbers are in `maintenance/meta/skill-builder/decisions.md` (Chinese Editing trial).
