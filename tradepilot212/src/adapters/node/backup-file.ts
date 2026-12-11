// The backup file `pnpm backup` writes (backup-cli.ts): its text and its permissions.

import fs from "node:fs/promises";
import { MAX_BACKUP_BYTES, utf8Length, type BackupDocument } from "../../shared/backup.js";

/** The backup as a file's text: indented to read, unless that would make it larger than a restore reads. */
export function backupFileText(backup: BackupDocument): string {
  const indented = `${JSON.stringify(backup, null, 2)}\n`;
  return utf8Length(indented) <= MAX_BACKUP_BYTES ? indented : `${JSON.stringify(backup)}\n`;
}

/**
 * Write a backup readable by its owner alone: it holds notes, plans and account values. A file already there keeps its
 * permissions when written over, so they are set before anything goes in.
 */
export async function writePrivateFile(file: string, text: string): Promise<void> {
  const handle = await fs.open(file, "w", 0o600);
  try {
    await handle.chmod(0o600);
    await handle.writeFile(text, "utf8");
  } finally {
    await handle.close();
  }
}
