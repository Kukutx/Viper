// A UK tax year's sales matched as HMRC matches them (same day, 30 days, section 104 pool), beside Trading 212's
// average-price figures: the gain a return would start from, and why it differs. An estimate.

import type { UkCorporateAction, UkMatching } from "../../shared/history";
import { splitTerms } from "../../shared/splits";
import type { MessageKey, SupportedLocale } from "../i18n";
import { actionProblemText, fillTypeLabel } from "../lib/corporate-actions";
import { dayLabel, num, money, pct, qty, signedClass } from "../lib/format";
import { instrumentLabel, type InstrumentBook } from "../lib/instruments";
import { fill, listText, plural, sentences, type Translator } from "../lib/messages";
import { Metric } from "./common";

type Row = UkMatching["byTicker"][number];

/** How an instrument's shares sold were matched, the rules that matched none left out. */
export function matchedText(row: Row, locale: SupportedLocale, t: Translator): string {
  const parts: Array<[number, string]> = [[row.sameDay, t("ukMatchSameDay")], [row.thirtyDay, t("ukMatchThirtyDay")], [row.pool, t("ukMatchPool")], [row.unmatched, t("ukMatchNone")]];
  return parts.filter(([quantity]) => quantity > 1e-9).map(([quantity, label]) => fill(label, { quantity: qty(quantity, locale) })).join(" · ");
}

/**
 * Why an instrument's UK gain cannot be trusted as it stands: no value, fills that do not add up to what is held, or
 * fills no rule counts. A result that marks its instruments one by one says so first.
 */
export function rowProblems(row: Row, locale: SupportedLocale, t: Translator): string[] {
  return [
    ...(row.incomplete ? [t("ukMatchingRowIncomplete")] : []),
    ...(row.unvalued ? [t("ukMatchingRowUnvalued")] : []),
    ...(row.reconciliation ? [fill(t("ukMatchingRowOff"), { fills: qty(row.reconciliation.fills, locale), held: qty(row.reconciliation.held, locale) })] : []),
    ...(row.notTrades ? [plural(row.notTrades, locale, t("ukMatchingRowNotTradesOne"), t("ukMatchingRowNotTrades"))] : []),
  ];
}

/** The rule each kind of corporate action was counted by, with its amounts. */
function actionKey(action: UkCorporateAction): MessageKey {
  switch (action.rule) {
    case "free": return "ukActionFree";
    case "scrip": return action.cost === undefined ? "ukActionPlain" : "ukActionScrip";
    case "transfer": return action.role === "out" ? (action.cost === undefined ? "ukActionPlain" : "ukActionTransferOut") : "ukActionTransferIn";
    case "spinOff": return action.cost === undefined || !action.counterparts?.length ? "ukActionPlain" : action.role === "parent" ? "ukActionSpinOffParent" : "ukActionSpinOffChild";
    case "exchange": return !action.counterparts?.length || (action.role === "to" && action.cost === undefined) ? "ukActionPlain" : action.role === "from" ? "ukActionExchangeFrom" : "ukActionExchangeTo";
    default: return "ukActionPlain";
  }
}

/** Each corporate action of an instrument up to the year's end, with the rule it was counted by and what kept it from being counted in full. */
export function actionText(row: Row, currency: string, locale: SupportedLocale, t: Translator, book?: InstrumentBook): string[] {
  return (row.corporateActions ?? []).map((action) => {
    const text = fill(t(actionKey(action)), {
      action: fillTypeLabel(action.type, action.quantity < 0, t),
      date: dayLabel(action.on, locale),
      quantity: qty(Math.abs(action.quantity), locale),
      cost: money(Math.abs(action.cost ?? 0), currency, locale),
      share: pct(action.costShare, locale, 1),
      others: listText((action.counterparts ?? []).map((ticker) => instrumentLabel(ticker, book).name), locale),
    });
    const problem = action.problem ?? (action.rule === "undecided" ? "type" : action.rule === "transfer" && action.role !== "out" ? "cost" : undefined);
    return problem ? fill(t("ukActionWithProblem"), { text, problem: actionProblemText(problem, t) }) : text;
  });
}

/** Each split of an instrument, "3-for-2 split on 10 Jun 2026", or a consolidation's "10-into-1". */
export function splitText(row: Row, locale: SupportedLocale, t: Translator): string[] {
  return (row.splits ?? []).map((split) => {
    const terms = splitTerms(split.ratio) ?? (split.ratio >= 1 ? { after: split.ratio, before: 1 } : { after: 1, before: 1 / split.ratio });
    return fill(t(split.ratio >= 1 ? "ukMatchingRowSplit" : "ukMatchingRowConsolidation"), { after: num(terms.after, locale), before: num(terms.before, locale), date: dayLabel(split.on, locale) });
  });
}

export function UkMatchingPanel({ data, book, locale, t }: { data: UkMatching; book?: InstrumentBook; locale: SupportedLocale; t: Translator }) {
  const currency = data.currency || "GBP";
  const m = (value: number, signed = false) => money(value, currency, locale, { signed });
  // Only a complete matching compares like with like: an unmatched or unvalued sale is in Trading 212's figure alone.
  // A result that marks its instruments one by one is compared over the ones not marked; one from before (a host's
  // saved result) marks none, and its incomplete matching is not compared at all.
  const marked = data.byTicker.filter((row) => row.incomplete);
  const scoped = !data.complete && !data.incompleteBecause?.length && marked.length > 0;
  const kept = data.byTicker.filter((row) => !row.incomplete);
  const difference = data.complete ? Math.round((data.net - data.realizedProfitLoss) * 100) / 100
    : scoped ? Math.round(kept.reduce((sum, row) => sum + row.gain - row.realizedProfitLoss, 0) * 100) / 100 : 0;
  const whole = !data.complete && !scoped;
  return (
    <section className="dataPanel ukMatching">
      <h2 className="panelTitle">{t("ukMatchingTitle")}</h2>
      <p className="panelNote">{t("ukMatchingIntro")}</p>
      <div className="metricGrid">
        <Metric label={t("ukMatchingNet")} value={m(data.net, true)} tone={signedClass(data.net)} />
        <Metric label={t("ukMatchingT212")} value={m(data.realizedProfitLoss, true)} />
        <Metric label={t("ukMatchingGains")} value={m(data.gains)} tone={data.gains ? "positive" : undefined} />
        <Metric label={t("ukMatchingLosses")} value={m(Math.abs(data.losses))} tone={data.losses ? "negative" : undefined} />
      </div>
      {difference !== 0 && <p className="panelNote">{fill(t(scoped ? (difference > 0 ? "ukMatchingMoreSome" : "ukMatchingLessSome") : difference > 0 ? "ukMatchingMore" : "ukMatchingLess"), { amount: m(Math.abs(difference)) })}</p>}
      {data.byTicker.length > 0 && (
        <table className="chartTable ukTable">
          <thead><tr><th>{t("symbol")}</th><th>{t("ukMatchingGainColumn")}</th><th>{t("ukMatchingT212Column")}</th></tr></thead>
          <tbody>
            {data.byTicker.map((row) => {
              const label = instrumentLabel(row.ticker, book);
              const problems = rowProblems(row, locale, t);
              const actions = actionText(row, currency, locale, t, book);
              return (
                <tr key={row.ticker}>
                  <td title={label.ticker}>
                    <strong>{label.detail || label.name}</strong><small>{matchedText(row, locale, t)}</small>
                    {row.splits?.length ? <small>{splitText(row, locale, t).join(" · ")}</small> : null}
                    {actions.map((text) => <small key={text}>{text}</small>)}
                    {problems.length > 0 && <small className="ukProblem">{problems.join(" · ")}</small>}
                  </td>
                  <td className={signedClass(row.gain)}>{m(row.gain, true)}</td>
                  <td>{m(row.realizedProfitLoss, true)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {whole && <div className="notice warning compactNotice">{sentences(locale, [
        t("ukMatchingIncomplete"),
        data.incompleteBecause?.includes("history") && t("ukMatchingHistoryCut"),
        data.incompleteBecause?.includes("unnamed") && t("ukMatchingUnnamed"),
      ])}</div>}
      {scoped && <p className="panelNote">{sentences(locale, [
        fill(t("ukMatchingRowsIncomplete"), { tickers: listText(marked.map((row) => instrumentLabel(row.ticker, book).name), locale) }),
        kept.length > 0 && t("ukMatchingOthersFine"),
      ])}</p>}
      {data.provisional && <p className="panelNote">{t("ukMatchingProvisional")}</p>}
      <p className="panelNote">{currency === "GBP" ? t("ukMatchingNote") : fill(t("ukMatchingNotGbp"), { currency })}</p>
    </section>
  );
}
