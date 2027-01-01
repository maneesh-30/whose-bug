// Answers one question: is the problem in this app, or in a service it depends on?
// The AI only reads incidents. The verdict is worked out by the rules below.
import { findServices, seenOnly } from './scan.mjs';
import { readStatus } from './status.mjs';
import { WORDS, SERVICES, SEEN } from './services.mjs';
import { Produck } from './produck.mjs';
import { findSwap, jobsOf } from './swap.mjs';
import { reach } from './reach.mjs';

const USUAL = { ask: 'exa:post:/answer', read: ['firecrawl:post:/scrape', 'exa:post:/contents'] }, READS = /^(firecrawl:post:.*\/scrape|exa:post:.*\/contents)$/;
const MAX_CHECKED = 10, MAX_HEALTH = 14;
/** Runs a job for every item, a few at a time, so Produck is not flooded. */
async function few(items, job, size = 5) {
  const out = []; let next = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (next < items.length) { const i = next++; out[i] = await job(items[i]); } }));
  return out;
}
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
/** The line most likely to matter: "voice stopped" points at the speaking code, "captions stopped" at the listening code. */
const SIDES = [[/\b(transcri\w*|caption\w*|listen\w*|stt|mic(rophone)?|understand\w*)\b/i, /listen|transcri|stt/i], [/\b(voice|speak\w*|spoken|aloud|sound|hear\w*|tts)\b/i, /speak|tts|speech/i]];
export const startAt = (proof, question) => { const side = SIDES.find(([q]) => q.test(question))?.[1]; return (side && proof.find((p) => side.test(p.what))) || proof[0]; };
const where = (p) => `${p.file}, line ${p.line}`;

/** Which of the app's services could this question be about? */
export function relevant(question, services) {
  const named = services.filter((s) => new RegExp(`\\b${s.name.split(' ')[0].replace(/[^\w]/g, '')}\\b`, 'i').test(question));
  const groups = Object.keys(WORDS).filter((g) => WORDS[g].test(question));
  const byWord = services.filter((s) => s.groups.some((g) => groups.includes(g)));
  const asksList = /\b(which|what|list)\b.*\b(services?|depend\w*|apis?|providers?|companies|uses?)\b/i.test(question) && !/\b(down|broken|fail\w*|stop\w*|not working|error)\b/i.test(question);
  const wantsSwap = /\b(instead of|replac\w*|alternatives?|switch (away )?from|swap\w*|back-?up for)\b/i.test(question);
  return { named, groups, wantsSwap, asksList: asksList && !wantsSwap, services: named.length ? [...new Set([...named, ...byWord])] : byWord, guessed: !named.length && !byWord.length };
}

/** The AI answers two small questions. This turns them into yes, no or unclear; anything else counts as unclear. */
export function parseReading(text) {
  const t = String(text ?? '').replace(/\[\d+\]/g, '').replace(/\*+/g, '').trim();
  const m = /\b(SAME|DIFFERENT)\b[^A-Za-z]*(EVERYONE|SOME)?\b/.exec(t.slice(0, 80));
  const affects = m?.[1] === 'DIFFERENT' ? 'no' : m?.[1] === 'SAME' && m[2] === 'EVERYONE' ? 'yes' : 'unclear';
  const why = (m ? t.slice(m.index + m[0].length) : t).replace(/^[\s.:,;"'—–-]+/, '').split(/(?<=[.!?])\s+/)[0].replace(/\s+([.,])/g, '$1').slice(0, 300);
  return { affects, same: m?.[1] === 'SAME', why: why ? why[0].toUpperCase() + why.slice(1) : '' };
}

/** The incident itself says it hits everyone. The AI sometimes answers "only some" because the notice also lists each region by name. */
export const forEveryone = (inc) => { const t = `${inc.title}. ${inc.text}`; return /\b(all|every) (regions?|customers?|users?|accounts?)\b/i.test(t) && !/\b(not|nearly|almost) (all|every)\b|\ball but\b|\bexcept\b|\b(recovered|restored|resolved|operational) (in|for) (all|every)\b/i.test(t); };
/** A problem in another region is settled by comparing names, with no AI. us-east-1 is left out, because other regions lean on it. */
export const elsewhere = (svc, inc) => Boolean(inc.region && inc.region !== 'us-east-1' && svc.regions?.length && !svc.regions.includes(inc.region));

/** The owner's complaint is left out on purpose: in testing it pushed the reader towards blaming the incident. */
export function incidentQuestion(svc, inc) {
  const facts = svc.facts.length ? svc.facts.map((f) => `- ${f}`).join('\n') : '- uses its library, details not known';
  return `${svc.name} sells several separate products and features. Compare two lists. Use only what is written here.

LIST A, what our app uses from ${svc.name}:
${facts}

LIST B, what is broken at ${svc.name}:
- ${inc.title}
- Parts: ${inc.parts.join(', ') || 'not listed'}
- Details: ${inc.text.slice(0, 500)}

Question 1: is the broken feature in LIST B one of the features in LIST A? Write SAME if it is, or DIFFERENT if LIST B names another feature or product. Do not assume the app uses anything that LIST A leaves out.
Question 2: does LIST B hit EVERYONE who uses the broken feature, or only SOME, such as certain regions, countries, networks or plans?

Reply with the two words, then one short plain sentence for the app's owner. Example: DIFFERENT SOME. The problem is in phone calls, and your app only sends email.`;
}

/** One AI reading, with a second try when the reply is empty or a service error arrives inside a normal reply. */
export async function readAnswer(produck, route, query) {
  for (let n = 1; ; n++) {
    const out = await produck.run('execute', Produck.pick({ route_id: route, body: { query, text: false } }, 'r.body?.answer'));
    if (out?.v) return parseReading(out.v);
    if (n >= 3) throw new Error(`no reply (${out?.s ?? 'empty'})`);
    await new Promise((r) => setTimeout(r, 900 * n));
  }
}

/** The rules that have the last word over the AI's reading. */
export function settle(r, svc, inc) {
  // "No" needs proof of how the app uses the service. Without any, we do not know.
  if (r.affects === 'no' && !svc.facts.length) r.affects = 'unclear';
  if (r.affects === 'unclear' && r.same && svc.facts.length && forEveryone(inc)) { r.affects = 'yes'; r.why = `${svc.name} says this affects everyone: "${inc.title}".`; }
  return r;
}

async function readIncident(produck, route, svc, inc, say, problem) {
  const t0 = Date.now();
  if (elsewhere(svc, inc)) { say({ kind: 'read', text: `${svc.name}: the problem in ${inc.place} is not in a region this app uses`, service: svc.id }); return { affects: 'no', why: `The problem is in ${inc.place}, and your app uses ${list(svc.regions)}.` }; }
  if (inc.region && !svc.regions?.length) return { affects: 'unclear', why: `The problem is only in ${svc.name}'s ${inc.place} region, and your code doesn't say which region you use. If you don't use ${inc.place}, this isn't the cause.` };
  if (!route) return { affects: 'unclear', why: `We could not compare this incident with your code, because ${problem ?? 'Produck offered no service for that just now'}.` };
  try {
    const r = await readAnswer(produck, route, incidentQuestion(svc, inc));
    settle(r, svc, inc);
    say({ kind: 'read', text: `${svc.name}: does "${inc.title}" affect this app? ${{ yes: 'Yes', no: 'No', unclear: 'Not sure' }[r.affects]}`, route, ms: Date.now() - t0, service: svc.id });
    return r;
  } catch (e) {
    say({ kind: 'fail', text: `${svc.name}: could not read the incident (${e.message})`, route, service: svc.id });
    return { affects: 'unclear', why: e.status === 402 ? `Our Produck credits have run out, so we could not compare this with your code. Read it yourself: "${inc.title}".` : 'We found an open incident but could not work out whether it affects this app.' };
  }
}

export function decide({ rel, guessed, blind = [] }) {
  const hit = rel.filter((s) => s.affects === 'yes');
  if (hit.length) return { verdict: 'them', hit };
  const unsure = rel.filter((s) => s.affects === 'unclear' || s.answers?.ok === false || ['unknown', 'unread'].includes(s.live.state));
  if (!rel.length || unsure.length) return { verdict: 'unsure', unsure };
  return { verdict: guessed || blind.length ? 'unsure' : 'us', unsure: [] };
}

function wording(d, rel, guessed, question = '', blind = []) {
  const cleared = rel.filter((s) => s.affects === 'no'), ok = rel.filter((s) => s.live.state === 'ok');
  const clearedText = cleared.map((s) => `${s.name} has an open problem, but it doesn't match how your app uses it.`).join(' ');
  const look = rel.find((s) => s.proof[0]?.kind === 'code') ?? rel[0];
  if (d.verdict === 'them') {
    const s = d.hit[0];
    return { title: `It looks like ${list(d.hit.map((x) => x.name))}, not you`, say: `It looks like the problem is ${list(d.hit.map((x) => x.name))}, not your app. ${s.reading.why}`, next: `Don't change working code yet. Follow the incident on ${s.name}'s status page, and tell your users it's a known problem there.` };
  }
  if (d.verdict === 'us') {
    const okText = ok.length ? `${list(ok.map((s) => s.name))} ${ok.length > 1 ? 'report' : 'reports'} no open problems.` : '';
    return { title: "It's probably on your side", say: `It's probably on your side. ${clearedText} ${okText}`.replace(/\s+/g, ' ').trim(), next: look?.proof[0] ? `Start where your app uses ${look.name}: ${where(startAt(look.proof, question))}. Check that its key is set and still valid.` : 'Check your latest code change and your keys.' };
  }
  const names = list((d.unsure ?? []).map((s) => s.name));
  if (blind.length && !names) return { title: "We can't tell yet", say: `I can't tell yet. ${rel.length ? `${list(rel.map((s) => s.name))} ${rel.length > 1 ? 'are' : 'is'} not the cause as far as I can see, but your` : 'Your'} app also uses ${list(blind)}, which I can't check.`, next: `Look at ${blind[0]}'s own status page before you change any code.` };
  if (!rel.length) return { title: "We can't tell", say: "I couldn't find an outside service in this project that matches your question, so I can't tell.", next: 'Say what broke in a few words, such as "payments fail" or "emails are not arriving".' };
  if (guessed && !names) return { title: "We can't tell yet", say: `None of the ${rel.length} services I checked reports a problem that matches your app. I need to know what broke to say more.`, next: 'Say which part broke, such as voice, login or payments.' };
  return { title: "We can't tell yet", say: `I can't tell yet. ${(d.unsure ?? []).some((s) => s.answers?.ok === false) ? `${list(d.unsure.filter((s) => s.answers?.ok === false).map((s) => s.name))} did not answer when I contacted it, whatever its status page says.` : (d.unsure ?? []).some((s) => s.affects === 'unclear') ? `There is an open problem at ${names} that might affect you.` : `I couldn't get a clear status from ${names}.`} ${clearedText}`.trim(), next: d.unsure?.[0]?.reading?.why || `Open the status page of ${names} and look for your region or feature.` };
}

const JOBS = { read: ['read a web page', 'extract the contents of web pages'], ask: ['answer a question', 'answer a question with citations'], speak: ['read text aloud', 'text to speech'] };
export const find = (produck, job) => produck.discover(...JOBS[job]);
/** Asks Produck for all three kinds of tool early, while the repository is still being read. */
export const warm = (produck) => { for (const job of Object.keys(JOBS)) find(produck, job).catch(() => {}); };

/** What to say when nobody asked about a problem. It never claims the app itself is fine. */
export function health(rel) {
  const hit = rel.filter((s) => s.affects === 'yes'), watch = rel.filter((s) => s.affects === 'unclear' || (s.answers?.ok === false && s.affects !== 'yes')), dark = rel.filter((s) => ['unread', 'unknown'].includes(s.live.state));
  const names = (a) => list(a.map((s) => s.name)), seen = rel.length - dark.length;
  const missed = dark.length ? ` I couldn't get a clear status from ${names(dark)}.` : '';
  const other = rel.filter((s) => s.affects === 'no');
  const aside = other.length ? ` ${names(other)} ${other.length > 1 ? 'have open problems' : 'has an open problem'}, but not in a part your app uses.` : '';
  if (hit.length) return { title: `${names(hit)} ${hit.length > 1 ? 'have problems' : 'has a problem'} that can affect this app`, say: `I found a problem before you asked. ${hit[0].name}: ${hit[0].reading.why}${watch.length ? ` Also keep an eye on ${names(watch)}.` : ''}${missed}`, next: `Follow the incident on ${hit[0].name}'s status page and warn your users. Your own code is probably not the cause.` };
  const silent = watch.filter((s) => s.answers?.ok === false && !s.affects);
  if (watch.length && silent.length === watch.length) return { title: `${names(silent)} did not answer us`, say: `${names(silent)} did not answer when I contacted ${silent.length > 1 ? 'them' : 'it'} directly, twice, even though no open problem that matches is listed.${aside}${missed}`, next: 'Check again in a minute. If it stays silent, the problem is probably there and not in your code.' };
  if (watch.length) return { title: `Keep an eye on ${names(watch)}`, say: `${names(watch)} ${watch.length > 1 ? 'have open problems' : 'has an open problem'} that might affect this app.${aside}${missed}`, next: watch[0].reading?.why || `Open ${watch[0].name}'s status page and look for your region or feature.` };
  if (!seen) return { title: "We couldn't check right now", say: `I couldn't get a clear status from any of the ${rel.length} services.`, next: 'Try again in a minute.' };
  return { title: 'No known outside problems right now', say: `I checked ${seen} outside service${seen > 1 ? 's' : ''}, and none reports a problem that matches this app.${aside}${missed}`, next: 'This looks at outside services, not at bugs in your own code. If something is failing, tell me what broke.' };
}

/** Run a full check. `say` receives each step as it happens. */
export async function check({ produck, repo, files, known, probe = reach, question = '', auto = false, block = false, say = () => {} }) {
  const t0 = Date.now(), all = known?.services ?? findServices(files);
  const count = known?.count ?? files.length, extra = known?.extra ?? (files ? seenOnly(files) : []);
  const alsoSaw = extra.length ? ` I also saw ${list(extra)}, which I can't check yet.` : '';
  say({ kind: 'scan', text: `Read ${count} files and found ${all.length} outside service${all.length === 1 ? '' : 's'}`, ms: Date.now() - t0 });
  const q = relevant(question, all);
  const base = { repo, question, at: new Date().toISOString(), services: all.map(({ id, name, used, proof }) => ({ id, name, used, proof })) };
  if ((q.asksList && !auto) || !all.length) {
    const text = all.length ? `This app uses ${all.length} outside services that I know: ${list(all.map((s) => s.name))}.${alsoSaw}` : `I didn't find any outside service I can check in this project.${alsoSaw}`;
    return { ...base, verdict: 'info', title: all.length ? `${all.length} outside services found` : 'No known services found', say: text, next: all.length ? 'Ask about a problem, such as "login stopped working".' : `This tool knows ${SERVICES.length} common services. Yours may use others.`, checked: [] };
  }
  const order = { code: 0, installed: 1, setting: 2 };
  const picked = auto || q.wantsSwap ? [...all].sort((a, b) => order[a.used] - order[b.used]).slice(0, MAX_HEALTH) : (q.guessed ? all.filter((s) => s.used === 'code') : q.services).slice(0, MAX_CHECKED);
  say({ kind: 'pick', text: q.wantsSwap && !auto ? `Looking for another service to use instead of ${q.named[0]?.name ?? 'one of yours'}` : auto ? `Checking ${picked.length} services without waiting for a question` : q.guessed ? 'The question names no clear part, so all services used in code are checked' : `Could be involved: ${list(picked.map((s) => s.name))}` });

  const reader = () => find(produck, 'read').catch((e) => { say({ kind: 'fail', text: `Produck could not offer a page reader (${e.message})` }); return { routes: [], down: true }; });
  if (q.wantsSwap && !auto) {
    if (!q.named.length) return { ...base, verdict: 'info', title: 'Which service?', say: `Tell me which service to replace. This app uses ${list(all.map((s) => s.name))}.`, next: `Ask, for example, "What can I use instead of ${all[0].name}?"`, checked: [] };
    const swap = await findSwap({ produck, svc: q.named[0], readers: (await reader()).routes, say });
    return { ...base, verdict: 'swap', title: swap.title, say: swap.say, next: swap.next, swap, checked: [], ms: Date.now() - t0 };
  }
  find(produck, 'ask').catch(() => {}); // asked early, so it is ready if an incident turns up
  const found = await reader();
  if (!found.down && !found.routes.some((r) => READS.test(r))) { found.routes = [...USUAL.read, ...found.routes]; say({ kind: 'retry', text: "Produck's search left out its page readers, so the usual ones are used" }); }
  say({ kind: 'discover', text: `Produck offered ${found.routes.length} ways to read a web page${found.saved ? ' (saved)' : ''}`, routes: found.routes.slice(0, 5) });
  const rel = await few(picked, async (s) => {
    const [live, answers] = await Promise.all([readStatus(produck, s, found.routes, { block, say }), probe(s.id)]);
    if (answers && !answers.ok) say({ kind: 'warn', text: `${s.name}: its API did not answer us twice${answers.code ? ` (error ${answers.code})` : ''}`, route: 'direct', service: s.id });
    return { ...s, live, answers };
  });
  const tried = rel.filter((s) => s.answers); if (tried.length) say({ kind: 'ok', text: `Contacted ${tried.length} API${tried.length > 1 ? 's' : ''} directly: ${tried.filter((s) => s.answers.ok).length} answered`, route: 'direct' });

  const open = rel.filter((s) => s.live.incidents.length);
  if (open.length) {
    const answers = (r) => r.routes.find((x) => /^exa:post:.*\/answer$/.test(x)), ask = () => find(produck, 'ask').then(answers, (e) => { problem = e.status === 401 ? 'no working Produck key is set' : e.status === 402 ? 'the Produck credits have run out' : 'Produck did not answer'; say({ kind: 'retry', text: `Produck's search failed (${e.message})` }); });
    let problem, route = await ask() ?? answers(found); if (!route && !problem) { produck.forget?.('ask'); route = await ask(); }
    // The search is sometimes patchy. This route has worked before, so it is tried even when the search leaves it out.
    const known = !route && !problem; if (known) route = USUAL.ask;
    say({ kind: 'discover', text: known ? "Produck's search left out its question service, so the usual one is used" : route ? 'Produck found a service to read the incidents' : 'No service is available to read the incidents', routes: route ? [route] : [] });
    await few(open, async (s) => {
      const reads = await Promise.all(s.live.incidents.slice(0, 3).map((i) => readIncident(produck, route, s, i, say, problem)));
      const rank = { yes: 0, unclear: 1, no: 2 }, n = reads.map((r, i) => [rank[r.affects], i]).sort((a, b) => a[0] - b[0])[0][1];
      s.affects = s.live.incidents.length > 3 && reads[n].affects === 'no' ? 'unclear' : reads[n].affects; s.reading = reads[n]; s.incident = s.live.incidents[n];
    }, 3);
  }
  const blind = q.guessed || q.named.length ? [] : extra.filter((name) => SEEN.find(([n]) => n === name)?.[2].some((g) => q.groups.includes(g)));
  const d = auto ? { verdict: 'health' } : decide({ rel, guessed: q.guessed, blind });
  const weight = (s) => ({ yes: 0, unclear: 1, no: 2 }[s.affects] ?? (s.live.state === 'ok' ? 4 : 3)); if (auto) rel.sort((a, b) => weight(a) - weight(b));
  // When a service is really down for this app, look for a way out straight away.
  const down = rel.find((s) => s.affects === 'yes'), swap = down && jobsOf(down).length ? await findSwap({ produck, svc: down, readers: found.routes, say }) : null;
  const text = auto ? health(rel) : wording(d, rel, q.guessed, question, blind), ready = swap?.jobs.some((j) => j.options.some((o) => o.tried !== false && o.state !== 'incident'));
  if (auto || !blind.length && ['us', 'unsure'].includes(d.verdict)) text.say += alsoSaw;
  if (ready) text.say += ` A way out: ${swap.say}`;
  return { ...base, verdict: d.verdict, ...text, swap, ms: Date.now() - t0,
    checked: rel.map((s) => ({ id: s.id, name: s.name, used: s.used, state: s.live.state, url: s.live.url, route: s.live.route, affects: s.affects ?? null, why: s.reading?.why ?? null, canSwap: jobsOf(s).length > 0, answers: s.answers ?? null, incident: s.incident ?? null, facts: s.facts.slice(0, 6), proof: [...new Set([startAt(s.proof, question), ...s.proof])].filter(Boolean).slice(0, 3) })) };
}
