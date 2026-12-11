// The Automation page's Connection panel: whether Trading 212 accepts this account's API key, which of the key's
// permissions work and which are missing, and how much of each endpoint's request limit is left, as the
// check_connection tool found (core/connection.ts). A check reads one small request per read permission and takes what
// TradePilot read in the last minutes; it never sends an order or a pie change to test a write permission.

import { useState } from "react";
import { firstWriteOf } from "../../shared/broker-scopes";
import type { AccessStatus, ConnectionAccess, ConnectionEnvironment } from "../../shared/connection";
import type { SupportedLocale } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { dateTime, num, time } from "../lib/format";
import { envLabel, fill, formatProblem, scopeText, sentences, type Translator } from "../lib/messages";

const STATUS_KEY: Record<AccessStatus, MessageKey> = {
  ok: "accessOk",
  missing: "accessMissing",
  untested: "accessUntested",
  unknown: "accessUnknown",
  skipped: "accessSkipped",
  failed: "accessFailed",
  retired: "accessRetired",
};

/** The status pill's colour, from the page's own pills: green works, red missing, amber retired or failed. */
const PILL_CLASS: Partial<Record<AccessStatus, string>> = { ok: "auto", missing: "ended", retired: "fired", failed: "fired" };

/** A time of today as the hour, an older one with its day. */
function when(value: string, locale: SupportedLocale, now = new Date()): string {
  const date = new Date(value);
  return date.toDateString() === now.toDateString() ? time(value, locale) : dateTime(value, locale);
}

/** What the panel says first: the key works, lacks permissions (named), is refused, or is not checked yet. */
export function connectionHeadline(connection: ConnectionEnvironment, t: Translator, locale: SupportedLocale): string {
  const problem = connection.error ? formatProblem(connection.error, t, locale) : t("errorBroker");
  const reportsMissing = connection.access.some((row) => row.access === "reports" && row.status === "missing");
  const head = (() => {
    switch (connection.status) {
      case "not_configured": return fill(t("connectionNoKey"), { env: envLabel(connection.environment, t) });
      case "unauthorized": return problem;
      case "unavailable": return fill(t("connectionUnavailable"), { reason: problem });
      case "missing":
        return connection.missing.length
          ? fill(t("connectionMissing"), { list: connection.missing.map((scope) => scopeText(scope, t)).join(locale === "zh-CN" ? "、" : ", ") })
          : t("connectionMissingReports");
      case "ok": return reportsMissing ? t("connectionMissingReports") : t("connectionOk");
      default: return t("connectionUnchecked");
    }
  })();
  return sentences(locale, [connection.sample && t("connectionSample"), head]);
}

/** The facts under one permission: its name, when it was checked, the limit left; then what to do about it. */
export function accessDetails(row: ConnectionAccess, t: Translator, locale: SupportedLocale, now = new Date()): { facts: string; hint?: string } {
  const facts = [row.access === "reports" ? undefined : row.access, row.checkedAt && fill(t("accessCheckedAt"), { time: when(row.checkedAt, locale, now) })];
  if (row.budget) {
    const values = { remaining: num(row.budget.remaining, locale, 0), time: when(row.budget.resetAt, locale, now) };
    facts.push(row.budget.limit === undefined ? fill(t("accessBudgetLeft"), values) : fill(t("accessBudget"), { ...values, limit: num(row.budget.limit, locale, 0) }));
  }
  const write = firstWriteOf(row.access);
  const hint = (() => {
    switch (row.status) {
      case "missing": return row.access === "reports" ? t("accessReportsHint") : fill(t("accessTurnOn"), { scope: row.access });
      case "failed": return row.error ? formatProblem(row.error, t, locale) : t("errorBroker");
      case "untested": return write ? t(write === "order" ? "accessUntestedOrder" : "accessUntestedPie") : undefined;
      case "skipped": return row.budget ? fill(t("accessSkippedUntil"), { time: when(row.budget.resetAt, locale, now) }) : undefined;
      default: return undefined;
    }
  })();
  return { facts: facts.filter(Boolean).join(" · "), ...(hint ? { hint } : {}) };
}

/** The newer of what the page was given and what the panel's own check found, for the account the page shows. */
export function latestConnection(given: ConnectionEnvironment | undefined, checked: ConnectionEnvironment | null): ConnectionEnvironment | undefined {
  if (!checked || (given && checked.environment !== given.environment)) return given;
  if (!given) return checked;
  return Date.parse(checked.checkedAt) >= Date.parse(given.checkedAt) ? checked : given;
}

export function ConnectionPanel({ connection, locale, t, busy = false, onCheck }: {
  connection?: ConnectionEnvironment;
  locale: SupportedLocale;
  t: Translator;
  busy?: boolean;
  /** Reads Trading 212 again for this account; a string is why the check failed. */
  onCheck?: () => Promise<ConnectionEnvironment | string | undefined>;
}) {
  const [checked, setChecked] = useState<ConnectionEnvironment | null>(null);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const shown = latestConnection(connection, checked);
  if (!shown) return null;

  const check = async () => {
    if (!onCheck || busy || checking) return;
    setChecking(true);
    setProblem(null);
    try {
      const result = await onCheck();
      if (typeof result === "string") setProblem(result);
      else if (result) setChecked(result);
    } finally {
      setChecking(false);
    }
  };
  const configured = shown.status !== "not_configured";
  const refused = shown.status === "unauthorized" || shown.status === "unavailable";
  const tone = shown.status === "ok" ? "" : refused || shown.status === "missing" ? "warning" : "";
  return (
    <section className="dataPanel" aria-label={t("connectionTitle")}>
      <div className="pieHeader">
        <h2>{t("connectionTitle")}</h2>
        {configured && onCheck && (
          <button type="button" className="secondaryButton compactButton" aria-disabled={busy || checking || undefined} onClick={() => void check()}>
            {checking ? t("checking") : t(shown.status === "unchecked" ? "connectionCheck" : "connectionCheckAgain")}
          </button>
        )}
      </div>
      <div className={`notice ${tone} compactNotice`} role="status">
        <div className="noticeCopy"><span>{connectionHeadline(shown, t, locale)}</span></div>
      </div>
      {problem && (
        <div className="notice error compactNotice" role="alert">
          <div className="noticeCopy"><span>{problem}</span></div>
        </div>
      )}
      {shown.access.length > 0 && (
        <ul className="automationList" aria-label={t("connectionTitle")}>
          {shown.access.map((row) => {
            const { facts, hint } = accessDetails(row, t, locale);
            return (
              <li key={row.access}>
                <div className="automationRow">
                  <strong>{scopeText(row.access, t)}</strong>
                  <span className={`statusPill ${PILL_CLASS[row.status] ?? ""}`}>{t(STATUS_KEY[row.status])}</span>
                </div>
                {facts && <small>{facts}</small>}
                {hint && <small className="mutedInline">{hint}</small>}
              </li>
            );
          })}
        </ul>
      )}
      {configured && <p className="panelNote">{t("connectionWritesNote")}</p>}
    </section>
  );
}
