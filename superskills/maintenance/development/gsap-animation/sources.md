# Gsap Animation sources

Maintenance-only.

## Upstream inspiration

- [greensock/gsap-skills](https://github.com/greensock/gsap-skills) (GreenSock), snapshot reviewed 2026-11-24, MIT.
  - Adapted and condensed: core tween methods and vars, timelines, ScrollTrigger, React integration with context scoping, the plugin map, performance rules, and gsap.matchMedia for responsive and reduced-motion handling.
  - Not included: the 8 per-sub-skill files kept separate upstream, the framework examples, and the llms.txt. Reasons: the 8 sub-skills were folded into one Skill by design; examples are not Skill rules.

Upstream license (applies to the adapted portions): MIT; see the upstream repository for the full license text.

## Source register

| Source | Canonical URL | Used for | Last reviewed |
| --- | --- | --- | --- |
| greensock/gsap-skills | https://github.com/greensock/gsap-skills | upstream scope and rules that were adapted | 2026-11 |
| GSAP Standard "No Charge" license | https://gsap.com/community/standard-license/ | free for commercial use with every plugin, including SplitText and MorphSVG; custom licence owned by Webflow, not open source; prohibited in no-code visual animation tools that compete with Webflow | 2026-12 |
| GSAP docs, React and useGSAP | https://gsap.com/resources/React/ | `useGSAP()` replaces useEffect/useLayoutEffect, wraps `gsap.context()`, reverts on unmount, isomorphic layout effect for SSR, `contextSafe()` for handlers | 2026-12 |

Not re-verified at the 2026-12 review (web-fetch budget ran out): the `gsap.matchMedia()` page for the "do not nest `gsap.context()` inside matchMedia" rule; it is kept as adapted from upstream.
