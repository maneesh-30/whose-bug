// Does the incident reader get real incidents right? Incidents are saved on the first run, so later runs are comparable.
import fs from 'node:fs';
import { Produck } from '../src/produck.mjs';
import { SERVICES } from '../src/services.mjs';
import { findServices } from '../src/scan.mjs';
import { parseIncidents } from '../src/status.mjs';
import { incidentQuestion, readAnswer, settle } from '../src/engine.mjs';
// node bench/incidents.mjs [rounds] [file]. incidents.json was used while choosing the wording. unseen.json was not, until the wording was changed. fresh.json came after that change.
const name = process.argv[3] ?? 'incidents', file = new URL(`./${name}.json`, import.meta.url), bench = JSON.parse(fs.readFileSync(file, 'utf8')), rounds = Number(process.argv[2] ?? 2);
if (!bench.incidents) {
  bench.incidents = {};
  for (const id of new Set(bench.cases.map((c) => c.service))) bench.incidents[id] = parseIncidents(await (await fetch(`${SERVICES.find((s) => s.id === id).status}/api/v2/incidents/unresolved.json`)).text())?.[0];
  fs.writeFileSync(file, JSON.stringify(bench, null, 2));
}
// Newer cases hold a line of code, and the scanner has to work out the facts itself.
const factsOf = (c) => c.facts ?? findServices([{ path: c.path ?? 'app.js', text: c.code }]).find((s) => s.id === c.service)?.facts ?? [];
if (process.argv[4] === 'facts') { for (const c of bench.cases) console.log(c.id.padEnd(22), c.expect.padEnd(8), JSON.stringify(factsOf(c)), '|', bench.incidents[c.incident ?? c.id].title); process.exit(); }
// "finish <result file>" asks again only where Produck gave no answer at all. Answers that did arrive, good or bad, are kept.
const before = process.argv[4] === 'finish' ? JSON.parse(fs.readFileSync(process.argv[5], 'utf8')) : null, got = {};
for (const a of before?.answers ?? []) got[a.id] = a.got.filter((g) => g.affects !== 'failed');
const produck = new Produck(), jobs = bench.cases.flatMap((c) => Array.from({ length: rounds - (got[c.id]?.length ?? 0) }, () => c)), total = bench.cases.length * rounds; let next = 0;
await Promise.all(Array.from({ length: 3 }, async () => { // three at a time, so the router is not flooded
  while (next < jobs.length) {
    const c = jobs[next++], svc = { ...SERVICES.find((s) => s.id === c.service), facts: factsOf(c) };
    let g; try { const inc = bench.incidents[c.incident ?? (c.code ? c.id : c.service)]; g = settle(await readAnswer(produck, 'exa:post:/answer', incidentQuestion(svc, inc)), svc, inc); } catch (e) { g = { affects: 'failed', why: e.message }; }
    (got[c.id] ??= []).push(g);
  }
}));
let right = 0, wrong = 0, careful = 0, failed = 0;
for (const c of bench.cases) {
  for (const g of got[c.id]) { if (g.affects === 'failed') failed++; else if (g.affects === c.expect) right++; else if (g.affects === 'unclear') careful++; else wrong++; }
  const miss = got[c.id].find((g) => g.affects !== c.expect);
  console.log(`${c.id.padEnd(24)} expect ${c.expect.padEnd(8)} got ${got[c.id].map((g) => g.affects).join(', ')}${miss ? `\n      ${miss.why}` : ''}`);
}
console.log(`\nRight ${right}, too careful ${careful}, confidently wrong ${wrong}, call failed ${failed} (of ${total}).`);
// Keep the answers, good and bad, so anyone can check the count.
const at = new Date().toISOString();
fs.mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL(`./results/${at.slice(0, 16).replace(':', '')}-${name}.json`, import.meta.url), `${JSON.stringify({ at, set: name, reader: 'exa:post:/answer', rounds, right, tooCareful: careful, confidentlyWrong: wrong, callFailed: failed, of: total, ...(before && { finishes: before.at }), answers: bench.cases.map((c) => ({ id: c.id, service: c.service, expect: c.expect, got: got[c.id] })) }, null, 2)}\n`);
