// Answers one question: is the problem in this app, or in a service it depends on?
// The AI only reads incidents. The verdict is worked out by the rules below.
import { findServices, seenOnly } from './scan.mjs';
import { readStatus } from './status.mjs';
import { WORDS, SERVICES, SEEN, DATABASES } from './services.mjs';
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

// Some names are everyday words: "the page does not render", "a daily report". They count only when the sentence uses them as a name.
const EVERYDAY = /^(render|daily|linear|notion|resend|sanity|together|zoom|segment)$/i;
export function isNamed(name, question) {
  const word = /^(Google|Together|Azure|Voyage)\b/.test(name) ? name : name.split(' ')[0].replace(/[^\w]/g, '');
  if (!EVERYDAY.test(word)) return new RegExp(`\\b${word}\\b`, 'i').test(question) || (name === 'Google Cloud' && /\bgcp\b/i.test(question));
  const w = word.toLowerCase(), q = ` ${question} `;
  return new RegExp(`\\b(on|at|with|using|from|via|by|through|of|is|has|instead of|replace)\\s+${w}\\b(?!\\s+(the|a|an|my|our|it|report|email|limit|job)s?\\b)`, 'i').test(q)
    || new RegExp(`\\b${w}('s|\\s+(api|status|outage|account|is|has|was|down|itself))\\b`, 'i').test(q)
    || new RegExp(`[a-z,]\\s+${w[0].toUpperCase()}${w.slice(1)}\\b`).test(q);
}

// What a fact or an incident is about, in the same groups as the words people use.
const ABOUT = [['voice', /speech|voice|aloud|transcri|\btts\b|\bstt\b|audio/i], ['ai', /chat repl|chat\/completions|ai repl|\bchat completions|responses api|messages api|\/responses|\bmodels?\b|claude|\bgpt/i], ['sms', /text message|\bsms\b|\bmms\b|login code|verify/i], ['call', /phone call|\bcalls\b(?! (api|agent|\w+\.))|meeting|\brooms?\b/i],
  ['email', /\be-?mail|mail\/send/i], ['pay', /payment|checkout|refund|subscription|\bcharge|invoice/i], ['auth', /sign(s|ing)? (people )?in\b|sign-?in|log-?in|oauth|\bauth/i], ['db', /database|postgres|dynamodb|firestore|redis|backup|restore|recovery|rest\/v1|cluster/i], ['files', /storage|stores files|upload|\bs3\b|\bblob\b|\br2\b|image/i],
  ['search', /search|embedding|vector|index/i], ['jobs', /queue|event|kafka|\bsqs\b|lambda|function/i], ['host', /deploy|web service|hosting|builds?\b/i], ['chat', /push message|channel|posts messages/i], ['repo', /repos|pulls|commits|git\b|actions/i]];
const topics = (text, groups) => ABOUT.filter(([g, re]) => groups.includes(g) && re.test(text)).map(([g]) => g);
/** Is this service's problem about the thing the person asked about? An outage in chat replies does not explain a broken payment page. */
export function aboutIt(s, q) {
  if (!q || q.named?.some((n) => n.id === s.id)) return true;
  if (q.guessed || (q.groups && !s.groups.some((g) => q.groups.includes(g)))) return false;
  if (s.groups.length < 2) return true;
  const inc = topics([s.incident?.title, ...(s.incident?.parts ?? [])].join('. '), s.groups), mine = inc.length ? inc : topics((s.facts ?? []).join('. '), s.groups);
  return !mine.length || mine.some((g) => q.groups.includes(g));
}

/** "Login works but payments fail" is about payments. The part that is said to be fine is left out. */
export function complaint(question) {
  const parts = question.split(/\b(?:but|however|though|although|while|yet)\b|[,;]|\.(?=\s)/i).map((p) => p.trim()).filter(Boolean);
  const fine = (p) => /\b(works?|working|(is|are|looks?|seems?) (still |all )?(fine|ok|okay|good|normal|up))\b/i.test(p) && !/\b(not|never|no longer|stopped|stops|only|sometimes|slowly|cannot|nothing|nobody|isn't|doesn't|don't|aren't|won't|can't|until|used to)\b/i.test(p);
  const bad = parts.filter((p) => !fine(p)); return bad.length && bad.length < parts.length ? bad.join('. ') : question;
}

/** Which of the app's services could this question be about? */
export function relevant(asked, services) {
  const question = complaint(asked);
  const named = services.filter((s) => isNamed(s.name, question));
  const groups = Object.keys(WORDS).filter((g) => WORDS[g].test(question));
  const byWord = services.filter((s) => s.groups.some((g) => groups.includes(g)));
  const asksList = /\b(which|what|list)\b.*\b(services?|depend\w*|apis?|providers?|companies|uses?)\b/i.test(question) && !/\b(down|broken|fail\w*|stop\w*|not working|error)\b/i.test(question);
  const wantsSwap = /\b(instead of|replac\w*|alternatives?|switch (away )?from|swap\w*|back-?up for)\b/i.test(question);
  return { named, groups, wantsSwap, asksList: asksList && !wantsSwap, services: named.length ? [...new Set([...named, ...byWord])] : byWord, guessed: !named.length && !byWord.length };
}

/** The AI fills in a short form: what broke, whether the app uses it, and who is hit. These rules turn the form into yes, no or unclear. Anything else counts as unclear. */
export function parseReading(text) {
  const t = String(text ?? '').replace(/\[\d+\]/g, '').replace(/\*+/g, '').trim();
  const match = /\b(SAME|PART|DIFFERENT)\b/.exec(t)?.[1], who = /\b(EVERYONE|INSIDE|OUTSIDE|UNKNOWN)\b/.exec(t)?.[1];
  const affects = match === 'DIFFERENT' || (match && who === 'OUTSIDE') ? 'no' : match === 'SAME' && (who === 'EVERYONE' || who === 'INSIDE') ? 'yes' : 'unclear';
  const why = (/\bWHY:\s*([\s\S]+)/.exec(t)?.[1] ?? (match ? '' : t)).replace(/^[\s.:,;"'—–-]+/, '').split(/(?<=[.!?])\s+/)[0].replace(/\s+([.,])/g, '$1').slice(0, 300);
  const limit = /\bLIMIT:\s*(.*?)\.?\s*(?=WHO:|WHY:|$)/s.exec(t)?.[1].trim() ?? '';
  return { affects, same: match === 'SAME', limit: /^(none|no\b|n\/a|all\b|every|global|worldwide|unknown|not )/i.test(limit) ? '' : limit.slice(0, 120), why: why ? why[0].toUpperCase() + why.slice(1) : '' };
}

/** The incident itself says it hits everyone. The AI sometimes answers "only some" because the notice also lists each region by name. */
const ALL = /\b(all|every) (regions?\b|(customers?|users?|accounts?)\b(?! (in|on|using|with|who|whose|from|at|of|located)\b))/i, HURTS = /\b(not working|unavailable|unable|fail\w*|down|degrad\w*|errors?|delay\w*|outage|cannot|can't|affect(s|ed|ing)?|impact(s|ed|ing)?|broken|slow)\b/i;
const SOFT = /\b(not|nearly|almost) (all|every)\b|\ball but\b|\bexcept\b|\b(fix|rolled|rolling|recovered|restored|resolved|mitigated|operational|apologi[sz]e\w*|thank|sorry|monitoring|no longer|unaffected)\b/i;
/** Only a sentence that itself reports the trouble counts. "A fix has reached all regions" and "we apologise to all customers" do not. */
export const forEveryone = (inc) => [inc.title, ...String(inc.text ?? '').split(/(?<=[.!?])\s+|\n+/)].some((t) => ALL.test(t) && HURTS.test(t) && !SOFT.test(t));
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

Work in this order.
1. BROKEN: name the exact feature that is broken. If only logs, a dashboard, a website, billing or one payment method is broken, name that, not the whole product.
2. MATCH: compare BROKEN with each line of LIST A. Write SAME if one of them is that feature. Write DIFFERENT if they are all other features or products, even from the same company. Write PART only if a line in LIST A is a bundle that contains the broken feature as an option, such as a hosted checkout page and one payment method. Do not assume the app uses anything that LIST A leaves out, and do not write PART just because both belong to one company.
3. LIMIT: name the region, country, network, plan, model or provider that the problem is limited to, or write none. "Some users", "some requests", "partial" and "elevated errors" are not limits.
4. WHO: write EVERYONE if there is no limit. Write INSIDE if LIST A shows the app is within the limit, OUTSIDE if LIST A shows it is not, and UNKNOWN if LIST A does not say.
5. WHY: one short plain sentence for the app's owner.

Reply on one line, like this: BROKEN: phone calls. MATCH: DIFFERENT. LIMIT: India. WHO: UNKNOWN. WHY: The problem is in phone calls, and your app only sends email.`;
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

// Words too general to prove that an app is inside a limit.
const PLAIN_WORDS = new Set('claude gpt openai anthropic chat text speech voice message messages payment payments email emails database storage data the and for from with api apis service services users customers requests some subset only default managed provider providers model models region regions network networks your our app apps calls uses sends gets reads'.split(' '));
const shares = (limit, facts) => { const f = facts.join(' ').toLowerCase(); return (limit.toLowerCase().match(/[a-z0-9][a-z0-9-]{2,}/g) ?? []).some((w) => !PLAIN_WORDS.has(w) && f.includes(w)); };

/** The rules that have the last word over the AI's reading. */
export function settle(r, svc, inc) {
  // A problem limited to one country, network or model is only ours if the code shows we are inside that limit. The AI's word is not enough.
  if (r.affects === 'yes' && r.limit && !shares(r.limit, [...svc.facts, ...(svc.regions ?? [])])) { r.affects = 'unclear'; r.why = `The problem is limited to ${r.limit}, and your code doesn't show whether that includes you.`; }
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

export function decide({ rel, guessed, blind = [], q = null }) {
  const all = rel.filter((s) => s.affects === 'yes'), hit = all.filter((s) => aboutIt(s, q));
  if (hit.length) return { verdict: 'them', hit };
  if (all.length) return { verdict: 'unsure', unsure: all, aside: all };
  // Services that don't fit the question are looked at too, but only a real outage there changes the answer.
  rel = rel.filter((s) => !s.side);
  const unsure = rel.filter((s) => s.affects === 'unclear' || s.answers?.ok === false || ['unknown', 'unread'].includes(s.live.state));
  if (!rel.length || unsure.length) return { verdict: 'unsure', unsure };
  return { verdict: guessed || blind.length ? 'unsure' : 'us', unsure: [] };
}

function wording(d, rel, guessed, question = '', blind = []) {
  const near = rel.filter((s) => s.side && s.affects === 'unclear'); rel = rel.filter((s) => !s.side);
  const cleared = rel.filter((s) => s.affects === 'no'), ok = rel.filter((s) => s.live.state === 'ok');
  const clearedText = cleared.map((s) => `${s.name} has an open problem, but it doesn't match how your app uses it.`).join(' ');
  const look = rel.find((s) => s.proof[0]?.kind === 'code') ?? rel[0];
  if (d.verdict === 'them') {
    const s = d.hit[0];
    return { title: `It looks like ${list(d.hit.map((x) => x.name))}, not you`, say: `It looks like the problem is ${list(d.hit.map((x) => x.name))}, not your app. ${s.reading.why}`, next: `Don't change working code yet. Follow the incident on ${s.name}'s status page, and tell your users it's a known problem there.` };
  }
  if (d.verdict === 'us') {
    const nearText = near.length ? `${list(near.map((s) => s.name))} ${near.length > 1 ? 'have open problems' : 'has an open problem'} too, which might matter if this part uses ${near.length > 1 ? 'them' : 'it'}.` : '';
    const okText = ok.length ? `${list(ok.map((s) => s.name))} ${ok.length > 1 ? 'report' : 'reports'} no open problems.` : '';
    return { title: "It's probably on your side", say: `It's probably on your side. ${clearedText} ${okText} ${nearText}`.replace(/\s+/g, ' ').trim(), next: look?.proof[0] ? `Start where your app uses ${look.name}: ${where(startAt(look.proof, question))}. Check that its key is set and still valid.` : 'Check your latest code change and your keys.' };
  }
  const names = list((d.unsure ?? []).map((s) => s.name));
  if (d.aside) return { title: `${names} ${d.aside.length > 1 ? 'have problems' : 'has a problem'}, but is it this one?`, say: `I can't tell yet. ${d.aside[0].name} has an open problem that hits this app: "${d.aside[0].incident?.title}". ${guessed ? "But you didn't say which part broke." : "But it doesn't look like the thing you asked about."}`, next: guessed ? 'Say which part broke, such as voice, login or payments.' : `If the broken part needs ${d.aside[0].name}, wait for them. If it doesn't, look in your own code.` };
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
  const count = known?.count ?? files.length, extra = known?.extra ?? (files ? seenOnly(files, all) : []);
  const alsoSaw = extra.length ? ` I also saw ${list(extra)}, which I can't check yet.` : '';
  say({ kind: 'scan', text: `Read ${count} files and found ${all.length} outside service${all.length === 1 ? '' : 's'}`, ms: Date.now() - t0 });
  const q = relevant(question, all);
  const base = { repo, question, at: new Date().toISOString(), services: all.map(({ id, name, used, proof }) => ({ id, name, used, proof })) };
  if ((q.asksList && !auto) || !all.length) {
    const text = all.length ? `This app uses ${all.length} outside services that I know: ${list(all.map((s) => s.name))}.${alsoSaw}` : `I didn't find any outside service I can check in this project.${alsoSaw}`;
    return { ...base, verdict: 'info', title: all.length ? `${all.length} outside services found` : 'No known services found', say: text, next: all.length ? 'Ask about a problem, such as "login stopped working".' : `This tool knows ${SERVICES.length} common services. Yours may use others.`, checked: [] };
  }
  const order = { code: 0, installed: 1, setting: 2 };
  // A broken payment page can also be a broken database, so the other services in the code are looked at as well.
  const side = auto || q.wantsSwap || q.guessed ? [] : all.filter((s) => s.used === 'code' && !q.services.includes(s)).slice(0, Math.max(0, MAX_CHECKED - q.services.length)).map((s) => ({ ...s, side: true }));
  const picked = auto || q.wantsSwap ? [...all].sort((a, b) => order[a.used] - order[b.used]).slice(0, MAX_HEALTH) : (q.guessed ? all.filter((s) => s.used === 'code') : q.services).slice(0, MAX_CHECKED);
  say({ kind: 'pick', text: q.wantsSwap && !auto ? `Looking for another service to use instead of ${q.named[0]?.name ?? 'one of yours'}` : auto ? `Checking ${picked.length} services without waiting for a question` : q.guessed ? 'The question names no clear part, so all services used in code are checked' : `Could be involved: ${list(picked.map((s) => s.name))}${side.length ? `. Also looking at ${list(side.map((s) => s.name))}` : ''}` });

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
  const rel = await few([...picked, ...side], async (s) => {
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
  const blind = q.guessed || q.named.length ? [] : extra.filter((name) => [...SEEN, ...DATABASES].find(([n]) => n === name)?.[2].some((g) => q.groups.includes(g)));
  const d = auto ? { verdict: 'health' } : decide({ rel, guessed: q.guessed, blind, q });
  const weight = (s) => ({ yes: 0, unclear: 1, no: 2 }[s.affects] ?? (s.live.state === 'ok' ? 4 : 3)); if (auto) rel.sort((a, b) => weight(a) - weight(b));
  // When a service is really down for this app, look for a way out straight away.
  const down = auto || d.verdict === 'them' ? (d.hit ?? rel).find((s) => s.affects === 'yes') : null, swap = down && jobsOf(down).length ? await findSwap({ produck, svc: down, readers: found.routes, say }) : null;
  const text = auto ? health(rel) : wording(d, rel, q.guessed, question, blind), ready = swap?.jobs.some((j) => j.options.some((o) => o.tried !== false && o.state !== 'incident'));
  if (auto || !blind.length && ['us', 'unsure'].includes(d.verdict)) text.say += alsoSaw;
  if (ready) text.say += ` A way out: ${swap.say}`;
  return { ...base, verdict: d.verdict, ...text, swap, ms: Date.now() - t0,
    checked: rel.map((s) => ({ id: s.id, name: s.name, used: s.used, state: s.live.state, url: s.live.url, route: s.live.route, affects: s.affects ?? null, why: s.reading?.why ?? null, canSwap: jobsOf(s).length > 0, answers: s.answers ?? null, incident: s.incident ?? null, facts: s.facts.slice(0, 6), proof: [...new Set([startAt(s.proof, question), ...s.proof])].filter(Boolean).slice(0, 3) })) };
}
