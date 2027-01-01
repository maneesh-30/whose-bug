// Checks an answer with code, not opinion. Run each stage from the task folder; exit 0 means it holds.
//   node prove.mjs --ready       the app, the problem and the internet are there
//   node prove.mjs --services    each service is really used on the line given, and its status feed answers
//   node prove.mjs --incidents   the incidents listed are exactly the ones open right now
//   node prove.mjs --done        all of the above, and the verdict follows from them
import fs from 'node:fs';
import path from 'node:path';

const stage = process.argv[2] ?? '--done', bad = [], need = (ok, text) => { if (!ok) bad.push(text); };
const get = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(15_000) }); return r.ok ? JSON.parse(await r.text()) : null; };
const readOpen = async (page) => ((await get(`${page.replace(/\/$/, '')}/api/v2/incidents/unresolved.json`).catch(() => null))?.incidents ?? null)?.filter((i) => !['resolved', 'postmortem', 'completed'].includes(i.status)) ?? null;
// A dropped connection is not a wrong answer, so a silent feed gets a second try.
const openNow = async (page) => await readOpen(page) ?? (await new Promise((r) => setTimeout(r, 2000)), await readOpen(page));
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

need(fs.existsSync('app') && fs.readdirSync('app').length > 0, 'there is no app folder with files in it');
need(fs.existsSync('problem.txt') && fs.readFileSync('problem.txt', 'utf8').trim(), 'problem.txt is missing');
if (stage === '--ready') need(await get('https://www.githubstatus.com/api/v2/status.json').catch(() => null), 'status pages cannot be reached from here');
else if (!bad.length) {
  let a; try { a = JSON.parse(fs.readFileSync('answer.json', 'utf8')); } catch { bad.push('answer.json is missing or is not JSON'); }
  if (a) {
    need(Array.isArray(a.services) && a.services.length, 'answer.json lists no services');
    const feeds = new Map();
    for (const s of a.services ?? []) {
      const file = path.resolve('app', String(s.file ?? '').replace(/^app[\\/]/, '')), inside = file.startsWith(path.resolve('app') + path.sep);
      const line = inside && fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/)[Number(s.line) - 1] ?? '' : '';
      need(line.toLowerCase().includes(String(s.name ?? '?').split(/\s/)[0].toLowerCase()), `${s.name}: ${s.file} line ${s.line} does not show it`);
      const live = /^https:\/\//.test(s.status_page ?? '') ? await openNow(s.status_page) : null;
      need(live, `${s.name}: no open-incident feed at ${s.status_page}`); if (live) feeds.set(s.name, live);
    }
    if (stage !== '--services') {
      need(Array.isArray(a.incidents), 'answer.json has no incidents list');
      for (const [name, live] of feeds) for (const i of live) need((a.incidents ?? []).some((x) => same(x.service, name) && same(x.title, i.name)), `${name}: "${i.name}" is open but not listed`);
      for (const x of a.incidents ?? []) need((feeds.get(x.service) ?? []).some((i) => same(i.name, x.title)), `${x.service}: "${x.title}" is not open right now`);
    }
    if (stage === '--done') {
      for (const x of a.incidents ?? []) need(['yes', 'no', 'unclear'].includes(x.affects) && String(x.why ?? '').length >= 20, `"${x.title}" needs affects (yes, no or unclear) and a reason`);
      const f = (a.incidents ?? []).map((x) => x.affects), should = f.includes('yes') ? 'them' : f.includes('unclear') ? 'unsure' : 'us';
      need(a.verdict === should, `the verdict should be "${should}", because of the incidents listed, but it says "${a.verdict}"`);
    }
  }
}
console.log(bad.length ? `FAILED ${stage}\n- ${bad.join('\n- ')}` : `PROVEN ${stage}`); process.exitCode = bad.length ? 1 : 0;
