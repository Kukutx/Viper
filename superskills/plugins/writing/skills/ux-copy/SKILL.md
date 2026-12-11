---
name: ux-copy
description: Write or review interface microcopy (button labels, error messages, empty states, confirmation dialogs, tooltips, onboarding). Use for in-app wording, not store listings or help articles.
license: MIT
---

# UX Copy

## Use

Use for the words inside a product: buttons, labels, errors, empty and loading states, dialogs, tooltips, onboarding and notifications.

Store listing text belongs to `writing/app-store-copy`; help-center articles belong to `support/help-center-article`. Keeping a whole set of documents in several languages belongs to `writing/multilingual-docs`; translating the product's own strings stays here, under rule 4.

## Domain inputs

Three facts decide the wording: where the text appears (screen and element), what the user was trying to do when they see it, and any hard limit (character count, platform convention, existing terminology). Use a neutral, friendly voice when none is given. Existing product terms win over better-sounding synonyms.

## Patterns

- **Button or call to action**: starts with a verb and names the outcome ("Create account", "Save changes"). The label matches what happens next.
- **Error**: what happened, why, and how to fix it. "Payment declined. Your bank rejected the card. Try another card or contact your bank." A title such as "Error" or a bare code tells the user nothing.
- **Empty state**: what belongs here, why it is empty, and the first action to take.
- **Confirmation dialog**: the title names the action and the amount ("Delete 3 files?"), the body states the consequence ("This cannot be undone"), and the confirming button repeats the action ("Delete files"), never "OK" or "Yes", because those do not say what will happen. The dismissing button follows the platform: Apple's Human Interface Guidelines always title it "Cancel"; elsewhere "Cancel" or a named action ("Keep files") both work. "OK" belongs only to an alert that informs and asks for no decision.
- **Loading**: sets an expectation of what is happening or how long.
- **Tooltip**: adds something the label does not already say.
- **Onboarding**: one concept at a time, at the moment it is needed.

## Rules

1. One thing has one name everywhere. A "workspace" does not become a "project" on the next screen.
2. Tone follows the moment: success is warm but brief, an error is calm and helpful, a warning says what to do, everything else is plain information.
3. Describe the state and the way out, not what the user did wrong.
4. Write for translation: no idioms or wordplay, room for text that grows in other languages, no meaning that depends on a cultural reference.
5. Every word helps the user finish the task; anything that only sounds friendly is cut.

## Output

The recommended copy per element, then up to two alternatives with the tone and situation each suits, a one-line rationale, and localization notes when the text will be translated. For a review of existing copy, list each problem with its replacement.

## Constraints

- The copy describes the real flow; behaviour the product does not have stays out.
- A stated length limit holds; when the message does not fit, say what was dropped.
- Legal, pricing and consent wording keeps its required meaning; flag it for its owner instead of simplifying it.
