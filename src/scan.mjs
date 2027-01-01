// Works out which services an app uses, and how, with plain rules. No AI, and no code leaves this process.
import { SERVICES, SEEN } from './services.mjs';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const TEST = /(^|\/)(tests?|__tests__|spec|e2e|fixtures?|mocks?|examples?|evals?|samples?)\/|\.(test|spec)\.|(^|\/)test_/i;
const ENV_FILE = /(^|\/)\.env[\w.-]*$/, MANIFEST = /(^|\/)(package\.json|pyproject\.toml|requirements[\w.-]*|Pipfile|Gemfile|go\.mod|composer\.json|pubspec\.yaml)$/;
const CONFIG = /\.(json|ya?ml|toml|txt|cfg|ini|html)$|Dockerfile$|Procfile$/i;

const RULES = SERVICES.map((s) => {
  const mods = [...new Set([...s.pkg, ...s.pkg.map((p) => p.replace(/-/g, '_'))])].map(esc).join('|');
  const word = esc(s.id.replace(/-/g, '_'));
  return {
    s,
    dep: s.pkg.length ? new RegExp(`(^|["'\\s/])(${s.pkg.map(esc).join('|')})(\\[[\\w,\\s-]*\\])?(["']\\s*:|\\s*([=<>~!]=|[<>=@;"',]|$))`, 'i') : null,
    imp: mods ? new RegExp(`(from\\s+["']?(${mods})["'\\s./]|import\\s+(${mods})(\\s|\\.|,|$)|import\\s*\\(?["'](${mods})["'/]|require\\(["'](${mods})["'/])`) : null,
    plug: new RegExp(`from\\s+livekit\\.plugins\\s+import\\b[^\\n]*\\b${word}\\b`),
    host: s.host.length ? new RegExp(`(?:^|[^\\w-])((?:[\\w-]+\\.)*(?:${s.host.map(esc).join('|')})[\\w/.-]{0,70})`, 'i') : null,
    env: new RegExp(`\\b(?:NEXT_PUBLIC_|VITE_)?(${s.env.map(esc).join('|')})[A-Z0-9_]*\\b`),
    member: new RegExp(`\\b${word}\\.([A-Z]\\w{1,30})\\s*\\(`),
  };
});
// Plain names for common short forms, so "STT" or "/speak" is read as the product it is.
const PLAIN = [[/\b(STT|listen|transcri\w*|speech-to-text)\b/i, 'speech-to-text'], [/\b(TTS|speak|text-to-speech)\b/i, 'text-to-speech'], [/\b(agent\/converse|converse|VoiceAgent|convai)\b/i, 'voice agent'],
  [/chat\/completions|\bmessages$/i, 'chat replies'], [/embeddings?\b/i, 'embeddings'], [/oauth|authorize|access_token/i, 'sign-in'], [/\/Messages\b/i, 'text messages'], [/\/Calls\b/i, 'phone calls']];
const plain = (f) => { const n = PLAIN.find(([re]) => re.test(f))?.[1]; return n ? `${f} (${n})` : f; };
// Library calls that show which product is used, when no web address is written in the code.
const DOES = { twilio: [[/\bmessages\.create\b/, 'sends text messages (SMS)'], [/\bcalls\.create\b/, 'makes phone calls'], [/\bverif(y|ications)\b.*\.create\b/, 'sends login codes with Twilio Verify']],
  resend: [[/\bemails\.send\b/, 'sends emails']], stripe: [[/\bcheckout\.sessions\.create\b/, 'opens Stripe Checkout'], [/\bpaymentIntents\.create\b/, 'takes card payments']], razorpay: [[/\borders\.create\b/, 'creates payment orders']],
  aws: [[/S3Client|client-s3|client\(['"]s3['"]|AWS\.S3\b/, 'stores files in Amazon S3'], [/DynamoDB|client-dynamodb|['"]dynamodb['"]/, 'uses the Amazon DynamoDB database'], [/client-ses\b|['"]ses(v2)?['"]/, 'sends emails with Amazon SES'], [/client-sqs|['"]sqs['"]/, 'uses Amazon SQS queues'], [/client-lambda|['"]lambda['"]/, 'runs AWS Lambda functions'], [/bedrock-runtime/, 'gets AI replies from Amazon Bedrock']],
  firebase: [[/firebase\/auth|getAuth\(|\bauth\(\)/, 'signs people in with Firebase Authentication'], [/firebase\/firestore|getFirestore\(|\bfirestore\(\)/, 'stores data in Cloud Firestore'], [/firebase\/database|getDatabase\(/, 'stores data in Firebase Realtime Database'], [/firebase\/storage|getStorage\(/, 'stores files in Firebase Storage'], [/firebase\/messaging|getMessaging\(|\bmessaging\(\)/, 'sends push messages with Firebase Cloud Messaging']],
  auth0: [[/auth0/i, 'signs people in with Auth0']] };
// An AWS problem usually stays in one region, so the app's own regions matter.
const REGION = /\b(?:us|eu|ap|sa|ca|me|af|il|mx|cn)(?:-gov)?-(?:north|south|east|west|central|northeast|southeast|northwest|southwest)-\d\b/g;
const MODEL = /\bmodel(?:_id|Id)?["']?\s*[:=]\s*["']([\w./:-]{3,60})["']/;

// The only words from an address that leave this process. Anything else, such as a table, bucket or customer name, becomes "…".
const COMMON = new Set('api rest graphql auth oauth oauth2 token authorize access_token sign login signin signup logout verify verifications otp session sessions user users me account accounts org organizations team teams workspace workspaces chat completions messages message conversations responses embeddings models generate images image audio video videos speech transcriptions translations speak listen agent agents converse voice voices tts stt text-to-speech speech-to-text stream realtime ws calls call rooms room meetings meeting recordings webinars participants payments payment payment_intents payment_links paymentintents charges customers invoices subscriptions refunds orders order checkout prices products balance payouts emails email send templates domains contacts lists events event webhooks webhook search index indexes query collections documents files file upload uploads storage object objects buckets bucket databases database postgres mysql redis recovery backup backups restore services deploys deployments projects sites functions jobs queues queue topics produce consume issue issues project repos repositories git pulls commits actions pages page blocks tickets ticket conversations channels channel boards items tasks deals companies issues maps geocode directions places'.split(' '));
const common = (x) => /^v?\d[\d.-]{0,11}(beta\d?)?$/.test(x) || COMMON.has(x.replace(/\.(json|xml)$/i, '').toLowerCase());
// Keeps only the address everyone shares, so a private workspace name like acme.atlassian.net never becomes a fact.
function shared(found, hosts, bare) {
  const low = found.toLowerCase(), h = hosts.find((x) => low.includes(x.toLowerCase())) ?? '';
  if (bare) return h;
  const path = found.slice(low.indexOf(h.toLowerCase()) + h.length).replace(/[./]+$/, '').split('/').slice(0, 5)
    .map((x, i) => (!i || common(x) ? x : '…')).join('/').replace(/(\/…)+/g, '/…');
  return h + path;
}

/** Returns the services found, strongest proof first. Facts are short names only: addresses, class names, model names. */
export function findServices(files) {
  const out = new Map(), places = new Set();
  const add = (s, kind, file, line, what, fact) => {
    const e = out.get(s.id) ?? { id: s.id, name: s.name, status: s.status, json: s.json, brief: s.brief, feed: s.feed, regions: new Set(), groups: s.groups, kinds: new Set(), proof: [], facts: new Set() };
    e.kinds.add(kind); if (fact) e.facts.add(fact);
    if (e.proof.length < 40) e.proof.push({ kind, file, line, what });
    out.set(s.id, e);
  };
  for (const { path, text } of files) {
    if (TEST.test(path)) continue;
    const manifest = MANIFEST.test(path), envFile = ENV_FILE.test(path), code = !manifest && !envFile && !CONFIG.test(path);
    const hits = RULES.filter(({ s }) => text.toLowerCase().includes(s.id) || s.host.some((h) => text.includes(h)) || s.pkg.some((p) => text.includes(p)) || s.env.some((p) => text.includes(p)));
    if (!hits.length) continue;
    const lines = text.split(/\r?\n/), before = hits.some(({ s }) => s.id === 'aws') ? text.match(REGION) ?? [] : [];
    for (const r of before) places.add(r);
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]; if (l.length > 600 || /^\s*(#|\/\/|\*|<!--)/.test(l)) continue;
      for (const r of hits) {
        const { s } = r;
        if (manifest) { const m = r.dep?.exec(l); if (m) add(s, 'installed', path, i + 1, `installs ${m[2]}`); continue; }
        if (envFile) { const m = r.env.exec(l); if (m) add(s, 'setting', path, i + 1, `setting ${m[0]}`); continue; }
        const h = r.host?.exec(l); if (h) { const a = shared(h[1], s.host, s.bare); if (!/^(your|example|my)[\w-]*\./i.test(h[1])) add(s, code ? 'code' : 'setting', path, i + 1, `calls ${a}`, `calls ${a}`); }
        if (!code) continue;
        const m = r.imp?.exec(l) || r.plug.exec(l); if (m) add(s, 'code', path, i + 1, 'loads its library');
        const c = r.member.exec(l);
        if (c) { const model = MODEL.exec(l)?.[1]; const f = `uses ${s.id}.${c[1]}${model ? ` with model ${model}` : ''}`; add(s, 'code', path, i + 1, f, f); }
        const d = DOES[s.id]?.find(([re]) => re.test(l)); if (d) add(s, 'code', path, i + 1, d[1], d[1]);
        const v = !h && !d && !m && !c && r.env.exec(l); if (v && /env|config|settings|getenv/i.test(l)) add(s, 'setting', path, i + 1, `reads ${v[0]}`);
      }
    }
  }
  for (const r of places) out.get('aws')?.regions.add(r);
  const rank = { code: 0, installed: 1, setting: 2 };
  return [...out.values()].map((e) => {
    const used = e.kinds.has('code') ? 'code' : e.kinds.has('installed') ? 'installed' : 'setting';
    const proof = e.proof.sort((a, b) => rank[a.kind] - rank[b.kind] || (b.what.length - a.what.length)).slice(0, 6);
    return { id: e.id, name: e.name, status: e.status, json: e.json, brief: e.brief, feed: e.feed, regions: [...e.regions], groups: e.groups, used, proof, facts: [...e.facts].map(plain).slice(0, 12) };
  }).sort((a, b) => rank[a.used] - rank[b.used] || b.facts.length - a.facts.length || a.name.localeCompare(b.name));
}

/** Names of services we recognise but cannot check, so the answer can say so. */
export const seenOnly = (files) => { const own = files.filter((f) => !TEST.test(f.path) && !/\.(md|mdx|lock)$|lock\.(json|yaml)$/i.test(f.path)); return SEEN.filter(([, re]) => own.some((f) => re.test(f.text))).map(([name]) => name); };
