import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
process.env.BASE_URL = 'http://localhost:4399'; delete process.env.GITHUB_CLIENT_ID;
const { server, sessions, spoken } = await import('../src/server.mjs');
const at = 'http://localhost:4399', same = { Origin: at, 'Content-Type': 'application/json' };
before(() => new Promise((r) => server.listen(4399, '127.0.0.1', r))); after(() => server.close());
const post = (p, body, headers = same) => fetch(at + p, { method: 'POST', headers, body: JSON.stringify(body) });
sessions.set('good', { token: 't', user: { login: 'tester' }, until: Date.now() + 60_000, answers: new Map(), busy: false });
sessions.set('old', { token: 't', user: { login: 'tester' }, until: Date.now() - 1, answers: new Map(), busy: false });

test('nothing private is given without signing in', async () => {
  assert.equal((await fetch(`${at}/api/repos`)).status, 401);
  assert.equal((await post('/api/ask', { repo: 'a/b', question: 'hello' })).status, 401);
  assert.equal((await post('/api/speak', { id: 'x' }, { ...same, Cookie: 'sid=old' })).status, 401);
  assert.equal((await (await fetch(`${at}/api/me`)).json()).user, null);
});
test('requests from other sites are refused', async () => {
  assert.equal((await post('/api/ask', {}, { Cookie: 'sid=good', Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('/api/ask', {}, { Cookie: 'sid=good' })).status, 403);
});
test('bad questions and repositories are refused before any work', async () => {
  const h = { ...same, Cookie: 'sid=good' };
  assert.equal((await post('/api/ask', { repo: '../../etc', question: 'hello there' }, h)).status, 400);
  assert.equal((await post('/api/ask', { repo: 'a/b', question: '' }, h)).status, 400);
  assert.equal((await post('/api/ask', { repo: 'a/b', question: 'x'.repeat(401) }, h)).status, 400);
  assert.equal((await post('/api/speak', { id: 'made-up', text: 'say this' }, h)).status, 404);
});
test('a forged sign-in reply gives no session', async () => {
  const r = await fetch(`${at}/auth/callback?code=abc&state=forged`, { redirect: 'manual' });
  assert.match(r.headers.get('location'), /problem=cookie/); assert.doesNotMatch(r.headers.get('set-cookie') ?? '', /sid=\w/);
});
test('every sign-in has its own cookie, so a second click does not break the first', async () => {
  process.env.GITHUB_CLIENT_ID = 'x'; const start = async () => { const r = await fetch(`${at}/auth/login`, { redirect: 'manual' }); return [new URL(r.headers.get('location')).searchParams.get('state'), r.headers.get('set-cookie')]; };
  const [a, one] = await start(), [b, two] = await start(); delete process.env.GITHUB_CLIENT_ID;
  assert.ok(one.startsWith(`in-${a}=`) && two.startsWith(`in-${b}=`) && a !== b); assert.match(one, /HttpOnly; SameSite=Lax; Max-Age=600/);
  const other = await fetch(`${at}/auth/callback?code=abc&state=${a}`, { redirect: 'manual', headers: { Cookie: two.split(';')[0] } }); assert.match(other.headers.get('location'), /problem=cookie/);
});
test('answers are spoken in short parts, and nothing is lost', () => {
  const t = "It's probably on your side. Deepgram has an open problem, but it doesn't match how your app uses it. Start at livekit_adapter.py, line 179. Check that its key is set.", p = spoken(t);
  assert.equal(p.join(' '), t); assert.ok(p.length > 1 && p.every((x) => x.length <= 230));
});
test('server files cannot be fetched', async () => {
  for (const p of ['/.env', '/src/server.mjs', '/..%2f.env', '/package.json']) assert.equal((await fetch(at + p)).status, 404, p);
  const home = await fetch(at); assert.equal(home.status, 200); assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
});

test('the page without a server asks for nothing it cannot have, and is up to date', async () => {
  const fs = await import('node:fs'), { page } = await import('../site.mjs'), read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const html = page(read('public/index.html')); assert.ok(!/(href|src)="\/(?!\/)/.test(html)); assert.ok(html.includes('data-alone'));
  assert.equal(read('docs/index.html'), html); for (const f of ['app.js', 'style.css', 'example.json']) assert.ok(read(`docs/${f}`) === read(`public/${f}`), `${f} is old, run npm run site`);
});
