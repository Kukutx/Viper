// Trading 212 pies: target-weight baskets the broker keeps invested. The API marks them deprecated
// but still serves them. Shares are fractions of 1 per instrument ticker.

import type { CredentialStatus, StructuredError, TradingEnvironment } from "./contracts.js";

export const DIVIDEND_CASH_ACTIONS = ["REINVEST", "TO_ACCOUNT_CASH"] as const;
export type DividendCashAction = (typeof DIVIDEND_CASH_ACTIONS)[number];
export type PieStatus = "AHEAD" | "ON_TRACK" | "BEHIND";

export interface PieResult {
  priceAvgInvestedValue?: number;
  priceAvgResult?: number;
  priceAvgResultCoef?: number;
  priceAvgValue?: number;
}

export interface PieSummary {
  id: number;
  cash?: number;
  dividendDetails?: { gained?: number; inCash?: number; reinvested?: number };
  progress?: number;
  result?: PieResult;
  status?: PieStatus | null;
}

export interface PieInstrumentIssue {
  name: string;
  severity: "IRREVERSIBLE" | "REVERSIBLE" | "INFORMATIVE";
}

export interface PieInstrument {
  ticker: string;
  currentShare?: number;
  expectedShare?: number;
  ownedQuantity?: number;
  issues?: PieInstrumentIssue[];
  result?: PieResult;
}

export interface PieSettings {
  id: number;
  name?: string;
  icon?: string;
  goal?: number;
  initialInvestment?: number;
  instrumentShares?: Record<string, number> | null;
  dividendCashAction?: DividendCashAction;
  creationDate?: string;
  endDate?: string;
  publicUrl?: string | null;
}

export interface PieDetail {
  instruments?: PieInstrument[];
  settings?: PieSettings;
}

/** Body of the create and update calls. */
export interface PieRequest {
  name: string;
  instrumentShares: Record<string, number>;
  dividendCashAction: DividendCashAction;
  icon?: string;
  goal?: number;
  endDate?: string;
}

/** A pie with the derived numbers TradePilot adds: drift from target and the largest gaps. */
export interface PieOverview {
  id: number;
  name: string;
  status: PieStatus | null;
  cash: number;
  invested: number;
  value: number;
  result: number;
  resultPercent: number | null;
  progress: number | null;
  goal?: number;
  /** Account currency of every amount in this pie (value, invested, result, cash, goal, dividends), when known. */
  currency?: string;
  dividends: { gained: number; reinvested: number; inCash: number };
  /** Sum of |current - target| / 2: the share of the pie that would have to move to match its targets. */
  drift?: number;
  instruments?: Array<{
    ticker: string;
    targetShare: number;
    currentShare: number;
    driftShare: number;
    ownedQuantity: number;
    value?: number;
    result?: number;
    issues: PieInstrumentIssue[];
  }>;
  settings?: PieSettings;
}

/**
 * Trading 212 no longer serves the pies API: it answered a pies read with 404, 405 or 410. TradePilot asks again a day
 * later; until then pies are neither read nor changed, and what is in them comes from the account summary and the
 * holdings.
 */
export interface PiesRetirement {
  /** When Trading 212 answered so. */
  at: string;
  /** Its HTTP status. */
  status: number;
}

export interface PiesRetiredView extends PiesRetirement {
  /** Cash waiting in pies, from the account summary, when it could be read. */
  cashInPies?: number;
  /** Each holding with shares in pies: the shares in pies and, when Trading 212 gives the holding's value, theirs. */
  holdings: Array<{ ticker: string; name?: string; quantity: number; quantityInPies: number; value?: number }>;
}

export interface PiesPayload {
  kind: "pies";
  environment: TradingEnvironment;
  credentials: CredentialStatus;
  writeEnabled?: boolean;
  /** Set when Trading 212 has retired the pies API: `pies` is empty and the totals are the cash in pies alone. */
  retired?: PiesRetiredView;
  pies: PieOverview[];
  totals: { value: number; invested: number; result: number; cash: number };
  /** Account currency of every amount, when known. */
  currency?: string;
  /** The read's notes in English, for the model. */
  notes: string[];
  /** The same notes with a code and their values, for the widget to say in its own language. */
  noteDetails?: PiesNote[];
  timestamp: string;
}

/** A note on a pies read: no API key, a pie whose details could not be read, or details read for only some pies. */
export type PiesNote =
  | { code: "credentials"; message: string }
  | { code: "detail_unavailable"; message: string; pieId: number; error: StructuredError }
  | { code: "details_limited"; message: string; read: number; total: number; seconds: number };

export type PieAction = "create" | "update" | "delete" | "duplicate";

/** What the model drafts; the widget turns it into a preview the user confirms. */
export interface PieChangeDraft {
  environment: TradingEnvironment;
  action: PieAction;
  pieId?: number;
  name?: string;
  icon?: string;
  goal?: number;
  endDate?: string;
  dividendCashAction?: DividendCashAction;
  /** Ticker (or symbol) to share; shares are normalised to sum to 1. */
  instrumentShares?: Record<string, number>;
}

export interface PieChangeDraftPayload {
  kind: "pie_change_draft";
  draft: PieChangeDraft;
  current?: PieOverview;
  credentials: CredentialStatus;
  writeEnabled?: boolean;
}

export interface PieChangePreview {
  kind: "pie_change_preview";
  token: string;
  expiresAt: string;
  environment: TradingEnvironment;
  action: PieAction;
  pieId?: number;
  /** The exact body that will be sent, after tickers were resolved and shares normalised. */
  request?: PieRequest;
  current?: PieOverview;
  changes: Array<{ ticker: string; from: number; to: number }>;
  notices: string[];
}

export interface PieChangeResult {
  kind: "pie_change_result";
  environment: TradingEnvironment;
  action: PieAction;
  ok: boolean;
  status: "submitted" | "rejected" | "unknown";
  pieId?: number;
  message: string;
  /** Why Trading 212 refused it, when it did (a missing permission, the pies API retired). */
  error?: StructuredError;
  pie?: PieDetail;
}
