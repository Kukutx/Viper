// A fill that is not a trade, in the reader's words: its kind, and the fixed rule it was counted by
// (shared/corporate-actions.ts holds the rules; this names them).

import type { CorporateActionProblem, CorporateActionRole, FillRule, FillType } from "../../shared/corporate-actions";
import type { MessageKey } from "../i18n";
import type { Translator } from "./messages";

/** Each of Trading 212's kinds of fill, by name; a transfer by its direction instead. */
const TYPE_KEYS = {
  TRADE: "fillCorporateAction",
  STOCK_SPLIT: "fillSplit",
  STOCK_DISTRIBUTION: "fillDistribution",
  CUSTOM_STOCK_DISTRIBUTION: "fillDistribution",
  STOCK_DIVIDENDS: "fillStockDividend",
  SCRIP_STOCK_DIVIDENDS: "fillScrip",
  SPIN_OFF: "fillSpinOff",
  STOCK_ACQUISITION: "fillExchange",
  CASH_AND_STOCK_ACQUISITION: "fillCashAndShares",
  EQUITY_RIGHTS: "fillRights",
  FOP: "fillTransferIn",
  FOP_CORRECTION: "fillTransferFix",
} as const satisfies Record<FillType, MessageKey>;

/** "Stock dividend", "Transfer out"; a kind Trading 212 adds later is a "Corporate action". */
export function fillTypeLabel(type: string, out: boolean, t: Translator): string {
  const upper = type.toUpperCase();
  if (upper === "FOP") return t(out ? "fillTransferOut" : "fillTransferIn");
  return t((TYPE_KEYS as Record<string, MessageKey>)[upper] ?? "fillCorporateAction");
}

/** The rule a corporate action was counted by, as a sentence; none for a trade or a split. */
export function actionRuleText(rule: FillRule | undefined, role: CorporateActionRole | undefined, t: Translator): string | undefined {
  switch (rule) {
    case "free": return t("ruleFree");
    case "scrip": return t("ruleScrip");
    case "transfer": return t(role === "out" ? "ruleTransferOut" : "ruleTransferIn");
    case "spinOff": return t(role === "parent" ? "ruleSpinOffParent" : "ruleSpinOffChild");
    case "exchange": return t(role === "from" ? "ruleExchangeFrom" : "ruleExchangeTo");
    case "undecided": return t("ruleUndecided");
    default: return undefined;
  }
}

const PROBLEM_KEYS: Record<CorporateActionProblem, MessageKey> = {
  type: "actionProblemType",
  sign: "actionProblemSign",
  cost: "actionProblemCost",
  parent: "actionProblemParent",
  counterpart: "actionProblemCounterpart",
  closes: "actionProblemCloses",
  notHeld: "actionProblemNotHeld",
};

/** Why a corporate action could not be counted in full, in a few words. */
export function actionProblemText(problem: CorporateActionProblem, t: Translator): string {
  return t(PROBLEM_KEYS[problem]);
}
