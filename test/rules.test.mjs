import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReading, decide, relevant, incidentQuestion, check, health } from '../src/engine.mjs';
import { findServices } from '../src/scan.mjs';
import { parseIncidents, parseCut, parsePage, usable, readStatus, shrink } from '../src/status.mjs';
import { forEveryone, elsewhere, isNamed, complaint, settle } from '../src/engine.mjs';
import { seenOnly } from '../src/scan.mjs';
import { startAt } from '../src/engine.mjs';
import { reach, addressOf } from '../src/reach.mjs';
import { jobsOf } from '../src/swap.mjs';
import { allowed } from '../src/folder.mjs';
import { report } from '../src/mcp.mjs';
import { validRepo } from '../src/github.mjs';

// No test may depend on the real internet: a real outage must never fail our own tests.
globalThis.fetch = async () => { throw new Error('tests are offline'); };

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
  const files = [{ path: 'a.js', text: "import Replicate from 'replicate';" }, { path: 'README.md', text: 'PAYPAL_CLIENT_ID' }, { path: 'test/b.js', text: "require('braintrust')" }];
  assert.deepEqual(seenOnly(files), ['Replicate']);
  const r = await check({ produck: fake({}, ''), repo: 'a/b', files, question: 'Uploads fail' });
  assert.match(r.say, /I also saw Replicate, which I can't check yet/);
});

test('history lines like "No incidents reported" never hide a real problem', () => {
  assert.equal(parsePage('API Degraded Performance. Checkout Partial Outage. Dec 31: No incidents reported').ok, null);
  assert.equal(parsePage('Dec 31: No incidents reported').ok, null); assert.equal(parsePage('All systems operational. Investigating: we see errors').ok, null);
  assert.equal(parsePage('<script>"partial outage"</script> All Systems Operational').ok, true);
});
test('each company\'s own format becomes the same list, and a broken one is never read as healthy', () => {
  const names = (text, kind) => parseIncidents(shrink(text, kind)).map((i) => i.title);
  assert.deepEqual(names(JSON.stringify([{ external_desc: 'Push is late', begin: 'x', most_recent_update: { text: 'y' } }, { external_desc: 'old', end: 'z' }]), 'google'), ['Push is late']);
  const aws = parseIncidents(shrink(JSON.stringify([{ status: '3', date: '1772369485', arn: 'arn:aws:health:me-central-1::event/x', region_name: 'UAE', service_name: 'Amazon S3', summary: 'Errors', event_log: [{ message: 'm' }] }]), 'aws'));
  assert.equal(aws[0].region, 'me-central-1'); assert.match(aws[0].title, /Amazon S3: Errors \(UAE\)/);
  assert.deepEqual(names('<rss><channel><item><title>OpenAI errors</title><description>&lt;p&gt;x&lt;/p&gt;</description></item></channel></rss>', 'azure'), ['OpenAI errors']);
  assert.deepEqual(names('{"active_incidents":[{"title":"Messages fail","services":["Messaging"]}]}', 'slack'), ['Messages fail']);
  const page = (status) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { activeIncidents: [{ region: 'EU-1', environment: 'Production', response: { incidents: [{ name: 'Login errors', status }] } }] } } })}</script>`;
  assert.deepEqual(names(page('investigating'), 'auth0'), ['Login errors (EU-1)']); assert.deepEqual(names(page('operational'), 'auth0'), []);
  for (const kind of ['google', 'aws', 'azure', 'slack', 'auth0']) assert.throws(() => shrink('<html>504</html>', kind));
});
test('an AWS problem in another region is not blamed, and an unknown region is admitted', async () => {
  const inc = { region: 'me-central-1', place: 'UAE', title: 't', text: '', parts: [] };
  assert.equal(elsewhere({ regions: ['ap-south-1'] }, inc), true); assert.equal(elsewhere({ regions: [] }, inc), false); assert.equal(elsewhere({ regions: ['ap-south-1'] }, { ...inc, region: 'us-east-1' }), false);
  const [aws] = findServices([{ path: 'a.js', text: "import { S3Client } from '@aws-sdk/client-s3';\nconst s3 = new S3Client({ region: 'ap-south-1' });" }]);
  assert.deepEqual(aws.regions, ['ap-south-1']); assert.ok(aws.facts.includes('stores files in Amazon S3'));
  const run = (regions) => check({ produck: { ...fake({}, ''), run: async () => ({ s: 200, v: JSON.stringify({ incidents: [{ name: 'Down (UAE)', status: 'open', region: 'me-central-1', place: 'UAE' }] }) }) }, repo: 'a/b', known: { count: 1, services: [{ ...aws, id: `aws-${regions.length}`, regions }] }, probe: async () => null, question: 'Uploads fail' });
  assert.equal((await run(['ap-south-1'])).verdict, 'us'); const r = await run([]); assert.equal(r.verdict, 'unsure'); assert.match(r.checked[0].why, /doesn't say which region/);
});
test('a notice that says "all regions" counts for everyone, even when the AI hesitates', async () => {
  assert.equal(forEveryone({ title: 'Restores not working in all regions', text: '' }), true);
  for (const title of ['Slow in all but one region', 'Service restored in all regions', 'Not all users affected', 'All regions except Ohio']) assert.equal(forEveryone({ title, text: '' }), false);
  const ai = async (say, id) => (await check({ produck: fake({ [`status.${id}`]: feed({ ...open1, name: 'Sending fails in all regions' }) }, say), repo: 'a/b', known: { count: 1, services: [{ ...svc(id), groups: ['email'] }] }, probe: async () => null, question: 'Emails fail' })).verdict;
  assert.equal(await ai('SAME SOME. Five regions.', 'm1'), 'them'); assert.equal(await ai('DIFFERENT SOME. Other feature.', 'm2'), 'us'); assert.equal(await ai('I am not sure.', 'm3'), 'unsure');
});
test('a service we cannot check, but that fits the question, means "can\'t tell" and never "your side"', async () => {
  const files = [{ path: 'a.js', text: "import Stripe from 'stripe';\nimport paypal from '@paypal/checkout-server-sdk';" }], run = (question) => check({ produck: fake({ 'status.stripe': feed(), 'stripe': feed() }, ''), repo: 'a/b', files, probe: async () => null, question });
  const r = await run('Payments fail'); assert.equal(r.verdict, 'unsure'); assert.match(r.say, /also uses PayPal, which I can't check/);
  assert.equal((await run('Stripe payments fail')).verdict, 'us');
});
test('names a customer chose never leave, only common words from an address', () => {
  const [f] = findServices([{ path: 'a.js', text: 'fetch("https://abc.supabase.co/rest/v1/customer_salaries?x=1")' }]);
  assert.ok(!JSON.stringify(f.facts).includes('salaries')); assert.ok(f.facts[0].includes('rest/v1/…'));
  const [b] = findServices([{ path: 'a.js', text: 'fetch("https://s3.amazonaws.com/acme-payroll/2026.csv")' }]); assert.ok(!JSON.stringify(b.facts).includes('acme'));
});
test('running out of credits is said plainly', async () => {
  const broke = { options: async () => [], discover: async (job) => ({ routes: ['firecrawl:post:/scrape', 'exa:post:/answer'], saved: false }), run: async (_, c) => { if (c.includes('exa:post:/answer')) throw Object.assign(new Error('out of Produck credits'), { status: 402 }); return feed(open1); } };
  const r = await check({ produck: broke, repo: 'a/b', known: { count: 1, services: [{ ...svc('mail9'), groups: ['email'] }] }, probe: async () => null, question: 'Emails fail' });
  assert.equal(r.verdict, 'unsure'); assert.match(r.checked[0].why, /credits have run out/);
});

test('when Produck\'s search leaves everything out, it is asked again and the usual services still work', async () => {
  let asked = 0; const base = fake({ 'status.mail8': feed(open1) }, 'SAME EVERYONE. Sending fails.');
  const shy = { ...base, forget() {}, discover: async () => { asked++; return { routes: [], saved: false }; } };
  const r = await check({ produck: shy, repo: 'a/b', known: { count: 1, services: [{ ...svc('mail8'), groups: ['email'] }] }, probe: async () => null, question: 'Emails fail' });
  assert.equal(r.verdict, 'them');
});

test('a missing Produck key is named as the reason', async () => {
  const none = { discover: async () => { throw Object.assign(new Error('PRODUCK_API_KEY is not set'), { status: 401 }); }, run: async () => { throw new Error('x'); } }, real = globalThis.fetch;
  globalThis.fetch = async () => new Response(feed(open1).v);
  const r = await check({ produck: none, repo: 'a/b', known: { count: 1, services: [{ ...svc('mail7'), groups: ['email'] }] }, probe: async () => null, question: 'Emails fail' }).finally(() => { globalThis.fetch = real; });
  assert.equal(r.verdict, 'unsure'); assert.match(r.next, /no working Produck key is set/);
});

test('an agent that names no problem gets a general look, which can warn but never says GO', () => {
  const r = { verdict: 'health', title: 't', say: 's', next: 'n' }, one = (affects) => ({ name: 'X', state: 'incident', affects, incident: { title: 'i' }, url: 'u' });
  assert.match(report({ ...r, checked: [one('yes')] }), /^STOP/); assert.match(report({ ...r, checked: [one('no')] }), /^ASK. Call again/);
});

test('an outage that has nothing to do with the question is mentioned, but never blamed', async () => {
  const services = [{ ...svc('openai'), name: 'OpenAI', groups: ['ai', 'voice'], facts: ['gets chat replies (Chat Completions API)'] }, { ...svc('deepgram'), name: 'Deepgram', groups: ['voice'], facts: ['reads text aloud (text-to-speech)'] }];
  const run = (question) => check({ produck: fake({ 'status.openai': feed({ ...open1, name: 'Chat completions failing' }), deepgram: feed() }, 'SAME EVERYONE. Chat is down.'), repo: 'a/b', known: { count: 1, services }, probe: async () => null, question });
  for (const q of ['The voice stopped working', 'The button colour is wrong']) { const r = await run(q); assert.equal(r.verdict, 'unsure', q); assert.match(r.title, /is it this one/); }
  assert.equal((await run('The AI replies stopped')).verdict, 'them'); assert.equal((await run('OpenAI is failing')).verdict, 'them');
});
test('a notice about the repair, or an apology, does not mean everyone is affected', () => {
  for (const text of ['A fix has been rolled out to all regions.', 'We apologise to all customers affected.', 'All customers in EU West are affected.']) assert.equal(forEveryone({ title: 'Slow API in EU West', text }), false, text);
  assert.equal(forEveryone({ title: 'API down', text: 'This is affecting all customers.' }), true);
});
test('everyday words are not taken for service names', () => {
  for (const [n, q, want] of [['Render', 'The page does not render', false], ['Render', 'Render is down', true], ['Daily', 'Daily report emails fail', false], ['Google Cloud', 'Google login fails', false], ['Resend', 'People cannot resend the code', false], ['Stripe', 'stripe payments fail', true], ['Notion', 'What can I use instead of Notion?', true]]) assert.equal(isNamed(n, q), want, q);
});
test('library calls show how a service is used, and a shared call name is not guessed', () => {
  const facts = (text, path = 'a.js') => Object.fromEntries(findServices([{ path, text }]).map((s) => [s.id, s.facts]));
  assert.match(facts('import OpenAI from "openai";\nclient.chat.completions.create({})').openai[0], /chat replies/);
  assert.match(facts('import { auth } from "@clerk/nextjs/server";\nawait auth();').clerk[0], /signs people in/);
  const two = facts('import Anthropic from "@anthropic-ai/sdk";\nimport twilio from "twilio";\nawait client.messages.create({});'); assert.deepEqual([two.anthropic, two.twilio], [[], []]);
});
test('comments and docstrings are not use, and a private model name never leaves', () => {
  assert.deepEqual(findServices([{ path: 'a.js', text: 'const a = 1; // old: https://api.stripe.com/v1/charges\n/*\nhttps://api.stripe.com/v1\n*/' }, { path: 'b.py', text: '"""Was https://api.stripe.com/v1"""\nx = 1  # https://api.stripe.com/v1' }]), []);
  assert.equal(findServices([{ path: 'a.js', text: 'const u = "https://api.stripe.com/v1/charges"; // pay' }]).length, 1);
  const s = JSON.stringify(findServices([{ path: 'a.py', text: 'from livekit.plugins import openai\nx = openai.LLM(model="ft:gpt-4o:acme-secret-bank::abc")\ny = openai.LLM(model="gpt-4o-mini")' }])); assert.ok(!s.includes('acme') && s.includes('gpt-4o-mini'));
});
test('a database with an unknown home means "can\'t tell", not "your side"', async () => {
  const files = [{ path: 'a.js', text: 'import pg from "pg";\nimport { S3Client } from "@aws-sdk/client-s3";\nnew S3Client({});' }];
  const r = await check({ produck: fake({}, ''), repo: 'a/b', files, probe: async () => null, question: 'Database queries time out' }); assert.equal(r.verdict, 'unsure');
  assert.deepEqual(seenOnly(files, []), ['a Postgres database']); assert.deepEqual(seenOnly(files, [{ id: 'supabase' }]), []);
});

test('an id inside an address does not hide what comes after it', () => {
  const [r] = findServices([{ path: 'a.js', text: 'fetch(`https://api.render.com/v1/postgres/${db}/recovery`)' }]); assert.match(r.facts[0], /postgres\/…\/recovery \(restores a database/);
  const [p] = findServices([{ path: 'a.py', text: 'httpx.post(f"https://api.render.com/v1/postgres/{db}/recovery")' }]); assert.match(p.facts[0], /recovery/);
});
test('the form the AI fills in is turned into a verdict by rules', () => {
  const f = (m, w) => parseReading(`BROKEN: x. MATCH: ${m}. LIMIT: y. WHO: ${w}. WHY: Because of x.`);
  assert.deepEqual(['EVERYONE', 'INSIDE', 'UNKNOWN', 'OUTSIDE'].map((w) => f('SAME', w).affects), ['yes', 'yes', 'unclear', 'no']);
  assert.equal(f('PART', 'EVERYONE').affects, 'unclear'); assert.equal(f('DIFFERENT', 'EVERYONE').affects, 'no'); assert.equal(f('SAME', 'EVERYONE').why, 'Because of x.');
});

test('a limit the code says nothing about turns "yes" into "can\'t tell"', () => {
  const go = (limit, facts) => settle(parseReading(`BROKEN: x. MATCH: SAME. LIMIT: ${limit}. WHO: INSIDE. WHY: It is.`), { name: 'X', facts }, { title: 't', text: '' }).affects;
  assert.equal(go('C-Spire in the United States', ['sends text messages (SMS)']), 'unclear'); assert.equal(go('Swish', ['takes Swish payments']), 'yes'); assert.equal(go('none', ['sends emails']), 'yes'); assert.equal(go('all regions', ['sends emails']), 'yes');
});

test('a broken database elsewhere in the app stops a payment question from ending in "your side"', async () => {
  const services = [{ ...svc('stripe'), name: 'Stripe', groups: ['pay'] }, { ...svc('supabase'), name: 'Supabase', groups: ['db', 'auth', 'files'], facts: ['reads and saves data in its Supabase database'] }];
  const run = (question, ai = 'MATCH: SAME. LIMIT: none. WHO: EVERYONE. WHY: The database is down.') => check({ produck: fake({ 'status.stripe': feed(), 'status.supabase': feed(open1) }, ai), repo: 'a/b', known: { count: 1, services }, probe: async () => null, question });
  const r = await run('Payments fail at checkout'); assert.equal(r.verdict, 'unsure'); assert.match(r.title, /Supabase has a problem/);
  assert.equal((await run('Payments fail at checkout', 'MATCH: DIFFERENT. LIMIT: none. WHO: EVERYONE. WHY: Other part.')).verdict, 'us');
  assert.equal((await run('The database is down')).verdict, 'them');
});
test('the part that is said to be fine is not blamed', () => {
  const all = [{ id: 's', name: 'Stripe', groups: ['pay'] }, { id: 'r', name: 'Resend', groups: ['email'] }, { id: 'c', name: 'Clerk', groups: ['auth'] }], ids = (q) => relevant(q, all).services.map((x) => x.id);
  assert.deepEqual(ids('Stripe is fine but emails are not arriving'), ['r']); assert.deepEqual(ids('Login works but payments fail'), ['s']); assert.deepEqual(ids('Login is not working, payments fail'), ['s', 'c']);
  assert.equal(complaint('Payments stopped working'), 'Payments stopped working');
});
test('the model in use, Go packages and hosting files are found', () => {
  const [a] = findServices([{ path: 'a.py', text: 'import anthropic\nm = client.messages.create(\n  model="claude-sonnet-4-5",\n)' }]); assert.match(a.facts[0], /model claude-sonnet-4-5/);
  const found = findServices([{ path: 'go.mod', text: 'require github.com/stripe/stripe-go/v76 v76.0.0' }, { path: 'vercel.json', text: '{}' }]); assert.deepEqual(found.map((s) => s.id).sort(), ['stripe', 'vercel']);
});

test('the Claude Code command names tools that exist, and the plugin holds no key', async () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const plugin = JSON.parse(read('.claude-plugin/plugin.json')), market = JSON.parse(read('.claude-plugin/marketplace.json')), command = read('commands/check.md'), server = read('src/mcp.mjs');
  assert.equal(market.plugins[0].name, plugin.name);
  assert.equal(plugin.mcpServers['whose-bug'].env.PRODUCK_API_KEY, '${user_config.produck_api_key}');
  const tools = [...command.matchAll(/mcp__plugin_whose-bug_whose-bug__(\w+)/g)].map((m) => m[1]);
  assert.deepEqual(tools, ['check_before_editing', 'find_replacement']);
  for (const t of tools) assert.ok(server.includes(`name: '${t}'`), t);
});
