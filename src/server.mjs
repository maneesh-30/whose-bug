import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Produck } from './produck.mjs';
import { api, readRepo, validRepo } from './github.mjs';
import { check, find, warm } from './engine.mjs';
import { findServices, seenOnly } from './scan.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT ?? 4321), BASE = (process.env.BASE_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const LOCAL = /^http:\/\/localhost(:\d+)?$/.test(BASE), SECURE = BASE.startsWith('https:');
const HOURS = 7 * 3600_000, PER_DAY = Number(process.env.CHECKS_PER_DAY ?? 150), PER_PERSON = 40;
const app = () => ({ slug: process.env.GITHUB_APP_SLUG, id: process.env.GITHUB_CLIENT_ID, secret: process.env.GITHUB_CLIENT_SECRET });
const produck = new Produck(), sessions = new Map(), waiting = new Map();
const used = { day: '', all: 0, people: new Map() };
// One line per step. Repository names, questions and answers are only logged on your own computer, never on a public site.
const log = (id, text, secret = '') => console.log(`${new Date().toISOString()} ${id} ${text}${secret && LOCAL ? ` | ${secret}` : ''}`);
const rand = () => randomBytes(32).toString('base64url');

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8' };
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Permissions-Policy': 'microphone=(self)',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' https://avatars.githubusercontent.com; media-src blob:; form-action 'self' https://github.com; frame-ancestors 'none'; base-uri 'none'",
};
const json = (res, status, body) => { res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
const go = (res, to, cookies = []) => { res.writeHead(302, { ...HEADERS, Location: to, 'Cache-Control': 'no-store', ...(cookies.length ? { 'Set-Cookie': cookies } : {}) }); res.end(); };
const cookie = (name, value, age) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${SECURE ? '; Secure' : ''}`;
const cookies = (req) => Object.fromEntries((req.headers.cookie ?? '').split(/;\s*/).filter(Boolean).map((c) => c.split(/=(.*)/s).slice(0, 2)));
const session = (req) => { const id = cookies(req).sid, s = id && sessions.get(id); if (s && s.until > Date.now()) return s; if (s) sessions.delete(id); return null; };
async function body(req) { let t = ''; for await (const c of req) { t += c; if (t.length > 10_000) throw Object.assign(new Error('Too much text'), { status: 413 }); } let j; try { j = JSON.parse(t || '{}'); } catch { /* answered below */ } if (!j || typeof j !== 'object') throw Object.assign(new Error('Unreadable request'), { status: 400 }); return j; }
setInterval(() => { const now = Date.now(); for (const [k, s] of sessions) if (s.until < now) sessions.delete(k); for (const [k, t] of waiting) if (t.until < now) waiting.delete(k); }, 60_000).unref();

function takeTurn(login) {
  const day = new Date().toISOString().slice(0, 10);
  if (used.day !== day) Object.assign(used, { day, all: 0, people: new Map() });
  const mine = used.people.get(login) ?? 0;
  if (mine >= PER_PERSON) return `You have used your ${PER_PERSON} checks for today.`;
  if (used.all >= PER_DAY) return 'This site has used all its checks for today. Please come back tomorrow.';
  used.all++; used.people.set(login, mine + 1); return null;
}

async function pages(route, token, key, max = 5) {
  const out = [];
  for (let p = 1; p <= max; p++) {
    const r = await api(`${route}${route.includes('?') ? '&' : '?'}per_page=100&page=${p}`, token);
    if (!r.ok) throw Object.assign(new Error(`GitHub answered ${r.status}`), { status: r.status === 401 ? 401 : 502 });
    const j = await r.json(), items = key ? j[key] : j; out.push(...items); if (items.length < 100) break;
  }
  return out;
}

async function listRepos(s) {
  const installs = await pages('/user/installations', s.token, 'installations', 1);
  const [shared, open] = await Promise.all([
    Promise.all(installs.map((i) => pages(`/user/installations/${i.id}/repositories`, s.token, 'repositories').catch(() => []))),
    pages(`/users/${s.user.login}/repos?sort=pushed`, s.token).catch(() => []),
  ]);
  const all = new Map();
  for (const r of [...shared.flat(), ...open]) all.set(r.full_name, { name: r.full_name, private: r.private, about: r.description ?? '', language: r.language ?? '', pushed: r.pushed_at });
  return { connected: installs.length > 0, repos: [...all.values()].sort((a, b) => String(b.pushed).localeCompare(String(a.pushed))) };
}

// One-time setup on your own computer: GitHub makes the app, and its keys go straight into .env.
function setupPage(res) {
  const state = rand(); waiting.set(state, { until: Date.now() + 15 * 60_000, setup: true });
  const manifest = { name: `Whose Bug ${randomBytes(2).toString('hex')}`, url: BASE, redirect_url: `${BASE}/setup/done`, callback_urls: [`${BASE}/auth/callback`], setup_url: `${BASE}/auth/installed`, setup_on_update: true, public: true, default_permissions: { contents: 'read', metadata: 'read' }, default_events: [] };
  const safe = JSON.stringify(manifest).replace(/&/g, '&amp;').replace(/'/g, '&#39;').replace(/</g, '&lt;');
  res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Connect GitHub</title><link rel="stylesheet" href="/style.css"><main class="setup"><h1>Connect GitHub once</h1><p>GitHub will ask you to create an app. It can only read the repositories people choose. The keys are saved on this computer and are never shown.</p><form action="https://github.com/settings/apps/new?state=${state}" method="post"><input type="hidden" name="manifest" value='${safe}'><button class="primary">Create the GitHub app</button></form></main></html>`);
}
async function setupDone(url, res) {
  const t = waiting.get(url.searchParams.get('state')); waiting.delete(url.searchParams.get('state'));
  const code = url.searchParams.get('code');
  if (!t?.setup || !/^[\w-]{8,100}$/.test(code ?? '')) return json(res, 400, { error: 'This setup link has expired. Open /setup again.' });
  const r = await api(`/app-manifests/${code}/conversions`, null, { method: 'POST' });
  if (!r.ok) return json(res, 502, { error: `GitHub answered ${r.status}. Open /setup again.` });
  const a = await r.json(), file = path.join(ROOT, '.env'), set = { GITHUB_APP_SLUG: a.slug, GITHUB_CLIENT_ID: a.client_id, GITHUB_CLIENT_SECRET: a.client_secret };
  let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  for (const [k, v] of Object.entries(set)) { const line = `${k}=${v}`; text = new RegExp(`^${k}=.*$`, 'm').test(text) ? text.replace(new RegExp(`^${k}=.*$`, 'm'), () => line) : `${text.replace(/\n*$/, text ? '\n' : '')}${line}\n`; process.env[k] = v; }
  fs.writeFileSync(file, text, { mode: 0o600 });
  go(res, '/');
}

// Each sign-in keeps its own short-lived cookie, so a second click, a second tab or a restart of this site doesn't break it.
function login(res) {
  const a = app(); if (!a.id) return go(res, LOCAL ? '/setup' : '/?problem=setup');
  const state = rand(), verifier = rand();
  const q = new URLSearchParams({ client_id: a.id, redirect_uri: `${BASE}/auth/callback`, state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
  go(res, `https://github.com/login/oauth/authorize?${q}`, [cookie(`in-${state}`, verifier, 600)]);
}
async function callback(req, url, res) {
  const state = url.searchParams.get('state') ?? '', name = `in-${state}`, known = /^[\w-]{43}$/.test(state), verifier = known ? cookies(req)[name] : null, clear = known ? [cookie(name, '', 0)] : [];
  const fail = (problem, why) => { log('login', `did not finish: ${why}`); return go(res, session(req) ? '/' : `/?problem=${problem}`, clear); };
  if (!verifier) return fail('cookie', 'the browser did not send the sign-in cookie back');
  if (!url.searchParams.get('code')) return fail('login', 'GitHub sent no code');
  const a = app();
  const r = await fetch('https://github.com/login/oauth/access_token', { method: 'POST', signal: AbortSignal.timeout(15_000), headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: a.id, client_secret: a.secret, code: url.searchParams.get('code'), redirect_uri: `${BASE}/auth/callback`, code_verifier: verifier }) });
  const reply = await r.json().catch(() => ({})), token = reply.access_token; if (!token) return fail('login', `GitHub refused (${/^[a-z_]{1,60}$/.test(reply.error) ? reply.error : r.status})`);
  const me = await (await api('/user', token)).json(); if (!me.login) return fail('login', 'GitHub did not say who signed in');
  log('login', 'signed in', me.login);
  const sid = rand(); sessions.set(sid, { token, user: { login: me.login, avatar: me.avatar_url }, until: Date.now() + HOURS, answers: new Map(), busy: false });
  const installs = await pages('/user/installations', token, 'installations', 1).catch(() => [1]);
  go(res, installs.length ? '/' : '/auth/access', [cookie('sid', sid, HOURS / 1000), ...clear]);
}

async function ask(req, res, s) {
  const { repo, question, block, auto: wantsAuto } = await body(req), auto = wantsAuto === true, q = auto ? '' : String(question ?? '').trim(), lane = auto ? 'autoBusy' : 'busy';
  if (!validRepo(String(repo ?? ''))) return json(res, 400, { error: 'Choose a repository first.' });
  if (!auto && (q.length < 3 || q.length > 400)) return json(res, 400, { error: 'Ask in 3 to 400 characters.' });
  const old = auto && s.seen?.get(repo)?.health;
  if (old && Date.now() - old.saved < 4 * 60_000) { res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(`${JSON.stringify({ result: old.result })}\n`); }
  if (s[lane]) return json(res, 429, { error: 'Your last check is still running.' });
  const stop = takeTurn(s.user.login); if (stop) return json(res, 429, { error: stop });
  s[lane] = true; const no = randomBytes(3).toString('hex'), t0 = Date.now(); log(no, 'question', `${repo}: ${auto ? '(automatic check)' : q}`);
  res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  const send = (o) => { if (!res.writableEnded) res.write(`${JSON.stringify(o)}\n`); };
  try {
    warm(produck);
    // For five minutes we remember which services a repository uses, never its code. This belongs to one signed-in person only.
    s.seen ??= new Map(); let known = s.seen.get(repo);
    if (known && Date.now() - known.at > 5 * 60_000) known = null;
    if (!known) {
      send({ step: { kind: 'scan', text: `Reading ${repo}` } });
      const { files } = await readRepo(repo, s.token);
      log(no, `repository read ${Date.now() - t0} ms`);
      const services = findServices(files); s.seen.set(repo, { at: Date.now(), count: files.length, services, extra: seenOnly(files, services) }); if (s.seen.size > 10) s.seen.delete(s.seen.keys().next().value);
    }
    const result = await check({ produck, repo, known: s.seen.get(repo), question: q, auto, block: block === true, say: (step) => { send({ step }); log(no, `${step.kind} ${step.route ?? ''} ${step.ms ? `${step.ms} ms` : ''}`, step.text); } });
    log(no, `answer ${result.verdict} after ${Date.now() - t0} ms`, `${result.say} NEXT: ${result.next}`);
    const id = randomBytes(9).toString('base64url'); const parts = spoken(`${result.say} ${aloud(result.next)}`); s.answers.set(id, parts); if (s.answers.size > 20) s.answers.delete(s.answers.keys().next().value);
    const full = { ...result, id, parts: parts.length }; if (auto && s.seen.has(repo)) s.seen.get(repo).health = { saved: Date.now(), result: full };
    send({ result: full });
  } catch (e) { send({ error: e.status && e.status < 500 ? e.message : 'The check stopped because of a problem on our side. Please try again.' }); log(no, `stopped after ${Date.now() - t0} ms, status ${e.status ?? 'none'}`, e.message); }
  finally { s[lane] = false; res.end(); }
}

/** The file and line stay on the screen: they are dull to hear, and the voice service has no need for them. */
export const aloud = (next) => next.replace(/: \S[^:]*, line \d+\./, '. The file and the line are on your screen.');

/** Splits an answer into short spoken parts, because Produck returns at most 50,000 characters of audio per call. */
export function spoken(text) {
  const parts = [];
  for (const line of text.match(/[^.!?]+(?:[.!?](?!\s|$)[^.!?]*)*[.!?]*\s*/g) ?? []) {
    const words = line.trim(); if (!words) continue;
    if (parts.length && parts.at(-1).length + words.length < 130) parts[parts.length - 1] += ` ${words}`; else parts.push(words.slice(0, 230));
  }
  return parts.slice(0, 6);
}

/** Reads part of one of this person's own answers aloud. It never speaks text sent by the browser. */
async function speak(req, res, s) {
  const { id, part } = await body(req), text = s.answers.get(String(id ?? ''))?.[Number(part ?? 0)];
  if (!text) return json(res, 404, { error: 'That answer is no longer here.' });
  // Each part is made once, then kept with the sign-in, so playing an answer again costs nothing.
  const key = `${id}:${Number(part ?? 0)}`, play = (sound) => { res.writeHead(200, { ...HEADERS, 'Content-Type': 'audio/ogg', 'Cache-Control': 'no-store' }); res.end(sound); };
  s.sounds ??= new Map(); if (s.sounds.has(key)) return play(await s.sounds.get(key));
  const sound = voice(text, part); s.sounds.set(key, sound); if (s.sounds.size > 40) s.sounds.delete(s.sounds.keys().next().value);
  try { play(await sound); } catch (e) { s.sounds.delete(key); json(res, e.status === 402 ? 503 : e.status ?? 503, { error: 'The voice service did not answer.' }); }
}

async function voice(text, part) {
  const { routes } = await find(produck, 'speak');
  if (!routes.includes('deepgram:post:/v1/speak')) throw new Error('No voice service is available.');
  const spec = { route_id: 'deepgram:post:/v1/speak', query: { model: 'aura-2-thalia-en', encoding: 'opus', container: 'ogg', bit_rate: 12000 }, body: { text } };
  const t0 = Date.now();
  const out = await produck.run('execute', `async () => { const r = await produck.call(${JSON.stringify(spec)}); return r?.error === 'out_of_credits' ? r : { audio: r.body?.audio ?? null }; }`);
  log('voice', `part ${part ?? 0} ${out?.audio ? 'ok' : 'failed'} ${Date.now() - t0} ms`);
  if (!out?.audio) throw new Error('The voice service did not answer.');
  return Buffer.from(out.audio, 'base64');
}

export { sessions };
export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, BASE), p = url.pathname, s = session(req);
    if (req.method === 'POST') {
      if (req.headers.origin !== BASE) return json(res, 403, { error: 'This request came from another site.' });
      if (!s) return json(res, 401, { error: 'Please sign in again.' });
      if (p === '/api/ask') return await ask(req, res, s);
      if (p === '/api/speak') return await speak(req, res, s);
      if (p === '/auth/logout') { sessions.delete(cookies(req).sid); res.writeHead(204, { ...HEADERS, 'Set-Cookie': cookie('sid', '', 0) }); return res.end(); }
      return json(res, 404, { error: 'Not found' });
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'Not allowed' });
    if (p === '/api/me') return json(res, 200, { user: s?.user ?? null, ready: Boolean(app().id), produck: produck.configured });
    if (p === '/api/repos') return s ? json(res, 200, await listRepos(s)) : json(res, 401, { error: 'Please sign in again.' });
    if (p === '/auth/login') return login(res);
    if (p === '/auth/callback') return await callback(req, url, res);
    if (p === '/auth/access') return go(res, app().slug ? `https://github.com/apps/${app().slug}/installations/new` : '/');
    if (p === '/auth/installed') return go(res, '/');
    if (p === '/healthz') return json(res, 200, { ok: true });
    if (LOCAL && p === '/setup' && !app().id) return setupPage(res);
    if (LOCAL && p === '/setup/done' && !app().id) return await setupDone(url, res);
    const file = path.join(PUBLIC, p === '/' ? 'index.html' : path.basename(p));
    if ((p === '/' || p === `/${path.basename(p)}`) && TYPES[path.extname(file)] && fs.existsSync(file)) { res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-cache' }); return fs.createReadStream(file).pipe(res); }
    json(res, 404, { error: 'Not found' });
  } catch (e) {
    console.error('request failed:', e.message);
    if (!res.headersSent) json(res, e.status && e.status < 600 ? (e.status === 402 ? 503 : e.status) : 500, { error: e.status && e.status < 500 ? e.message : 'Something went wrong. Please try again.' }); else res.end();
  }
});
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) server.listen(PORT, LOCAL ? '127.0.0.1' : undefined, () => console.log(`Whose Bug? is running at ${BASE}`));
