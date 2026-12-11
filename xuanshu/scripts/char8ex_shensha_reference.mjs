// Reference 神煞 from @lunisolar/plugin-char8ex for scripts/eval_crosscheck.py.
// Reads JSON lines {pillars: {year, month, day, hour}} (each pillar a 干支 such as '庚午') on stdin and writes one JSON
// line per query: {natal: {star: [pillar, ...]}}, the stars the plugin puts on the four pillars, under its own names.
// Install the pinned version with `npm install --prefix docs/evals`; eval_crosscheck.py points NODE_PATH at
// docs/evals/node_modules.
//
// The plugin computes its stars in the Char8Ex class from four sexagenary pillars it normally takes from a lunisolar
// date. Here the class gets the same four pillars XuanShu has, built as plain objects (stem, branch and sexagenary
// index, 甲 = 0, 子 = 0, 甲子 = 0, as the plugin numbers them), so both sides read identical pillars; the lunisolar
// core is not used. These objects carry no Na Yin phase and no season, so the plugin's stars that read those (帝座,
// 天赦, 天喜 and a few others) come out meaningless; eval_crosscheck.py compares only stars read from stems and branches.
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const entry = join(process.env.NODE_PATH, '@lunisolar', 'plugin-char8ex', 'dist', 'index.mjs');
const { Char8Ex } = await import(pathToFileURL(entry).href);

const STEMS = '甲乙丙丁戊己庚辛壬癸', BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
const KEYS = ['year', 'month', 'day', 'hour'];
const config = { lang: 'zh' };

function pillar(text) {
  const stem = STEMS.indexOf(text[0]), branch = BRANCHES.indexOf(text[1]);
  const value = [...Array(60).keys()].find(i => i % 10 === stem && i % 12 === branch);
  return {
    stem: { value: stem, name: text[0] }, branch: { value: branch, name: text[1] }, value, name: text,
    takeSound: '', takeSoundE5: { valueOf: () => 0 }, missing: [],
    valueOf: () => value, toString: () => text,
  };
}

const rows = readFileSync(0, 'utf8').split('\n').filter(Boolean).map(line => {
  const q = JSON.parse(line);
  const char8 = Object.fromEntries(KEYS.map(key => [key, pillar(q.pillars[key])]));
  char8.me = char8.day.stem;
  char8.getConfig = () => config;
  const lsr = { char8, getConfig: () => config, getSeasonIndex: () => 0 };
  const chart = new Char8Ex(lsr, 1);
  const natal = {};
  KEYS.forEach(key => chart[key].gods.forEach(god => { (natal[god.key] ||= []).push(key); }));
  return JSON.stringify({ natal });
});
process.stdout.write(rows.join('\n') + '\n');
