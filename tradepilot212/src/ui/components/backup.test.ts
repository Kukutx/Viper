import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BackupImportReport } from "../../shared/backup";
import { createTranslator } from "../i18n";
import { backupDoneText, backupNoteTexts, BackupPanel, backupRowText } from "./backup";

const en = createTranslator("en");
const zh = createTranslator("zh-CN");
const report: BackupImportReport = {
  kind: "backup_import", environment: "demo", from: { environment: "live", exportedAt: "2026-12-01T10:00:00.000Z", appVersion: "2.101.0" }, mode: "merge",
  crossEnvironment: true, applied: true, timestamp: "2026-12-11T10:00:00.000Z",
  kinds: [
    { name: "journal", inBackup: 3, added: 2, overwritten: 0, unchanged: 1, skipped: 0, removed: 0 },
    { name: "plans", inBackup: 1, added: 0, overwritten: 1, unchanged: 0, skipped: 0, removed: 2 },
  ],
  notes: [{ code: "other_environment", count: 1 }, { code: "auto_execute_off", kind: "plans", count: 1 }, { code: "new_ids", kind: "journal", count: 2 }],
};

describe("the backup panel", () => {
  it("says per kind what a restore does, leaving out what it does not", () => {
    expect(backupRowText(report.kinds[0]!, en, "en")).toBe("3 in the backup · 2 new · 1 unchanged");
    expect(backupRowText(report.kinds[1]!, zh, "zh-CN")).toBe("备份中 1 条 · 替换 1 · 删除 2");
  });

  it("gives the notes in the reader's words, the other account said beside its tick box instead", () => {
    const notes = backupNoteTexts(report, en);
    expect(notes).toHaveLength(2);
    expect(notes[1]).toContain("Journal notes");
    expect(backupDoneText(report, en, "en")).toContain("2 new, 1 replaced, 2 removed");
  });

  it("offers saving only where the host takes a file, and opens the file window from its own button", () => {
    const panel = (onExport?: () => Promise<{ tone: "success"; text: string }>) => renderToStaticMarkup(createElement(BackupPanel, {
      environment: "demo", locale: "en", t: en, busy: false, onPreview: async () => "", onRestore: async () => "", ...(onExport ? { onExport } : {}),
    }));
    const withSave = panel(async () => ({ tone: "success", text: "" }));
    expect(withSave).toContain(">Save backup</button>");
    expect(withSave).toContain('data-reveals="form">Restore from file</button>');
    // The browser's own file control is never shown.
    expect(withSave).toMatch(/<input type="file"[^>]* hidden=""/);
    const without = panel();
    expect(without).not.toContain("Save backup");
    expect(without).toContain("manage_backup");
  });
});
