---
name: research-brief
description: Source-backed brief that establishes current facts or compares external evidence, with uncertainty stated. Use when the answer depends on what is true or current, not finding media or pages.
license: MIT
---

# Research Brief

## Use

Use when answering well requires finding, weighing or reconciling evidence.

Finding actual videos, images, examples, pages, accounts, creators or other web resources, rather than reaching an evidence conclusion, is web discovery (`research/web-discovery`).

A technical or product comparison does not automatically belong here. When the real question is internal architecture, ownership or product scope, the domain Skill stays primary, and research joins only if external evidence can change the decision.

## Method

- Frame the question and the decision it serves from the request and supplied material. Resolve discoverable ambiguity by researching; ask only about a remaining user-only uncertainty that would change the direction.
- Start from material the user supplied when they are asking about it.
- Verify current or changeable facts from primary or authoritative sources, and date them ("as of").
- Keep sourced evidence, inference and unresolved uncertainty visibly separate.
- When sources disagree, show the disagreement and which source is stronger for that specific claim.
- Stop when further sources are unlikely to change the answer; near-duplicate sources add no confidence.

## Source quality

- Cite what was actually opened, and prefer the primary source (the official page, filing, dataset, standard or paper) over coverage of it.
- Search-engine AI summaries, chatbot answers, content farms and unattributed aggregators are leads to the real source, never the source.
- For a study, say whether it is peer-reviewed or a preprint, and its sample and setting when they limit the claim. Check that a paper central to the conclusion has not been retracted; Retraction Watch data is available through Crossref.
- Recency is not authority, and popularity or ranking is not evidence for a domain question.

## Scope fidelity

Evidence quality sets confidence in factual claims; it does not become a new selection criterion. Add a filter or turn a caveat into a recommendation constraint only when it changes the requested decision.

## Conflicting internal material

When the answer has to come from the user's own notes, emails, chat logs and documents:

- Authority depends on the question. For a policy or fact: the official document, then a shared document, then an announcement, then chat. For what was decided: meeting notes, then the conclusion of a thread, then a confirming email, then mid-discussion chat.
- Freshness matters most for status questions: this week's material outranks last month's, and anything older is marked as possibly stale.
- The same item in two places is one item, cited to both. Keep them apart when the conclusions differ, when they are different people's views, or when a decision changed between versions.
- Show a conflict with which source is newer and which is more authoritative. For anything that will be told to a customer, use the more conservative reading until it is resolved.

## Output

Default to:

1. **Conclusion**
2. **Decision-relevant evidence**, with citations for external facts
3. **Trade-offs or disagreement**, when material
4. **Uncertainty or missing evidence**
5. **Recommendation or next decision**, when useful

To check one specific claim, lead with one of four verdicts (holds, does not hold, partly holds, not enough evidence) and list supporting and opposing evidence separately.

A source, quotation, statistic or current status that was not found is reported as unknown, never supplied from memory; weak evidence is labelled as weak rather than carried by confident prose.
