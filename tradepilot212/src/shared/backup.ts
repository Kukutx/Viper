// A backup of TradePilot's own data for one account: what exists only in its store and that Trading 212 has no copy of
// (journal notes, target weights, the watchlist, the goal, plans, alerts and the daily account value). A restore is
// looked at first (a dry run that counts what it would add, replace, leave or remove) and then applied.

import type { TradingEnvironment } from "./contracts.js";

export const BACKUP_FORMAT = "tradepilot212-backup";
/** The document's layout; a restore refuses one it does not know. */
export const BACKUP_SCHEMA_VERSION = 1;

/**
 * The largest backup a restore reads, in bytes of its JSON text (UTF-8): more than the largest export, a full journal
 * written in Chinese included. The one limit: the widget checks a file against it, a restore refuses a larger one, and
 * the MCP endpoints take a request big enough to carry one (core/mcp.ts, MAX_MCP_REQUEST_BYTES).
 */
export const MAX_BACKUP_BYTES = 16_000_000;

/** The bytes `text` takes as UTF-8, counted without encoding it. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    // A surrogate pair is one character of four bytes; a lone surrogate is written as U+FFFD, three bytes.
    else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length && (text.charCodeAt(index + 1) & 0xfc00) === 0xdc00) { bytes += 4; index += 1; }
    else bytes += 3;
  }
  return bytes;
}

/** What a backup holds, in the order it lists it. */
export const BACKUP_KINDS = ["journal", "targets", "goal", "watchlist", "plans", "priceAlerts", "accountAlerts", "listingAlert", "valueHistory"] as const;
export type BackupKind = (typeof BACKUP_KINDS)[number];

/** merge keeps what the backup leaves out; replace removes it (but never a recorded day of the account value). */
export type BackupMode = "merge" | "replace";

export interface BackupDocument {
  format: typeof BACKUP_FORMAT;
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  app: { name: string; version: string };
  /** The account the data is of. */
  environment: TradingEnvironment;
  /** Made from the simulated account (TRADEPILOT_SAMPLE_DATA). */
  sampleData?: boolean;
  /** Each kind is a list; the targets, the goal and the listing alert have at most one entry. A kind left out is not restored. */
  data: Partial<Record<BackupKind, unknown[]>>;
}

export interface BackupExport {
  kind: "backup_export";
  environment: TradingEnvironment;
  /** A name to save it under. */
  fileName: string;
  counts: Record<BackupKind, number>;
  /** Stored entries left out because they did not pass the checks a restore makes. */
  leftOut?: number;
  backup: BackupDocument;
  timestamp: string;
}

/** What a restore does to one kind. */
export interface BackupKindReport {
  name: BackupKind;
  /** Entries of this kind in the backup. */
  inBackup: number;
  /** Not on this server yet. */
  added: number;
  /** On this server already, differently: the backup's copy replaces it (for the account value, a later reading of the day). */
  overwritten: number;
  /** On this server already, the same. */
  unchanged: number;
  /** Left out: over a limit, not allowed here, or (account value) this server's reading of the day is later. */
  skipped: number;
  /** On this server and not in the backup, removed by a replace. */
  removed: number;
}

export type BackupNoteCode =
  /** Restored into the other account than the one it was made from. */
  | "other_environment"
  /** Plans that ran unattended no longer do; turn it on again on a Demo plan. */
  | "auto_execute_off"
  /** Plans whose next run had passed are due at their next date from now. */
  | "plans_rescheduled"
  /** This server has no order tools, so plans are left as they are. */
  | "plans_need_order_tools"
  /** More than the store keeps of this kind. */
  | "over_limit"
  /** The id was in use in the other account, so the entry gets a new one. */
  | "new_ids"
  /** Notes moved to the other account no longer point to an order of the first. */
  | "order_links_dropped"
  /** The account already has another note on that order. */
  | "order_has_note"
  /** Days older than the record keeps (about six years). */
  | "old_days"
  /** Days the account recorded later than the backup did, kept as they are. */
  | "newer_days"
  /** Days recorded from another Trading 212 account than this server's record, left out: this server's days stay. */
  | "other_account_days"
  /** The account value is left out: the backup is of another account (the other environment, or sample data). */
  | "days_other_environment"
  /** A replace keeps the recorded days the backup does not have. */
  | "days_kept"
  /** Made from the simulated account. */
  | "sample_data"
  /** Kinds the backup does not have, left as they are. */
  | "kinds_missing";

export interface BackupNote {
  code: BackupNoteCode;
  kind?: BackupKind;
  count?: number;
}

export interface BackupImportReport {
  kind: "backup_preview" | "backup_import";
  /** The account restored into. */
  environment: TradingEnvironment;
  /** The backup: its account, when it was made and by which version. */
  from: { environment: TradingEnvironment; exportedAt: string; appVersion: string; sampleData?: boolean };
  mode: BackupMode;
  /** The backup is of the other account: a restore needs allowOtherEnvironment. */
  crossEnvironment: boolean;
  /** Whether anything was written (false for a dry run). */
  applied: boolean;
  kinds: BackupKindReport[];
  notes: BackupNote[];
  timestamp: string;
}

/** Entries the restore would write or remove, over every kind. */
export function backupChanges(report: Pick<BackupImportReport, "kinds">): number {
  return report.kinds.reduce((sum, row) => sum + row.added + row.overwritten + row.removed, 0);
}
