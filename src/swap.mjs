// Finds another service for the same job. Produck says what exists; we try it live where no extra account is needed.
import { Produck } from './produck.mjs';
import { SERVICES } from './services.mjs';
import { readStatus } from './status.mjs';

// `fits` keeps only routes that really do the job, because a word search also returns look-alikes.
const JOBS = {
  'text-to-speech': { words: 'text to speech', fits: /:post:.*(\/text-to-speech\/\{voice_id\}|\/v1\/speak|\/audio\/speech)$/ },
  'speech-to-text': { words: 'speech to text transcription', fits: /:post:.*(\/speech-to-text|\/v1\/listen|\/audio\/transcriptions)$/ },
  'chat replies': { words: 'ai chat completion', fits: /:post:.*\/chat\/completions$/ },
  embeddings: { words: 'text embeddings', fits: /:post:.*\/embed(dings)?$/ },
  email: { words: 'send email', fits: /:post:.*(\/mail\/send|\/emails)$/ },
  payments: { words: 'accept payments checkout', fits: /:post:.*\/checkout\/(sessions|orders)\b/ },
  'sign-in': { words: 'user login authentication', fits: /^(clerk|supabase|auth0):/ },
  'text messages': { words: 'send sms text message', fits: /:post:.*\/(Messages|sms)(\.json)?$/ },
};
const FIRST_GROUP = { ai: 'chat replies', email: 'email', pay: 'payments', sms: 'text messages', auth: 'sign-in' }, BY_ID = { voyage: 'embeddings' };
// Small, harmless live tries. Nothing is sent to a real person and nothing is saved.
const TRIES = {
  'elevenlabs:post:/v1/text-to-speech/{voice_id}': [{ path_params: { voice_id: 'JBFqnCBsd6RMkjVDRZzb' }, body: { text: 'Hello.' } }, 'r.status < 300 && Boolean(r.body?.file || r.body?.audio)'],
  'deepgram:post:/v1/speak': [{ query: { model: 'aura-2-thalia-en', encoding: 'opus', container: 'ogg', bit_rate: 12000 }, body: { text: 'Hello.' } }, 'Boolean(r.body?.audio)'],
};
const title = (id) => SERVICES.find((s) => s.id === id)?.name ?? { paypal: 'PayPal', together: 'Together AI', auth0: 'Auth0' }[id] ?? id.replace(/(^|-)(\w)/g, (_, a, b) => (a ? ' ' : '') + b.toUpperCase());

/** The jobs this app uses a service for, taken from its code. Falls back to what the service is known for. */
export function jobsOf(svc) {
  const seen = (svc.facts ?? []).map((f) => /\(([a-z -]+)\)$/.exec(f)?.[1]).filter((j) => JOBS[j]);
  const usual = BY_ID[svc.id] ?? FIRST_GROUP[svc.groups?.[0]];
  return seen.length ? [...new Set(seen)].slice(0, 2) : usual ? [usual] : [];
}

async function options(produck, svc, job, readers, say) {
  const all = await produck.options(job, JOBS[job].words), best = new Map();
  for (const o of all) if (JOBS[job].fits.test(o.route) && o.provider !== svc.id && !best.has(o.provider)) best.set(o.provider, o);
  say({ kind: 'discover', text: `Produck offered ${best.size} other service${best.size === 1 ? '' : 's'} for ${job}`, routes: [...best.values()].map((o) => o.route).slice(0, 4) });
  const found = await Promise.all([...best.values()].slice(0, 3).map(async (o) => {
    const known = SERVICES.find((s) => s.id === o.provider), name = title(o.provider);
    const attempt = async () => {
      const t = o.access !== 'connect_required' && TRIES[o.route]; if (!t) return null;
      const t0 = Date.now();
      try {
        const out = await produck.run('execute', Produck.pick({ route_id: o.route, ...t[0] }, t[1]), { tries: 2 }), worked = out?.v === true;
        say({ kind: worked ? 'ok' : 'fail', text: `${name}: live try for ${job} ${worked ? 'worked' : 'failed'}`, route: o.route, ms: Date.now() - t0, service: o.provider }); return worked;
      } catch (e) { say({ kind: 'fail', text: `${name}: live try failed (${e.message})`, route: o.route, service: o.provider }); return false; }
    };
    const [tried, live] = await Promise.all([attempt(), known ? readStatus(produck, known, readers, { say }) : { state: 'unknown' }]);
    return { id: o.provider, name, route: o.route, tried, state: live.state, url: live.url ?? null, needsAccount: o.access === 'connect_required' };
  }));
  const score = (o) => (o.tried === true ? 0 : o.tried === false ? 4 : 2) + (o.state === 'incident' ? 3 : o.state === 'ok' ? 0 : 1);
  return found.sort((a, b) => score(a) - score(b));
}

export async function findSwap({ produck, svc, readers, say }) {
  const jobs = await Promise.all(jobsOf(svc).map(async (job) => ({ job, options: await options(produck, svc, job, readers, say).catch((e) => { say({ kind: 'fail', text: `Could not look for ${job}: ${e.message}` }); return []; }) })));
  const code = svc.proof.filter((p) => p.kind === 'code'), change = (code.length ? code : svc.proof).slice(0, 6).map(({ file, line, what }) => ({ file, line, what }));
  return { id: svc.id, service: svc.name, jobs, change, ...words(svc, jobs, change) };
}

export function words(svc, jobs, change) {
  const good = jobs.filter((j) => j.options.some((o) => o.tried !== false && o.state !== 'incident'));
  if (!good.length) return { title: `No safe replacement found for ${svc.name}`, say: jobs.length ? `I couldn't find another service through Produck that I can recommend for ${jobs.map((j) => j.job).join(' or ')}.` : `I know your app uses ${svc.name}, but not clearly enough for what, so I won't guess a replacement.`, next: `Keep ${svc.name} for now and follow its status page.` };
  const line = ({ job, options }) => {
    const o = options[0], state = o.state === 'ok' ? 'its status page shows no open problems' : "I couldn't confirm its status";
    return o.tried ? `For ${job}, use ${o.name}. I tried it just now and it worked, and ${state}.` : `For ${job}, ${o.name} can do it, and ${state}. You need an account before it can be tried.`;
  };
  const missing = jobs.filter((j) => !good.includes(j)).map((j) => j.job), names = [...new Set(good.map((j) => j.options[0].name))];
  // Start with the line that does the job we could really try.
  const side = { 'text-to-speech': /speak|tts|speech/i, 'speech-to-text': /listen|transcri|stt/i }[(good.find((j) => j.options[0].tried) ?? good[0]).job], first = (side && change.find((c) => side.test(c.what))) || change[0];
  return {
    title: `${names.join(' and ')} could replace ${svc.name}`,
    say: good.map(line).join(' ') + (missing.length ? ` I found nothing safe for ${missing.join(' or ')}.` : ''),
    next: `${first ? `To switch, start at ${first.file}, line ${first.line}, and add a key for ${names.join(' and ')}.` : `To switch, add a key for ${names.join(' and ')}.`} Test it on a copy first: prices, voices and limits differ.`,
  };
}
