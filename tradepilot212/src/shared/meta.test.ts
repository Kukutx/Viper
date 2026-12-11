import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_META } from "./meta.js";

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

describe("the app's version", () => {
  // package.json is the version; everything that states it again must agree, so a release cannot ship two.
  const version = (JSON.parse(read("package.json")) as { version: string }).version;

  it("is package.json's in the server's metadata, the Claude plugin's manifest and the changelog's newest entry", () => {
    expect(APP_META.version).toBe(version);
    expect((JSON.parse(read(".claude-plugin/plugin.json")) as { version: string }).version).toBe(version);
    expect(/^## (\S+)/m.exec(read("CHANGELOG.md"))?.[1]).toBe(version);
  });
});
