// Builds the table in the README from the saved runs, so no number is typed by hand. node reuse/table.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), readme = path.join(here, '..', 'README.md');
const rows = fs.readdirSync(path.join(here, 'runs')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(here, 'runs', f), 'utf8')));
const mid = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const out = ['| Task | Saved workflow | Right verdict | Passes our checker | Time, middle (range) | Turns, middle |', '| --- | --- | --- | --- | --- | --- |'];
for (const [task, label] of [['full', 'Detailed: every step spelled out'], ['short', 'Short: only what broke']]) for (const mode of ['cold', 'saved']) {
  const r = rows.filter((x) => (x.task ?? 'full') === task && x.mode === mode); if (!r.length) continue;
  const graded = r.filter((x) => x.proven !== undefined), sec = r.map((x) => x.seconds);
  out.push(`| ${label} | ${mode === 'cold' ? 'No' : 'Yes'} | ${r.filter((x) => x.right).length} of ${r.length} | ${graded.length ? `${graded.filter((x) => x.proven).length} of ${graded.length}` : 'not graded'} | ${Math.round(mid(sec))} s (${Math.min(...sec)} to ${Math.max(...sec)}) | ${mid(r.map((x) => x.turns))} |`);
}
const text = out.join('\n'), s = fs.readFileSync(readme, 'utf8'); console.log(text);
if (s.includes('<!--RUNS-->')) fs.writeFileSync(readme, s.replace(/<!--RUNS-->[\s\S]*?<!--\/RUNS-->/, () => `<!--RUNS-->\n${text}\n<!--/RUNS-->`));
