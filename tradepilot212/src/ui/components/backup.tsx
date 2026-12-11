// A backup of TradePilot's own data for the account on the automation page: save it as a file, or restore one. A
// restore is a dry run first: it says per kind what it would add, replace, leave or remove, and writes only after the
// reader confirms. Nothing here trades; the server never restores a plan that runs unattended.

import { useRef, useState } from "react";
import { BACKUP_KINDS, backupChanges, MAX_BACKUP_BYTES, type BackupDocument, type BackupImportReport, type BackupKind, type BackupKindReport, type BackupMode, type BackupNote } from "../../shared/backup";
import type { TradingEnvironment } from "../../shared/contracts";
import type { SupportedLocale } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { dateTime, num } from "../lib/format";
import { envLabel, fill, sentences, type Translator } from "../lib/messages";
import { Choices, Field } from "./common";


const KIND_KEY: Record<BackupKind, MessageKey> = {
  journal: "backupKindJournal",
  targets: "backupKindTargets",
  goal: "backupKindGoal",
  watchlist: "backupKindWatchlist",
  plans: "backupKindPlans",
  priceAlerts: "backupKindPriceAlerts",
  accountAlerts: "backupKindAccountAlerts",
  listingAlert: "backupKindListingAlert",
  valueHistory: "backupKindValueHistory",
};

const NOTE_KEY: Record<Exclude<BackupNote["code"], "other_environment">, MessageKey> = {
  auto_execute_off: "backupNoteAutoExecuteOff",
  plans_rescheduled: "backupNotePlansRescheduled",
  plans_need_order_tools: "backupNotePlansNeedOrderTools",
  over_limit: "backupNoteOverLimit",
  new_ids: "backupNoteNewIds",
  order_links_dropped: "backupNoteOrderLinksDropped",
  order_has_note: "backupNoteOrderHasNote",
  old_days: "backupNoteOldDays",
  newer_days: "backupNoteNewerDays",
  other_account_days: "backupNoteOtherAccountDays",
  days_other_environment: "backupNoteDaysOtherEnvironment",
  days_kept: "backupNoteDaysKept",
  sample_data: "backupNoteSampleData",
  kinds_missing: "backupNoteKindsMissing",
};

export const backupKindLabel = (kind: BackupKind, t: Translator) => t(KIND_KEY[kind]);

/**
 * The saved file's text: compact JSON, as a restore sends it back through manage_backup. Indented, a large backup would
 * grow past what a restore reads.
 */
export const backupFileContents = (backup: BackupDocument) => `${JSON.stringify(backup)}\n`;

/** What a restore does to one kind, in a line: "3 new · 1 replaced · 12 unchanged". */
export function backupRowText(row: BackupKindReport, t: Translator, locale: SupportedLocale): string {
  const count = (value: number) => num(value, locale, 0);
  return [
    fill(t("backupInBackup"), { count: count(row.inBackup) }),
    ...([["added", "backupAdded"], ["overwritten", "backupOverwritten"], ["unchanged", "backupUnchanged"], ["skipped", "backupSkipped"], ["removed", "backupRemoved"]] as const)
      .filter(([field]) => row[field] > 0).map(([field, key]) => fill(t(key), { count: count(row[field]) })),
  ].join(" · ");
}

/** The report's notes, in the reader's words; the other account is said beside its tick box instead. */
export function backupNoteTexts(report: Pick<BackupImportReport, "notes">, t: Translator): string[] {
  return report.notes.flatMap((note) => (note.code === "other_environment" ? [] : [fill(t(NOTE_KEY[note.code]), { kind: note.kind ? backupKindLabel(note.kind, t) : "" })]));
}

/** What a restore did, in a sentence. */
export function backupDoneText(report: BackupImportReport, t: Translator, locale: SupportedLocale): string {
  const total = (field: "added" | "overwritten" | "removed") => num(report.kinds.reduce((sum, row) => sum + row[field], 0), locale, 0);
  return fill(t("backupRestored"), { environment: envLabel(report.environment, t), added: total("added"), overwritten: total("overwritten"), removed: total("removed") });
}

interface Picked { name: string; content: string }
export type BackupStatus = { tone: "success" | "info" | "error"; text: string };

export interface BackupActions {
  /** Where the host takes a file to save: resolves with what to say, the file's name or why not. */
  onExport?: () => Promise<BackupStatus>;
  /** The dry run; a string is why it failed. */
  onPreview: (content: string, mode: BackupMode) => Promise<BackupImportReport | string>;
  onRestore: (content: string, mode: BackupMode, allowOtherEnvironment: boolean) => Promise<BackupImportReport | string>;
}

export function BackupPanel({ environment, locale, t, busy, onExport, onPreview, onRestore }: BackupActions & {
  /** The account the page shows, which a restore goes into. */
  environment: TradingEnvironment;
  locale: SupportedLocale;
  t: Translator;
  busy: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [mode, setMode] = useState<BackupMode>("merge");
  const [preview, setPreview] = useState<BackupImportReport | null>(null);
  const [allowOther, setAllowOther] = useState(false);
  const [status, setStatus] = useState<BackupStatus | null>(null);
  // A check that failed keeps the file chosen, so it can be checked again without picking it anew.
  const [failed, setFailed] = useState(false);

  const reset = () => { setPicked(null); setPreview(null); setAllowOther(false); setMode("merge"); setFailed(false); };
  const look = async (file: Picked, next: BackupMode) => {
    setFailed(false);
    const report = await onPreview(file.content, next);
    if (typeof report === "string") { setPreview(null); setFailed(true); setStatus({ tone: "error", text: report }); return; }
    setPreview(report);
  };
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setStatus(null);
    if (file.size > MAX_BACKUP_BYTES) { setStatus({ tone: "error", text: fill(t("backupFileTooLarge"), { max: num(MAX_BACKUP_BYTES / 1_000_000, locale, 0) }) }); return; }
    let content: string;
    try {
      content = await file.text();
    } catch {
      setStatus({ tone: "error", text: t("backupFileUnreadable") });
      return;
    }
    const next = { name: file.name, content };
    setPicked(next);
    setMode("merge");
    setAllowOther(false);
    await look(next, "merge");
  };
  const restore = async () => {
    if (!picked || !preview || busy) return;
    const report = await onRestore(picked.content, mode, preview.crossEnvironment && allowOther);
    if (typeof report === "string") { setStatus({ tone: "error", text: report }); return; }
    reset();
    setStatus({ tone: "success", text: backupDoneText(report, t, locale) });
  };

  const rows = preview ? BACKUP_KINDS.map((kind) => preview.kinds.find((row) => row.name === kind)!).filter((row) => row && (row.inBackup > 0 || row.removed > 0)) : [];
  const changes = preview ? backupChanges(preview) : 0;
  const blocked = Boolean(preview?.crossEnvironment && !allowOther);
  const notes = preview ? backupNoteTexts(preview, t) : [];
  return (
    <section className="dataPanel backupPanel" aria-label={t("backupTitle")}>
      <div className="pieHeader">
        <h2>{t("backupTitle")}</h2>
        {!picked && (
          <div className="backupActions">
            {onExport && <button type="button" className="secondaryButton compactButton" aria-disabled={busy || undefined}
              onClick={() => { if (!busy) { setStatus(null); void onExport().then(setStatus); } }}>{t("backupExport")}</button>}
            <button type="button" className="secondaryButton compactButton" aria-disabled={busy || undefined} data-reveals="form"
              onClick={() => { if (!busy) input.current?.click(); }}>{t("backupRestore")}</button>
          </div>
        )}
      </div>
      {/* The browser's own file control stays out of sight; the button above opens its window. */}
      <input ref={input} type="file" accept=".json,application/json" hidden tabIndex={-1} aria-hidden="true"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void choose(file); }} />
      {!picked && <p className="panelNote">{sentences(locale, [t("backupNote"), onExport ? undefined : t("backupNoSave"), t("backupPickHint")])}</p>}
      {status && (
        <div className={`notice ${status.tone === "info" ? "" : status.tone} compactNotice`} role={status.tone === "error" ? "alert" : "status"}>
          <div className="noticeCopy"><span>{status.text}</span></div>
        </div>
      )}
      {picked && !preview && !failed && <div className="emptyState compact" role="status">{t("backupReading")}</div>}
      {picked && !preview && failed && (
        <div className="alertForm backupPreview">
          <h3 className="backupFile">{fill(t("backupPreviewTitle"), { name: picked.name })}</h3>
          <div className="alertFormActions">
            <button type="button" className="secondaryButton" onClick={() => { reset(); setStatus(null); }}>{t("cancel")}</button>
            <button type="button" className="primaryButton" aria-disabled={busy || undefined} onClick={() => { if (!busy) { setStatus(null); void look(picked, mode); } }}>{t("retry")}</button>
          </div>
        </div>
      )}
      {picked && preview && (
        <form className="alertForm backupPreview" noValidate onSubmit={(event) => { event.preventDefault(); void restore(); }}>
          <h3 className="backupFile">{fill(t("backupPreviewTitle"), { name: picked.name })}</h3>
          <p className="panelNote">{fill(t("backupFrom"), { environment: envLabel(preview.from.environment, t), date: dateTime(preview.from.exportedAt, locale), version: preview.from.appVersion })}</p>
          <Field label={t("backupMode")} group hint={t(mode === "merge" ? "backupModeMergeHint" : "backupModeReplaceHint")}>
            {(props) => <Choices {...props} value={mode} options={[["merge", t("backupModeMerge")], ["replace", t("backupModeReplace")]]}
              onChange={(next) => { if (busy || next === mode) return; setMode(next); void look(picked, next); }} />}
          </Field>
          {rows.length ? (
            <ul className="automationList backupRows" aria-label={t("backupWouldDo")}>
              {rows.map((row) => (
                <li key={row.name}>
                  <div className="automationRow"><strong>{backupKindLabel(row.name, t)}</strong></div>
                  <small>{backupRowText(row, t, locale)}</small>
                </li>
              ))}
            </ul>
          ) : <div className="emptyState compact">{t("backupEmpty")}</div>}
          {notes.length > 0 && <ul className="backupNotes">{notes.map((text) => <li key={text}>{text}</li>)}</ul>}
          {preview.crossEnvironment && (
            <label className="liveAck">
              <input type="checkbox" checked={allowOther} onChange={(event) => setAllowOther(event.target.checked)} />
              <span>{sentences(locale, [fill(t("backupOtherEnvironment"), { from: envLabel(preview.from.environment, t), to: envLabel(environment, t) }), fill(t("backupAllowOther"), { to: envLabel(environment, t) })])}</span>
            </label>
          )}
          {!changes && rows.length > 0 && <p className="panelNote">{t("backupNothingToChange")}</p>}
          <div className="alertFormActions">
            <button type="button" className="secondaryButton" onClick={() => { reset(); setStatus(null); }}>{t("cancel")}</button>
            <button type="submit" className={mode === "replace" ? "dangerButton" : "primaryButton"} aria-disabled={busy || blocked || !changes || undefined}>
              {busy ? t("processing") : t(mode === "replace" ? "backupConfirmReplace" : "backupConfirm")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
