import { useState } from "react";
import type { AutomationOverview, PriceAlert } from "../../shared/automation";
import type { ConnectionEnvironment } from "../../shared/connection";
import { localeTag, type SupportedLocale } from "../i18n";
import { AccountAlertList, type AccountAlertRequest } from "../components/account-alerts";
import { AlertActions } from "../components/alerts";
import { BackupPanel, type BackupActions } from "../components/backup";
import { ConnectionPanel } from "../components/connection";
import { PlanList, type PlanRequest, type PlanSaveResult } from "../components/plans";
import { DetailRow, Icon, InstrumentName } from "../components/common";
import { amount, dateTime, num, pct } from "../lib/format";
import { instrumentCurrency, instrumentLabel, type InstrumentBook } from "../lib/instruments";
import { alertConditionLabel, fill, instrumentTypeLabel, listText, quoteProviderLabel, sentences, type Translator } from "../lib/messages";

/** A tax year's first day, MM-DD, as the locale writes a day of the year: "6 April", "4月6日". */
export function yearStartLabel(start: string, locale: SupportedLocale): string {
  const [month, day] = start.split("-").map(Number);
  if (!month || !day) return start;
  return new Intl.DateTimeFormat(localeTag(locale), { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(2001, month - 1, day)));
}

/** A day's-move alert's last change from the previous close, after the alert's other figures. */
export function alertDayText(alert: PriceAlert, t: Translator, locale: SupportedLocale): string {
  return alert.condition === "day_move" && alert.lastDayChange !== undefined ? ` · ${fill(t("alertDayChange"), { change: pct(alert.lastDayChange, locale, 2, { signed: true }) })}` : "";
}

/** How much of a day's budget is used, as a bar once there is a limit; 0 is no limit. */
function UsageMeter({ label, used, limit, format, t }: { label: string; used: number; limit: number; format: (value: number) => string; t: Translator }) {
  const share = limit > 0 ? Math.min(1, used / limit) : 0;
  return (
    <div className="usageMeter">
      <div className="usageMeterHead"><span>{label}</span><strong>{format(used)}{limit > 0 ? ` / ${format(limit)}` : ` · ${t("ruleNoLimit")}`}</strong></div>
      {limit > 0 && (
        <div className="usageMeterTrack" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={used} aria-valuetext={`${format(used)} / ${format(limit)}`}>
          <i className={share >= 1 ? "full" : share >= 0.8 ? "near" : undefined} style={{ width: `${share * 100}%` }} />
        </div>
      )}
    </div>
  );
}

/** The rules every order through TradePilot is checked against, and how much of today's budget is used. */
export function TradingRules({ data, book, locale, t }: { data: AutomationOverview; book?: InstrumentBook; locale: SupportedLocale; t: Translator }) {
  const { policy } = data;
  const sum = (value: number) => amount(value, data.currency, locale);
  const names = (tickers: string[]) => listText(tickers.map((ticker) => instrumentLabel(ticker, book).name), locale);
  const limit = (value: number | undefined, format: (value: number) => string) => (value ? format(value) : t("ruleNoLimit"));
  return (
    <section className="dataPanel" aria-label={t("tradingRulesTitle")}>
      <div className="pieHeader"><h2>{t("tradingRulesTitle")}</h2></div>
      <div className="usageMeters">
        <UsageMeter label={t("ordersToday")} used={data.usageToday.orders} limit={policy.dailyOrderLimit} format={(value) => num(value, locale, 0)} t={t} />
        <UsageMeter label={t("valueToday")} used={data.usageToday.notional} limit={policy.dailyNotionalLimit} format={sum} t={t} />
      </div>
      <div className="confirmationRows">
        <DetailRow label={t("policyRuleMaxPositionWeight")} value={policy.maxPositionWeight > 0 && policy.maxPositionWeight < 1 ? pct(policy.maxPositionWeight, locale) : t("ruleNoLimit")} />
        <DetailRow label={t("ruleMaxOrderValue")} value={limit(data.orderLimits?.notional, sum)} />
        <DetailRow label={t("ruleMaxOrderQuantity")} value={limit(data.orderLimits?.quantity, (value) => num(value, locale, 0))} />
        <DetailRow label={t("policyRuleAllowedTickers")} value={policy.allowedTickers.length ? names(policy.allowedTickers) : t("ruleAny")} />
        <DetailRow label={t("policyRuleBlockedTickers")} value={policy.blockedTickers.length ? names(policy.blockedTickers) : t("ruleNone")} />
        <DetailRow label={t("policyRuleAllowedTypes")} value={policy.allowedTypes.length ? listText(policy.allowedTypes.map((type) => instrumentTypeLabel(type, t)), locale) : t("ruleAny")} />
        <DetailRow label={t("policyRuleMarketClosed")} value={t(policy.marketOrdersWhenClosed ? "ruleMarketAnyTime" : "ruleMarketWaits")} />
        <DetailRow label={t("policyRuleReferenceAge")} value={policy.maxReferenceAgeSeconds > 0 ? fill(t("ruleReferenceNewer"), { seconds: String(policy.maxReferenceAgeSeconds) }) : t("policySkip")} />
      </div>
    </section>
  );
}

/** Alert prices are in the instrument's currency; percent conditions stay percentages. */
export function alertTarget(alert: PriceAlert, book: InstrumentBook | undefined, locale: SupportedLocale): string {
  return alert.price !== undefined ? amount(alert.price, instrumentCurrency(alert.ticker, book), locale) : `${num(alert.percent, locale, 2)}%`;
}

/** What a test message to each notification endpoint came back with. */
export interface NotifyTestResult { format: string; host: string; ok: boolean; status?: number; error?: string }

const FORMAT_LABEL: Record<string, string> = { slack: "Slack", discord: "Discord", telegram: "Telegram", ntfy: "ntfy", bark: "Bark", raw: "JSON" };

/** Where notifications go, in which language, and when they hold back. */
export function NotificationRows({ settings, t }: { settings: AutomationOverview["settings"]; t: Translator }) {
  const notifications = settings.notifications;
  const hour = (value: number) => `${String(value).padStart(2, "0")}:00`;
  const where = notifications
    ? `${[...new Set(notifications.formats)].map((format) => FORMAT_LABEL[format] ?? format).join(", ")} · ${notifications.locale === "zh-CN" ? "中文" : "English"}`
    : settings.webhook ? t("settingOn") : t("settingOff");
  return (
    <>
      <DetailRow label={t("settingWebhook")} value={where} />
      {notifications?.quietHours && <DetailRow label={t("settingQuietHours")} value={`${hour(notifications.quietHours.start)}–${hour(notifications.quietHours.end)} ${settings.timeZone ?? "UTC"}`} />}
    </>
  );
}

/** A test message to each notification endpoint, and what each answered. */
export function NotificationTest({ t, busy, onTest }: { t: Translator; busy: boolean; onTest: () => Promise<NotifyTestResult[] | undefined> }) {
  const [results, setResults] = useState<NotifyTestResult[] | undefined>();
  // While the test messages go out the button says so and a second press does nothing.
  const [sending, setSending] = useState(false);
  const send = () => {
    if (busy || sending) return;
    setSending(true);
    setResults(undefined);
    void onTest().then(setResults).finally(() => setSending(false));
  };
  return (
        <div className="notifyTest">
          <button type="button" className="secondaryButton compactButton" aria-disabled={busy || sending || undefined} title={t("notifyTestHint")}
            onClick={send}>{sending ? t("notifyTesting") : t("notifyTest")}</button>
          <div className="notifyResultsLive" aria-live="polite">
            {results && (
              <ul className="notifyResults">
                {results.map((item, index) => (
                  <li key={`${item.host}-${index}`} className={item.ok ? "ok" : "failed"}>
                    <Icon name={item.ok ? "check" : "alert"} />
                    <span>{FORMAT_LABEL[item.format] ?? item.format} · {item.host} · {item.ok ? t("notifyDelivered") : fill(t("notifyFailed"), { reason: item.status ? `HTTP ${item.status}` : item.error ?? "" })}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
  );
}

export function AutomationView({ data, book, locale, t, busy = false, onTestNotifications, onDeleteAlert, onRearmAlert, onSaveAccountAlert, onDeleteAccountAlert, onRearmAccountAlert, onSavePlan, onChangePlan, onSkipPlan, onDeletePlan, onReviewPlan, onCheckConnection, backup }: {
  data: AutomationOverview;
  book?: InstrumentBook;
  locale: SupportedLocale;
  t: Translator;
  busy?: boolean;
  onTestNotifications?: () => Promise<NotifyTestResult[] | undefined>;
  onDeleteAlert?: (alertId: string) => void;
  onRearmAlert?: (alertId: string) => void;
  onSaveAccountAlert?: (request: AccountAlertRequest) => Promise<boolean>;
  onDeleteAccountAlert?: (alertId: string) => void;
  onRearmAccountAlert?: (alertId: string) => void;
  /** Given where the account can be written to. */
  onSavePlan?: (request: PlanRequest) => Promise<PlanSaveResult>;
  onChangePlan?: (planId: string, changes: Partial<PlanRequest> & { paused?: boolean }, inForm?: boolean) => Promise<PlanSaveResult>;
  onSkipPlan?: (planId: string) => void;
  onDeletePlan?: (planId: string) => void;
  onReviewPlan?: (planId: string) => void;
  /** Checks this account's API key and its permissions again; a string is why the check failed. */
  onCheckConnection?: () => Promise<ConnectionEnvironment | string | undefined>;
  /** Save this account's TradePilot data as a file, or restore one. */
  backup?: BackupActions;
}) {
  const on = (value: boolean) => (value ? t("settingOn") : t("settingOff"));
  const sum = (value: number | undefined) => amount(value, data.currency, locale);
  const price = (ticker: string, value: number | undefined) => amount(value, instrumentCurrency(ticker, book), locale);
  return (
    <main className="contentStack">
      <section className="dataPanel" aria-label={t("automationTitle")}>
        <div className="pieHeader"><h2>{t("automationTitle")}</h2></div>
        <div className="confirmationRows">
          <DetailRow label={t("settingDemoAutomation")} value={on(data.settings.demoAutomation)} />
          <DetailRow label={t("settingLinking")} value={on(data.settings.protectiveLinking)} />
          <DetailRow label={t("settingOrderWatch")} value={on(data.settings.orderWatch)} />
          <NotificationRows settings={data.settings} t={t} />
          <DetailRow label={t("settingDigest")} value={data.settings.digestHour === null ? t("settingOff") : `${String(data.settings.digestHour).padStart(2, "0")}:00 ${data.settings.digestTimeZone ?? "UTC"}`} />
          {data.settings.reports?.length ? <DetailRow label={t("settingReports")} value={listText(data.settings.reports.map((kind) => t(kind === "weekly" ? "reportWeekly" : "reportMonthly")), locale)} /> : null}
          <DetailRow label={t("settingTimeZone")} value={data.settings.timeZone ?? "UTC"} />
          {data.settings.taxYearStart && <DetailRow label={t("settingTaxYear")} value={yearStartLabel(data.settings.taxYearStart, locale)} />}
          <DetailRow label={t("settingQuotes")} value={quoteProviderLabel(data.settings.quoteProvider, t)} />
        </div>
        {data.settings.webhook && onTestNotifications && <NotificationTest t={t} busy={busy} onTest={onTestNotifications} />}
      </section>
      <TradingRules data={data} book={book} locale={locale} t={t} />

      <PlanList plans={data.plans} environment={data.environment} {...(data.currency ? { currency: data.currency } : {})} hasTargets={Boolean(data.targets)} {...(data.settings.timeZone ? { defaultZone: data.settings.timeZone } : {})} {...(book ? { book } : {})}
        locale={locale} t={t} busy={busy} {...(onSavePlan ? { onSave: onSavePlan } : {})} {...(onChangePlan ? { onChange: onChangePlan } : {})}
        {...(onSkipPlan ? { onSkip: onSkipPlan } : {})} {...(onDeletePlan ? { onDelete: onDeletePlan } : {})} {...(onReviewPlan ? { onReview: onReviewPlan } : {})} />

      <section className="dataPanel" aria-label={t("alertsTitle")}>
        <div className="pieHeader"><h2>{t("alertsTitle")}</h2></div>
        {data.alerts.length === 0 ? <div className="emptyState compact">{t("automationNoAlerts")}</div> : (
          <ul className="automationList">
            {data.alerts.map((alert) => (
              <li key={alert.id}>
                <div className="automationRow">
                  <InstrumentName ticker={alert.ticker} book={book} />
                  <span className={`statusPill ${alert.triggeredAt ? "fired" : ""}`}>{alert.triggeredAt ? t("alertTriggered") : t("alertArmed")}</span>
                </div>
                <small>{alertConditionLabel(alert.condition, t)} {alertTarget(alert, book, locale)}{alert.lastPrice !== undefined ? ` · ${t("lastPrice")} ${price(alert.ticker, alert.lastPrice)}` : ""}{alert.highWatermark !== undefined ? ` · ${t("highWatermark")} ${price(alert.ticker, alert.highWatermark)}` : ""}{alertDayText(alert, t, locale)}</small>
                {alert.triggeredAt && <small>{dateTime(alert.triggeredAt, locale)} · {price(alert.ticker, alert.triggeredPrice)}{alert.condition === "day_move" ? ` · ${t("alertDayAgain")}` : ""}</small>}
                {alert.note && <small className="mutedInline">{alert.note}</small>}
                {onDeleteAlert && onRearmAlert && <AlertActions alert={alert} t={t} busy={busy} onRearm={onRearmAlert} onDelete={onDeleteAlert} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <AccountAlertList alerts={data.accountAlerts ?? []} {...(data.currency ? { currency: data.currency } : {})} now={data.account ?? {}} locale={locale} t={t} busy={busy}
        {...(onSaveAccountAlert ? { onSave: onSaveAccountAlert } : {})} {...(onDeleteAccountAlert ? { onDelete: onDeleteAccountAlert } : {})} {...(onRearmAccountAlert ? { onRearm: onRearmAccountAlert } : {})} />

      {data.targets && (
        <section className="dataPanel" aria-label={t("targetsTitle")}>
          <div className="pieHeader"><h2>{t("targetsTitle")}</h2></div>
          <ul className="automationList">
            {data.targets.targets.map((target) => (
              <li key={target.ticker}>
                <div className="automationRow"><InstrumentName ticker={target.ticker} book={book} /><strong>{pct(target.weight, locale)}</strong></div>
              </li>
            ))}
            <li>
              <div className="automationRow"><strong>{instrumentTypeLabel("CASH", t)}</strong><strong>{pct(data.targets.cashWeight, locale)}</strong></div>
            </li>
          </ul>
          <p className="panelNote">{sentences(locale, [fill(t("targetsNote"), { points: num(data.targets.driftThreshold * 100, locale, 1), date: dateTime(data.targets.updatedAt, locale) }), t(data.targets.sellUntargeted ? "targetsSellUntargeted" : "targetsKeepUntargeted")])}</p>
        </section>
      )}

      <section className="dataPanel" aria-label={t("linksTitle")}>
        <div className="pieHeader"><h2>{t("linksTitle")}</h2></div>
        {data.links.length === 0 ? <div className="emptyState compact">{data.settings.protectiveLinking ? t("noLinks") : t("noLinksOff")}</div> : (
          <ul className="automationList">
            {data.links.map((link) => (
              <li key={link.id}>
                <div className="automationRow"><InstrumentName ticker={link.ticker} book={book} /><small>{dateTime(link.createdAt, locale)}</small></div>
                <small>{link.orders.map((order) => `${order.role === "stop_loss" ? t("stopLoss") : t("takeProfit")} #${order.orderId}`).join(" · ")}</small>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConnectionPanel {...(data.connection ? { connection: data.connection } : {})} locale={locale} t={t} busy={busy} {...(onCheckConnection ? { onCheck: onCheckConnection } : {})} />

      {backup && <BackupPanel environment={data.environment} locale={locale} t={t} busy={busy} {...backup} />}
    </main>
  );
}
