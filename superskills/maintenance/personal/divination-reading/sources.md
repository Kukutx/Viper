# Divination sources

Maintenance-only. These sources support historical/calendrical/method boundaries and exact chart inputs. They do **not** establish the predictive validity of divination or astrology.

## Register

| Source | Canonical URL | Used for | Last reviewed |
| --- | --- | --- | --- |
| Hong Kong Observatory, solar terms | https://www.hko.gov.hk/en/gts/astronomy/Solar_Term.htm | 24 solar terms as the month boundaries of 八字; existence confirmed by search, page not re-read | 2026-12 |
| Hong Kong Observatory Almanac (one page per year; 2027 and 2028 already published) | https://www.hko.gov.hk/en/gts/astron2027/almanac2027_index.htm | Traditional calendar, solar terms, time zone and apparent-solar-time concepts for a given year; replace the year in the path for other years | 2026-12 |
| Hong Kong Observatory Gregorian–lunar conversion tables | https://www.hko.gov.hk/en/gts/time/calendar/text/files/T2027e.txt | Year-by-year conversion table for checking a lunar birthday before charting | 2026-12 |
| lunar-python (PyPI) | https://pypi.org/project/lunar-python/ | Calculation candidate for solar/lunar conversion, 干支, 节气 and 八字 data; MIT, version 1.5.0 released 2026-12-10, source at github.com/6tail/lunar-python | 2026-12 |
| sxtwl (PyPI) | https://pypi.org/project/sxtwl/ | Astronomical Chinese calendar candidate with true-solar-time related support; BSD per PyPI, version 2.0.7 from 2024-09, source listed as github.com/yuangu/sxtwl_cpp (the earlier `skydancep/sxtwl` link was replaced by the URL PyPI publishes) | 2026-12 |
| pyswisseph (PyPI) | https://pypi.org/project/pyswisseph/ | Python binding to the Swiss Ephemeris for verified planetary positions; AGPL-3.0 classifier, version 2.10.3.2 from 2023-06 | 2026-12 |

## Not re-checked in 2026-12

These hosts were not reachable from the review session; the rows stay as they were and are due for review.

- Swiss Ephemeris / Astrodienst — high-precision planetary and lunar ephemeris behind most astrology software; dual licensing, AGPL or the Swiss Ephemeris Professional License. Re-check the official terms before integrating or distributing software that uses it.
  - https://www.astro.com/swisseph/
- Stanford Encyclopedia of Philosophy, "Chinese Philosophy of Change (Yijing)" — history, 64-hexagram divination context and philosophical interpretation.
  - https://plato.stanford.edu/entries/chinese-change/
- Metropolitan Museum of Art, Tarot history and structure — historical deck structure and later occult or divinatory use.
  - https://www.metmuseum.org/perspectives/tarot-2
- Oxford Bibliographies in Hinduism, "Astrology" by Martin Gansten — scholarly overview of Jyotiṣa and branches such as jātaka, muhūrta and praśna.
  - https://academic.oup.com/reference/62357/reference-article-abstract/554513393

Calculation candidates are optional implementation choices, not runtime dependencies and not authorities for interpretation. The runtime Skill names no library: with code execution it computes the chart with "an established calendar or ephemeris library" and states which one. Nothing is auto-installed because the Skill is used; cross-check boundary-sensitive output (solar-term and hour boundaries) before treating it as canonical.

## Traditional text families

Use these as historical/traditional interpretive sources, **not scientific evidence**. Editions, commentaries and school lineages vary.

- Yijing / Zhouyi and commentarial traditions
- 《三命通会》
- 《滴天髓》 and commentarial traditions
- 《子平真诠》
- 《渊海子平》
- 《增删卜易》 / 《卜筮正宗》 for 六爻 traditions
- 《梅花易数》 tradition
- 奇门遁甲、六壬、太乙 classical/commentarial traditions
- Jyotiṣa classical and modern scholarly translations appropriate to the branch being used

Do not treat a single modern website, calculator or social-media school as universal authority.

## Runtime verification policy

When exact calculation matters, re-check the relevant subset:

```text
civil date/time
historical timezone / DST
coordinates
solar-term boundary / calendar conversion
ephemeris / planetary positions
ayanāṁśa / house-system convention
charting-school convention
```

A source can establish a calendar or astronomical input without validating the symbolic interpretation built on top of it.

## Source quality rule

Prefer:

```text
astronomical/calendar institution
-> mature calculation library verified against authoritative data
-> academic/history reference
-> primary/traditional text or reputable edition
-> specialist secondary commentary
-> popular calculator/blog only as convenience
```

Never copy large interpretation tables into runtime references merely to look comprehensive. Preserve the rules that prevent wrong charting, method mixing and false precision.
