import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TradePlanPayload } from "../../shared/contracts";
import { createTranslator } from "../i18n";
import { TradePlanView } from "./TradePlanView";

const payload: TradePlanPayload = {
  kind: "trade_plan", environment: "demo", credentials: { demo: true, live: false }, account: { currency: "EUR", totalValue: 1000 }, timestamp: "2026-10-12T09:00:00.000Z",
  candidates: [
    { horizon: "medium", action: "buy", score: 72, rationale: "Steady.", risk: "medium", ticker: "AAPL_US_EQ", symbol: "AAPL", name: "Apple" },
    {
      horizon: "medium", action: "watch", score: 60, rationale: "Later.", risk: "low", symbol: "XYZ", name: "Unknown Co",
      resolutionError: "Instrument not found", resolutionProblem: { code: "INSTRUMENT_NOT_FOUND", message: "Instrument not found" },
    },
  ],
};
const render = (locale: "en" | "zh-CN" = "en") => renderToStaticMarkup(createElement(TradePlanView, { payload, locale, t: createTranslator(locale), writeEnabled: true, onTrade: () => {} }));

describe("the trade plan", () => {
  it("switches horizons as a group of radios, opening on the first one with candidates", () => {
    const html = render();
    expect(html).toContain('role="radiogroup"');
    expect(html).not.toContain('role="tab');
    // Short has none, so Medium is chosen when the page first draws, with no empty tab shown first.
    expect(html).toMatch(/<button type="button" role="radio" aria-checked="true" tabindex="0" class="active"><span class="horizonLabel"><span>Medium<\/span>/);
    expect(html).toMatch(/aria-checked="false" tabindex="-1" class=""><span class="horizonLabel"><span>Short<\/span><b aria-hidden="true">0<\/b><span class="visuallyHidden">0 candidates<\/span>/);
  });

  it("says why an instrument was not found in the widget's language", () => {
    const zh = render("zh-CN");
    expect(zh).toContain(createTranslator("zh-CN")("errorInstrumentNotFound"));
    expect(zh).not.toContain("Instrument not found");
  });
});
