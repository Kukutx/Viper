import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const app = readFileSync(new URL("./App.tsx", import.meta.url), "utf8");
const orderViews = readFileSync(new URL("./views/OrderViews.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
// The design tokens (the light :root block at the top of styles.css), and the stylesheet with each var(--tp-…) read as
// the value it stands for, for the tests that ask what a rule comes to.
const tokenBlock = css.slice(0, css.indexOf(":root[data-theme=\"dark\"] {"));
const tokens = new Map([...tokenBlock.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1]!, match[2]!.trim()]));
const resolve = (text: string): string => {
  let out = text;
  for (let pass = 0; pass < 6; pass++) out = out.replace(/var\((--tp-[\w-]+)\)/g, (whole, name: string) => tokens.get(name) ?? whole);
  return out;
};
const resolved = resolve(css);
// The rules after the tokens.
const rules = css.slice(css.indexOf("* { box-sizing"));
const common = readFileSync(new URL("./components/common.tsx", import.meta.url), "utf8");
const basketView = readFileSync(new URL("./views/BasketView.tsx", import.meta.url), "utf8");
const piesView = readFileSync(new URL("./views/PiesView.tsx", import.meta.url), "utf8");

describe("transaction layout", () => {
  it("keeps order review in normal document flow", () => {
    expect(orderViews).toContain("transactionStage");
    expect(css).toContain(".transactionStage");
    expect(css).toContain(".transactionPanel");
    expect(css).not.toContain(".modalBackdrop");
    expect(css).not.toMatch(/\.transactionPanel\s*\{[^}]*max-height/s);
    expect(css).not.toMatch(/\.transactionPanel\s*\{[^}]*overflow:\s*(auto|scroll)/s);
  });

  it("renders only the active transaction step", () => {
    expect(app).toContain("draft && !preview && !cancelPreview");
    expect(app).toContain("preview && !cancelPreview");
    expect(app).toContain("!transactionActive");
  });

  it("never asks for fullscreen without a click", () => {
    // The only requestDisplayMode call is in the Full view button's handler.
    expect(app.match(/requestDisplayMode\(/g)).toHaveLength(1);
    expect(app).toMatch(/async function toggleDisplayMode\(\)[^]*?requestDisplayMode\(/);
    expect(app).not.toMatch(/innerHeight/);
  });

  it("gives confirmation panels dialog semantics", () => {
    expect(common).toContain('role: "dialog"');
    expect(common).toContain('"aria-modal": true');
    expect(common).toContain('"aria-labelledby": headingId');
    for (const view of [orderViews, basketView, piesView]) expect(view).toContain("useDialog()");
    expect(orderViews).not.toMatch(/visuallyHidden[^>]*>\{locale\}/);
  });

  it("opens a drafted cancellation in the cancel confirmation", () => {
    expect(app).toContain('base?.kind === "cancel_draft"');
    expect(app).toContain('"app_prepare_cancel"');
    expect(app).toContain('t("cancelOrderGone")');
  });
});

describe("narrow layout", () => {
  const block = (selector: string, source = resolved) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return [...source.matchAll(new RegExp(`(?:^|[},\\s])${escaped}\\s*\\{([^}]*)\\}`, "g"))].map((match) => match[1]).join(";");
  };
  const narrow = resolved.slice(resolved.indexOf("@container (max-width: 640px)"));

  it("keeps text at 12px or more", () => {
    const sizes = [...resolved.matchAll(/font-size:\s*([\d.]+)px/g)].map((match) => Number(match[1]));
    expect(sizes.length).toBeGreaterThan(100);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
    for (const [name, value] of tokens) if (name.startsWith("--tp-text-") && /^[\d.]+px$/.test(value)) expect(parseFloat(value), name).toBeGreaterThanOrEqual(12);
  });

  it("gives buttons 14px labels and touch-sized targets", () => {
    expect(block(".secondaryButton, .primaryButton, .dangerButton")).toMatch(/font-size:\s*14px/);
    expect(block(".secondaryButton, .primaryButton, .dangerButton")).toMatch(/min-height:\s*4[0-9]px/);
    expect(block(".secondaryButton.danger")).toMatch(/min-height:\s*4[0-9]px/);
    expect(narrow).toMatch(/\.viewTabs button, \.segmented button, \.linkButton \{ min-height: 40px; \}/);
    expect(narrow).toMatch(/\.environmentSwitch button, \.languageSwitch button \{ min-height: 40px; \}/);
  });

  it("shows pie slices as a list on phones so no column is cut off", () => {
    expect(css).toMatch(/@container \(max-width: 420px\)[^@]*\.pieTableWrap \{ display: none; \}[^@]*\.sliceList \{ display: grid; \}/);
  });
});

describe("native controls", () => {
  it("draws scrollbars, selects, checkboxes, search, spinners and disclosures in the widget's own style", () => {
    expect(resolved).toMatch(/::-webkit-scrollbar-thumb\s*\{[^}]*border-radius: var\(--border-radius-full, 999px\)/);
    expect(css).toMatch(/::-webkit-scrollbar-button\s*\{[^}]*display: none/);
    // The widget has no native <select>: its own (components/select.tsx) is a button, drawn with a chevron of its own.
    expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/(^|[\s,(])select[\s:,{]/m);
    expect(css).toMatch(/\.selectWrap > \.selectBox\s*\{[^}]*appearance: none/s);
    expect(css).toMatch(/\.selectBox::after \{[^}]*mask: url\("data:image\/svg\+xml/s);
    // The widget's own select draws its open list too, as a card in the theme.
    expect(css).toMatch(/\.selectList \{[^}]*position: absolute;[^}]*background: var\(--tp-bg\)/s);
    expect(css).toMatch(/input\[type="checkbox"\]\s*\{[^}]*appearance: none/s);
    expect(css).toMatch(/input\[type="number"\]\s*\{[^}]*appearance: textfield/);
    // Search and date boxes are drawn as the other text boxes (pnpm audit:ui finds any control left out).
    expect(css).toMatch(/input\[type="search"\]\s*\{[^}]*appearance: none/);
    // No date box is left: the range is chosen on the widget's own calendar, or typed in plain boxes.
    expect(css).not.toContain('input[type="date"]');
    expect(css).toMatch(/\.calendarGrid td\.start button, \.calendarGrid td\.end button \{[^}]*background: var\(--tp-primary-bg\)/);
    // <small> is never drawn under 12px, however small its parent's text.
    expect(css).toContain("small { font-size: max(12px, .85em); }");
    // Links inside text and sortable headers are still 24px targets (WCAG 2.5.8); the day's move keeps full contrast.
    expect(css).toMatch(/\.inlineLink \{[^}]*min-width: 24px; min-height: 24px/);
    expect(css).toMatch(/\.sortHeader \{[^}]*min-width: 24px; min-height: 24px/);
    expect(css).toMatch(/\.dayCell small \{(?![^}]*opacity)[^}]*\}/);
    // Marks with text on a fill use the widget's own fills and inks, never the host's status inks as a background.
    expect(css).toMatch(/\.flagIcon \{[^}]*background: var\(--tp-fill-warn\); color: var\(--tp-fill-ink\)/);
    for (const rule of css.match(/^[^{}]*(policyGlyph|priceTag text|corrTable td\.)[^{}]*\{[^}]*\}/gm) ?? []) expect(rule).not.toMatch(/(background|fill):[^;]*var\(--tp-(green|red|amber|blue|muted|bg)\)/);
    expect(css).toContain("::-webkit-search-cancel-button");
    // A search box draws its own clear button (Firefox has none), so the browser's is hidden there.
    expect(css).toContain(".searchField input::-webkit-search-cancel-button { display: none; }");
    // The loading sweep and the skeletons hold still for reduced motion.
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.loadingBar::before \{[^}]*animation: none/);
    expect(css).toContain("summary::-webkit-details-marker { display: none; }");
    // What the browser still draws in a text box (its caret, autofill, a date's picker) follows the theme.
    expect(css).toContain(':root[data-theme="dark"] :is(input, textarea) { color-scheme: dark; }');
    // No resize grip: notes grow with what is typed.
    expect(css).not.toMatch(/resize: (vertical|both)/);
  });

  it("keeps the drawn controls readable in high contrast, and draws every disclosure's chevron and focus ring", () => {
    const forced = [...css.matchAll(/@media \(forced-colors: active\) \{([\s\S]*?)\n\}/g)].map((match) => match[1]).join("\n");
    expect(forced).toMatch(/input\[type="checkbox"\]:checked \{[^}]*background: Highlight/);
    expect(forced).toMatch(/\.toggleField input:checked \+ \.toggleTrack \{[^}]*background: Highlight/);
    expect(css).toContain("@media (forced-colors: active) { .selectBox::after { forced-color-adjust: none; background: CanvasText; } }");
    expect(forced).toMatch(/\.segmented button\.active[^{]*\{[^}]*background: Highlight/);
    // One focus ring for every control, the host's ring colour where it gives one; a rule only moves it in or out.
    expect(css).toMatch(/:where\(button, input, textarea, summary, a\[href\], \[tabindex\]\):focus-visible \{ outline: var\(--tp-ring-width\) solid var\(--tp-ring\); outline-offset: var\(--tp-ring-offset\); \}/);
    expect(rules).not.toMatch(/outline: \d+px solid var\(--tp-ring\)/);
    expect(css).toMatch(/\.activityPanel details > summary::after \{/);
    expect(css).toMatch(/::placeholder \{ color: var\(--tp-muted\)/);
    expect(css).toContain("accent-color: var(--tp-primary-bg)");
  });

  it("keeps a loading view's tabs focusable", () => {
    expect(app).toContain("aria-disabled={busy && !active ? true : undefined}");
    expect(app).not.toContain("disabled={busy && !active}");
  });

  it("reads the MCP Apps host's style variables, each with the widget's own value to fall back on", () => {
    const root = css.slice(0, css.indexOf("* { box-sizing"));
    for (const name of ["--font-sans", "--color-border-primary", "--color-border-secondary", "--shadow-hairline", "--border-radius-xl", "--color-ring-primary",
      "--color-text-success", "--color-background-success", "--color-text-danger", "--color-text-warning", "--color-text-info"]) {
      expect(root).toMatch(new RegExp(`var\\(${name}, [^)]`));
    }
    // A host face never takes the sans fallbacks with it.
    expect(root).toMatch(/font-family: var\(--font-sans, Inter\), ui-sans-serif/);
    // A name the spec does not have (an older host's) is only read after the spec's own.
    expect(css.split("var(--color-border-light").length).toBe(css.split("var(--color-border-primary, var(--color-border-light").length);
  });

  it("names the design tokens in every rule, not raw sizes, weights, colours, shadows, layers or timings", () => {
    // Sizes, weights, colours and layers come from the tokens at the top; the rules only name them.
    expect(rules).not.toMatch(/font-size:\s*[\d.]+px/);
    expect(rules).not.toMatch(/font-weight:\s*\d/);
    expect(rules).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(rules).not.toMatch(/\brgba?\(/);
    expect(rules).not.toMatch(/z-index:\s*\d/);
    expect(rules).not.toMatch(/letter-spacing:\s*-?[\d.]+em/);
    expect(rules).not.toMatch(/font-variant-numeric: tabular-nums/);
    // Transitions take the tokens' durations and easing (a spinner or a shimmer that loops keeps its own pace).
    for (const transition of rules.match(/transition:[^;}]*/g) ?? []) expect(transition).not.toMatch(/\d+m?s\b|(?<![\w-])ease\b|cubic-bezier/);
    // Every token a rule names is defined.
    const named = new Set([...css.matchAll(/var\((--tp-[\w-]+)/g)].map((match) => match[1]!));
    for (const name of named) expect(tokens.has(name) || css.includes(`${name}:`), name).toBe(true);
    // The dark theme only changes the palette and what depends on its shadows and tints; the scale is one for both.
    const dark = css.slice(css.indexOf(':root[data-theme="dark"] {'), css.indexOf("* { box-sizing"));
    for (const [, name] of dark.matchAll(/(--[\w-]+):/g)) expect(name, name).toMatch(/^--(tp-c-|tp-map-max|corr-max|tp-elevation|tp-shadow-)/);
  });
});
