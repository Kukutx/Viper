import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_BACKUP_BYTES, type BackupDocument } from "../../shared/backup.js";
import { backupFileText, writePrivateFile } from "./backup-file.js";

const backup = (pad = "") => ({ format: "tradepilot212-backup", schemaVersion: 1, exportedAt: "2026-12-11T10:00:00.000Z", app: { name: "TradePilot 212", version: "2.102.0" }, environment: "demo", data: { journal: [] }, ...(pad ? { pad } : {}) }) as BackupDocument;

describe("the backup file", () => {
  it.skipIf(process.platform === "win32")("is readable by its owner alone, a file it writes over included", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tp-backup-"));
    const file = path.join(dir, "backup.json");
    await fs.writeFile(file, "old", { mode: 0o644 });
    await fs.chmod(file, 0o644);
    await writePrivateFile(file, "new\n");
    expect((await fs.stat(file)).mode & 0o777).toBe(0o600);
    expect(await fs.readFile(file, "utf8")).toBe("new\n");
    await writePrivateFile(path.join(dir, "fresh.json"), "x");
    expect((await fs.stat(path.join(dir, "fresh.json"))).mode & 0o777).toBe(0o600);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("is indented to read, unless that would make it larger than a restore reads", () => {
    expect(backupFileText(backup())).toBe(`${JSON.stringify(backup(), null, 2)}\n`);
    // Just under the limit compact: indented it would pass it.
    const overhead = JSON.stringify(backup("x")).length + 1;
    const near = backup("x".repeat(MAX_BACKUP_BYTES - overhead - 4));
    expect(`${JSON.stringify(near, null, 2)}\n`.length).toBeGreaterThan(MAX_BACKUP_BYTES);
    expect(backupFileText(near)).toBe(`${JSON.stringify(near)}\n`);
    expect(backupFileText(near).length).toBeLessThanOrEqual(MAX_BACKUP_BYTES);
  });
});
