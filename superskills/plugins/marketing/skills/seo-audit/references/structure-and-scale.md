# Structure and Scale

Read for a site with several languages, navigation or URL structure, a redesign, migration or restructure, or one of the common diagnostic scenarios.

## Languages

- **hreflang** (Google Search Central, page dated September 2026): each language version lists itself and every other version; if two pages do not point at each other the annotation is ignored; URLs are fully qualified; codes are ISO 639-1 with an optional ISO 3166-1 Alpha 2 region (`en-GB`, not `en-UK`); `x-default` is the fallback. HTML tags, HTTP headers and the sitemap are equivalent methods; when more than one is used they must give the same URLs for each language and region.
- Canonical and hreflang must agree: every URL in an hreflang set is canonical to itself, never to another language. An annotation that points at a URL canonicalized elsewhere sends two conflicting instructions.
- Prefer subdirectories such as `/en/` over a `?lang=` parameter.
- Do not switch language by IP address or the Accept-Language header: Google states that Googlebot crawls from addresses that appear to be in the USA and sends no Accept-Language, so it would see one language only.
- Translate all visible content, including titles and descriptions. A page whose template is translated while the main content stays in the original language is a duplicate, not a translation.
- Regional versions in one language (two English markets, for instance) that differ only in currency or spelling may be treated as duplicates and only one shown; they need a real difference in content to earn separate places.
- For a language that cannot be served well, the best page is none: neither noindex nor a canonical to another language repairs a thin page, and a large share of unhelpful pages weighs on the whole site.
- At many languages, carry hreflang in the sitemap rather than in every page head, split sitemaps by content type rather than by language, and check that the generated output really contains the self-reference. Start with the pages that receive visitors in the wrong language.
- Crawl budget is a finding for very large or very fast-changing sites only; do not raise it for a small one.

## Navigation

- Four to seven items in the header with the call to action last; add a level when a dropdown passes about 20 items; breadcrumbs mirror the URL path; topic pages link to all their sub-pages and those link back. Depth as a starting point: one to two levels for a small business site, two to three for SaaS or content, three to four for a store or documentation.
- A large menu has two to four logically grouped columns and no dropdown inside a dropdown. A footer has three to five themed columns, not fifty unsorted links; comparison and location pages can live there.
- Avoid: icon-only navigation, the main navigation hidden behind a menu button on desktop, navigation that differs from page to page, and navigation that exists only in script, since crawlers need real links.
- On a phone the main action is visible without opening the menu. A documentation site has a fixed, collapsible sidebar, search at the top and previous and next links.

## URLs and restructuring

- URLs are lowercase, hyphenated, readable and reflect the hierarchy; no dates in blog URLs, no IDs, no content carried in query parameters, one trailing-slash policy.
- A redesign or restructure starts with an inventory of every existing URL that must keep working; regroup and show before and after. Mark each page as kept, new, removed or redirected, or moved; every changed URL gets a 301. Pages generated at scale sit under their own hub (an integrations hub, a comparison hub), not in the main navigation. A small business site stays flat.

## Diagnostic scenarios

- **Traffic fell after a migration**: the redirect map, canonicals on the new pages, robots.txt, the sitemap, preserved titles and descriptions, redirect chains and loops, soft 404s, lost internal links, URLs changed without a redirect. Recovery takes weeks.
- **"Why do we not rank for this term"**: whether the title, main heading and URL match the term; depth against the pages that rank; two of the site's own pages competing; indexing and canonical; evidence of experience and expertise on the page.
- **Store**: filter combinations creating duplicate URLs, pagination, parameters and session identifiers in URLs, thin category pages, repeated product descriptions, no plan for out-of-stock and discontinued product pages, missing Product markup.
- **SaaS**: thin product pages, no comparison or alternative pages.
- **Blog**: stale posts, posts competing with each other, topic clusters, internal links, author pages.
- **Local business**: name, address and phone identical on the site and its listings, a page with unique content per location, a complete business profile, replies to reviews.
