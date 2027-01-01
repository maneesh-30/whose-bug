import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReading, decide, relevant, incidentQuestion, check, health } from '../src/engine.mjs';
import { findServices } from '../src/scan.mjs';
import { parseIncidents, parseCut, parsePage, usable, readStatus } from '../src/status.mjs';
import { seenOnly } from '../src/scan.mjs';
import { startAt } from '../src/engine.mjs';
import { reach, addressOf } from '../src/reach.mjs';
import { jobsOf } from '../src/swap.mjs';
import { allowed } from '../src/folder.mjs';
import { report } from '../src/mcp.mjs';
import { validRepo } from '../src/github.mjs';

test('the AI reply becomes yes, no or unclear', () => {
  assert.equal(parseReading('DIFFERENT SOME. Only phone calls are hit.').affects, 'no');
  assert.equal(parseReading('SAME EVERYONE. Sending fails.').affects, 'yes');
  assert.equal(parseReading('SAME SOME. Only the UAE.').affects, 'unclear');
  assert.equal(parseReading('SAME. Sending fails.').affects, 'unclear');
  assert.equal(parseReading('I am not sure.').affects, 'unclear');
  assert.equal(parseReading('').affects, 'unclear');
});
const s = (affects, state = 'incident') => ({ name: 'X', affects, live: { state } });
test('the verdict follows the evidence', () => {
  assert.equal(decide({ rel: [s('yes'), s('no')] }).verdict, 'them');
  assert.equal(decide({ rel: [s('no'), s(undefined, 'ok')] }).verdict, 'us');
  assert.equal(decide({ rel: [s('unclear'), s(undefined, 'ok')] }).verdict, 'unsure');
  assert.equal(decide({ rel: [s(undefined, 'unknown')] }).verdict, 'unsure');
  assert.equal(decide({ rel: [] }).verdict, 'unsure');
  assert.equal(decide({ rel: [s(undefined, 'ok')], guessed: true }).verdict, 'unsure');
});
test('services are found in code, with the line, and tests and comments are ignored', () => {
  const f = findServices([
    { path: 'app/voice.py', text: '# twilio\nURL = "https://api.deepgram.com/v1/speak"\nstt = deepgram.STT(model="nova-3")' },
    { path: 'package.json', text: '{"dependencies": {\n"stripe": "^1.0.0"\n}}' },
    { path: 'tests/test_pay.py', text: 'import razorpay' },
  ]);
  assert.deepEqual(f.map((x) => x.id), ['deepgram', 'stripe']);
  assert.ok(f[0].facts.some((x) => x.includes('nova-3') && x.includes('speech-to-text')));
  assert.equal(f[0].proof.find((p) => p.what.includes('/v1/speak')).line, 2);
});
test('a private workspace name never becomes a fact', () => {
  const f = findServices([{ path: 'a.js', text: 'fetch("https://acme-secret.atlassian.net/rest/api/3/issue")' }]);
  assert.ok(!JSON.stringify(f[0].facts).includes('acme'));
  assert.ok(!incidentQuestion(f[0], { title: 't', parts: [], text: '' }).includes('acme'));
});
test('closed incidents are dropped and a broken feed is never read as healthy', () => {
  assert.equal(parseIncidents('{"incidents":[{"name":"a","status":"resolved"},{"name":"b","status":"investigating"}]}').length, 1);
  assert.equal(parseIncidents('<html>504</html>'), null);
  assert.equal(parsePage('All Systems Operational').ok, true);
  assert.equal(parsePage('Please enable JavaScript').ok, null);
});
test('the question picks the right services', () => {
  const all = [{ id: 'd', name: 'Deepgram', groups: ['voice'] }, { id: 's', name: 'Stripe', groups: ['pay'] }];
  assert.deepEqual(relevant('The voice stopped working', all).services.map((x) => x.id), ['d']);
  assert.deepEqual(relevant('UPI payments fail', all).services.map((x) => x.id), ['s']);
  assert.equal(relevant('Which services does it use?', all).asksList, true);
  assert.equal(relevant('It broke', all).guessed, true);
});
test('odd repository names are refused', () => { for (const r of ['a', '../x', 'a/..', 'a/b/c', 'a/b?x']) assert.equal(validRepo(r), false); });
test('data feeds are never read through a reader that damages them', () => {
  const r = ['tavily:post:/extract', 'exa:post:/contents', 'firecrawl:post:/scrape'];
  assert.deepEqual(usable(r, true).map((x) => x.id), ['firecrawl:post:/scrape', 'exa:post:/contents']);
  assert.equal(usable(r, false).length, 3); assert.equal(usable(['tavily:post:/extract'], true).length, 0);
});

const feed = (...incidents) => ({ s: 200, v: JSON.stringify({ incidents }) });
const open1 = { name: 'Sending fails', status: 'investigating', incident_updates: [{ body: 'x' }] };
const fake = (answers, ai, options = []) => ({ options: async () => options, discover: async () => ({ routes: ['firecrawl:post:/scrape', 'exa:post:/answer'], saved: false }), run: async (_, code) => (code.includes('exa:post:/answer') ? { s: 200, v: ai } : answers[Object.keys(answers).find((k) => code.includes(k))]) });
const svc = (id) => ({ id, name: id, status: `https://status.${id}.test`, json: true, groups: [], used: 'code', facts: ['sends email'], proof: [] });
test('the automatic check finds a problem nobody asked about, and puts it first', async () => {
  const known = { count: 3, services: [svc('calm'), svc('mailer')] };
  const r = await check({ produck: fake({ 'status.calm': feed(), 'status.mailer': feed(open1) }, 'SAME EVERYONE. Email sending is failing.'), repo: 'a/b', known, probe: async () => null, auto: true });
  assert.equal(r.verdict, 'health'); assert.match(r.title, /mailer has a problem/); assert.equal(r.checked[0].id, 'mailer'); assert.equal(r.checked.length, 2);
});
test('the automatic check never claims the app itself is fine, and says what it could not read', () => {
  const quiet = health([{ name: 'A', live: { state: 'ok' } }, { name: 'B', live: { state: 'unread' } }]);
  assert.match(quiet.say, /checked 1 outside service, .*clear status from B/); assert.match(quiet.next, /not at bugs in your own code/);
  assert.match(health([{ name: 'B', live: { state: 'unknown' } }]).title, /couldn't check/);
});

const voice = { ...svc('deepgram'), name: 'Deepgram', groups: ['voice'], facts: ['calls api.deepgram.com/v1/speak (text-to-speech)'], proof: [{ kind: 'code', file: 'say.py', line: 9, what: 'calls it' }] };
const offers = [{ provider: 'deepgram', route: 'deepgram:post:/v1/speak', access: 'instant' }, { provider: 'openai', route: 'openai:get:/organization/usage/audio_speeches', access: 'connect_required' }, { provider: 'openai', route: 'openai:post:/audio/speech', access: 'connect_required' }, { provider: 'elevenlabs', route: 'elevenlabs:post:/v1/text-to-speech/{voice_id}', access: 'instant' }];
test('a replacement does the same job, was tried, and names the line to change', async () => {
  const r = await check({ produck: fake({ 'elevenlabs:post': { s: 200, v: true }, 'status.': { s: 200, v: 'All Systems Operational' } }, '', offers), repo: 'a/b', known: { count: 1, services: [voice] }, question: 'What can I use instead of Deepgram?' });
  assert.equal(r.verdict, 'swap'); const o = r.swap.jobs[0].options;
  assert.deepEqual(o.map((x) => x.id), ['elevenlabs', 'openai']); assert.equal(o[0].tried, true); assert.equal(o[1].tried, null);
  assert.match(r.say, /ElevenLabs. I tried it just now/); assert.match(r.next, /say.py, line 9/);
});
test('a failed try is never recommended, and an unknown job is not guessed', async () => {
  const r = await check({ produck: fake({ 'elevenlabs:post': { s: 500, v: false }, 'status.': { s: 200, v: 'All Systems Operational' } }, '', offers.filter((o) => o.provider !== 'openai')), repo: 'a/b', known: { count: 1, services: [voice] }, question: 'replace Deepgram' });
  assert.match(r.title, /No safe replacement/); assert.deepEqual(jobsOf({ ...svc('livekit'), groups: ['voice', 'call'], facts: [] }), []);
});
test('an agent is told to stop during an outage, and real .env files are never read', () => {
  assert.match(report({ verdict: 'them', title: 't', say: 's', next: 'n', checked: [] }), /^STOP/); assert.match(report({ verdict: 'unsure', title: 't', say: 's', next: 'n' }), /^ASK/);
  assert.equal(allowed('.env'), false); assert.equal(allowed('app/.env.local'), false); assert.equal(allowed('.env.example'), true); assert.equal(allowed('src/a.py'), true);
});

test('a list cut in the middle still gives the newest open incidents', () => {
  const t = JSON.stringify({ page: {}, incidents: [{ name: 'new "one" }', status: 'investigating' }, { name: 'old', status: 'resolved' }, { name: 'older', status: 'resolved' }] });
  assert.deepEqual(parseCut(t.slice(0, -40)).map((i) => i.title), ['new "one" }']); assert.equal(parseCut('<html>'), null);
});
test('a one-line status is enough when all is well, and the list is read when it is not', async () => {
  const go = (mood, id) => readStatus({ run: async (_, c) => ({ s: 200, v: c.includes('incidents.json') ? JSON.stringify({ incidents: [open1] }) : `{"status":{"indicator":"${mood}"}}` }) }, { ...svc(id), brief: true }, ['firecrawl:post:/scrape'], { say() {} });
  assert.equal((await go('none', 'b1')).state, 'ok'); const bad = await go('major', 'b2'); assert.equal(bad.state, 'incident'); assert.equal(bad.incidents[0].title, 'Sending fails');
});

test('a silent API beats a green status page, and "not allowed" still counts as up', async () => {
  const say = (status) => async () => ({ status });
  assert.equal((await reach('deepgram', say(404))).ok, true); assert.equal((await reach('deepgram', say(503))).ok, false); assert.equal((await reach('deepgram', async () => { throw new Error('x'); })).ok, false);
  assert.equal(addressOf('supabase'), null); assert.equal(await reach('supabase'), null);
  const r = await check({ produck: fake({ 'status.deepgram': feed() }, ''), repo: 'a/b', known: { count: 1, services: [voice] }, probe: async () => ({ ok: false, host: 'x', code: 503 }), question: 'The voice stopped working' });
  assert.equal(r.verdict, 'unsure'); assert.match(r.say, /Deepgram did not answer/);
});

test('library calls show what is used, and the first place to look fits the question', () => {
  const [t] = findServices([{ path: 'otp.js', text: "import twilio from 'twilio';\nawait client.messages.create({ to })" }]);
  assert.deepEqual(t.facts, ['sends text messages (SMS)']);
  const proof = [{ what: 'calls api.deepgram.com/v1/listen' }, { what: 'calls api.deepgram.com/v1/speak' }];
  assert.match(startAt(proof, 'The voice stopped working').what, /speak/); assert.match(startAt(proof, 'Captions stopped').what, /listen/); assert.equal(startAt(proof, 'it broke'), proof[0]);
});

test('a service we recognise but cannot check is named, not hidden', async () => {
  const files = [{ path: 'a.js', text: "import { S3Client } from '@aws-sdk/client-s3';" }, { path: 'README.md', text: 'REPLICATE_API_TOKEN' }, { path: 'test/b.js', text: "require('firebase')" }];
  assert.deepEqual(seenOnly(files), ['AWS']);
  const r = await check({ produck: fake({}, ''), repo: 'a/b', files, question: 'Uploads fail' });
  assert.match(r.say, /I also saw AWS, which I can't check yet/);
});
