// Makes public/example.json: real checks of four small sample apps, with their voice, kept so anyone can look without signing in.
import fs from 'node:fs';
import { Produck } from '../src/produck.mjs';
import { check, find } from '../src/engine.mjs';
import { findServices } from '../src/scan.mjs';
import { spoken } from '../src/server.mjs';

const WANT = [
  ['voice-notes', 'Voice notes', 'The voice stopped working'],
  ['db-restore', 'Backup tool', 'Restoring our database fails'],
  ['otp-login', 'Phone login', 'The login code is not arriving'],
  ['voice-notes', 'Voice notes', 'What can I use instead of Deepgram?'],
];
const only = process.argv[2]?.split(',').map(Number), out = new URL('../public/example.json', import.meta.url), produck = new Produck();
const old = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : { items: [] };
await find(produck, 'read');
for (const [n, [dir, app, question]] of WANT.entries()) {
  if (only && !only.includes(n)) continue;
  const at = new URL(`../reuse/cases/${dir}/app/`, import.meta.url), files = fs.readdirSync(at).map((f) => ({ path: f, text: fs.readFileSync(new URL(f, at), 'utf8') }));
  const t0 = Date.now(), steps = [], result = await check({ produck, repo: app, known: { count: files.length, services: findServices(files) }, question, say: (s) => steps.push({ ...s, at: Date.now() - t0 }) });
  const line = (p) => ({ ...p, code: files.find((f) => f.path === p.file)?.text.split(/\r?\n/)[p.line - 1]?.trim().slice(0, 140) });
  for (const s of result.checked) s.proof = s.proof.map(line); if (result.swap) result.swap.change = result.swap.change.map(line);
  const voice = [];
  for (const text of spoken(`${result.say} ${result.next}`)) {
    const spec = { route_id: 'deepgram:post:/v1/speak', query: { model: 'aura-2-thalia-en', encoding: 'opus', container: 'ogg', bit_rate: 12000 }, body: { text } };
    const r = await produck.run('execute', `async () => { const r = await produck.call(${JSON.stringify(spec)}); return r?.error === 'out_of_credits' ? r : { audio: r.body?.audio ?? null }; }`); if (r?.audio) voice.push(r.audio);
  }
  old.items[n] = { app, question, steps, result, voice }; fs.writeFileSync(out, JSON.stringify(old)); // kept after each one
  console.log(`${question}\n  ${result.verdict}: ${result.say}\n  next: ${result.next}\n  ${steps.length} steps, ${voice.length} voice parts, ${result.ms} ms`);
}
