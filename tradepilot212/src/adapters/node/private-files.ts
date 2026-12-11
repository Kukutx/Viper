// Files the Node servers keep for their one user: the state and history ledger with their backup and lock, and the
// audit log. They hold confirmation tokens, plans, notes and order details, so each file is the owner's alone (0600)
// and a folder TradePilot makes is too (0700). On Windows these modes mean little; the folder's own access list applies.

import fs from "node:fs/promises";
import path from "node:path";

export const PRIVATE_DIR_MODE = 0o700;
export const PRIVATE_FILE_MODE = 0o600;

/**
 * Makes the folder (and any parent missing) readable by its owner alone. `narrow` also narrows a folder that is there
 * already: only for a folder TradePilot names itself (~/.tradepilot212, the HTTP server's .data), never one the user
 * chose, which may hold other things. Best effort: a folder another user owns keeps its permissions.
 */
export async function ensurePrivateDir(dir: string, { narrow = false }: { narrow?: boolean } = {}): Promise<void> {
  await fs.mkdir(dir, { recursive: true, mode: PRIVATE_DIR_MODE });
  if (narrow) await fs.chmod(dir, PRIVATE_DIR_MODE).catch(() => {});
}

/** Narrows a file written before files were made private, best effort; a missing file is left missing. */
export async function narrowFile(file: string): Promise<void> {
  await fs.chmod(file, PRIVATE_FILE_MODE).catch(() => {});
}

/**
 * The audit log (`audit.jsonl` in `dir`), one JSON line per event. Created readable by its owner alone, and a log from
 * before that is narrowed the first time this process writes to it. A failed write is reported, never thrown.
 */
export function createAuditLog(dir: string, report: (message: string, error: unknown) => void) {
  const file = path.join(dir, "audit.jsonl");
  let narrowed = false;
  return async (event: string, details: Record<string, unknown>): Promise<void> => {
    try {
      await fs.mkdir(dir, { recursive: true, mode: PRIVATE_DIR_MODE });
      await fs.appendFile(file, `${JSON.stringify({ ts: new Date().toISOString(), event, ...details })}\n`, { mode: PRIVATE_FILE_MODE });
      if (!narrowed) { narrowed = true; await narrowFile(file); }
    } catch (error) {
      report("Audit write failed", error);
    }
  };
}
