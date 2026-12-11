import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
const modules = (dir: string) => readdirSync(new URL(`../${dir}/`, import.meta.url)).filter((name) => /\.tsx?$/.test(name) && !name.includes(".test."));

describe("docs/ARCHITECTURE.md's source layout", () => {
  it("names every core and app module and every adapter, in English and Chinese", () => {
    const names = [...modules("core"), ...modules("app"), ...readdirSync(new URL("../adapters/", import.meta.url)).map((name) => `${name}/`)];
    for (const file of ["docs/ARCHITECTURE.md", "docs/zh-CN/ARCHITECTURE.md"]) {
      const text = read(file);
      const tree = text.slice(text.indexOf("```text\nsrc/"), text.indexOf("```", text.indexOf("```text\nsrc/") + 8));
      expect(names.filter((name) => !tree.includes(name)), file).toEqual([]);
    }
  });
});
