// Works out which services an app uses, and how, with plain rules. No AI, and no code leaves this process.
import { SERVICES, SEEN, DATABASES } from './services.mjs';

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
  [/chat\/completions|\/v1\/messages$/i, 'chat replies'], [/embeddings?\b/i, 'embeddings'], [/oauth|authorize|access_token/i, 'sign-in'], [/\b(recovery|restores?|backups?)\b/i, 'restores a database from a backup'], [/\/Messages\b/i, 'text messages'], [/\/Calls\b/i, 'phone calls']];
const plain = (f) => { const n = PLAIN.find(([re]) => re.test(f))?.[1]; return n && !f.includes(n) ? `${f} (${n})` : f; };
// Library calls that show which product is used, when no web address is written in the code.
const CHAT = [/\bchat\.completions\.(create|parse|stream)\b/, 'gets chat replies (Chat Completions API)'];
// Packages of languages whose names look different, and files that show where an app is hosted.
const OTHER = { stripe: /stripe\/stripe-(go|php)\b/, twilio: /twilio\/(twilio-go|sdk)\b/, aws: /aws\/aws-sdk-(go|php)\b/, openai: /openai\/openai-go\b|sashabaranov\/go-openai\b|openai-php\/client\b/, anthropic: /anthropics?\/(anthropic-)?sdk-(go|php)\b/, resend: /resend\/resend-(go|php)\b/, sendgrid: /sendgrid\/sendgrid(-go)?\b/, razorpay: /razorpay\/razorpay(-go)?\b/, sentry: /getsentry\/sentry-go\b|sentry\/sentry\b/, confluent: /confluentinc\/confluent-kafka-go\b/, slack: /slack-go\/slack\b/, github: /google\/go-github\b/, mongodb: /(?!)/ };
const HOSTED = { vercel: [/(^|\/)vercel\.json$/, 'hosts its website and functions on Vercel'], netlify: [/(^|\/)netlify\.toml$/, 'hosts its website on Netlify'], render: [/(^|\/)render\.ya?ml$/, 'hosts its web service on Render'], cloudflare: [/(^|\/)wrangler\.(toml|jsonc?)$/, 'runs Cloudflare Workers'] };
// Services where an incident often hits one model only, so the model matters.
const HAS_MODELS = new Set(['openai', 'anthropic', 'groq', 'mistral', 'together', 'openrouter', 'azure-openai', 'deepgram', 'elevenlabs', 'assemblyai']);
const DOES = {
  openai: [CHAT, [/\bresponses\.(create|parse|stream)\b/, 'gets AI replies (Responses API)'], [/\bopenai\(\s*["']/, 'gets chat replies'], [/\bembeddings\.create\b/, 'makes embeddings'], [/\baudio\.speech\b/, 'reads text aloud (text-to-speech)'], [/\baudio\.transcriptions\b/, 'turns speech into text (speech-to-text)'], [/\bimages\.(generate|edit)\b/, 'makes images'], [/\brealtime\b/i, 'uses the Realtime voice API']],
  groq: [CHAT, [/\bgroq\(\s*["']/, 'gets chat replies'], [/\baudio\.transcriptions\b/, 'turns speech into text (speech-to-text)']],
  together: [CHAT], openrouter: [CHAT], 'azure-openai': [CHAT],
  anthropic: [[/\bmessages\.(create|stream|parse)\b/, 'gets chat replies from Claude (Messages API)'], [/\banthropic\(\s*["']/, 'gets chat replies from Claude']],
  mistral: [[/\bchat\.(complete|stream)\b/, 'gets chat replies'], [/\bmistral\(\s*["']/, 'gets chat replies']],
  deepgram: [[/\b(transcribe_?(file|url)\w*|listen\.\w+)/i, 'turns speech into text (speech-to-text)'], [/\bspeak\.\w+/, 'reads text aloud (text-to-speech)'], [/\bthink\b.*\b(google|gemini)\b/i, 'its voice agent thinks with a Google model'], [/\bthink\b.*\b(open_?ai|gpt)\b/i, 'its voice agent thinks with an OpenAI model'], [/\bthink\b.*\b(anthropic|claude)\b/i, 'its voice agent thinks with a Claude model'], [/\bagent\.(v1|websocket|live)\b|\.agent\(/, 'runs a voice agent (Voice Agent API)']],
  elevenlabs: [[/\btext_?to_?speech\b|\bgenerate\(/i, 'reads text aloud (text-to-speech)'], [/\bspeech_?to_?text\b/i, 'turns speech into text (speech-to-text)'], [/\bconversational_?ai\b/i, 'runs a voice agent']],
  assemblyai: [[/\btranscri\w+/i, 'turns speech into text (speech-to-text)']],
  clerk: [[/\b(clerkMiddleware|useSignIn|useSignUp|SignIn(Button)?|UserButton|currentUser|useUser|useAuth|auth(?=\(\))|authMiddleware|requireAuth|clerkClient)\b/, 'signs people in with Clerk']],
  supabase: [[/\.storage\b/, 'stores files in Supabase Storage'], [/\.auth\.\w+/, 'signs people in with Supabase Auth'], [/\.functions\.invoke\b/, 'runs Supabase Edge Functions'], [/\.channel\(/, 'gets live updates from Supabase Realtime'], [/(?<!\b(?:Buffer|Array|Uint8Array))\.(from|rpc|table)\(\s*["']\w+["']/, 'reads and saves data in its Supabase database']],
  sendgrid: [[/\bsgMail\.send\b|\bSendGridAPIClient\(|\bsg\.send\b/, 'sends emails']], postmark: [[/\bsendEmail\w*\b/, 'sends emails']], mailgun: [[/\bmessages\.create\b/, 'sends emails']],
  pinecone: [[/\bupsert\b/, 'saves vectors in an index'], [/\.query\(/, 'searches vectors in an index']], cloudinary: [[/\buploader\.upload\w*/, 'uploads images and files']], algolia: [[/\.search\w*\(/, 'searches an index']],
  slack: [[/\bchat[._]?post_?Message\b/i, 'posts messages to Slack channels']], confluent: [[/\b(producer|consumer)\b/i, 'sends or reads events on its Kafka cluster']],
  upstash: [[/@upstash\/redis|\bRedis\(|Redis\.fromEnv/, 'uses Upstash Redis'], [/@upstash\/qstash|\bqstash\b/i, 'uses Upstash QStash queues']], notion: [[/\bpages\.(create|update|retrieve)\b/, 'reads or writes Notion pages'], [/\bdatabases\.query\b/, 'reads Notion databases']],
  twilio: [[/\bmedia_?url\b/i, 'sends picture messages (MMS)'], [/\bmessages\.create\b/, 'sends text messages (SMS)'], [/\bcalls\.create\b/, 'makes phone calls'], [/\bverif(y|ications)\b.*\.create\b/, 'sends login codes with Twilio Verify']],
  resend: [[/\bemails\.send\b/i, 'sends emails']], stripe: [[/\bcheckout\.sessions?\.create\b/i, 'opens Stripe Checkout'], [/\bpayment_?intents?\.create\b/i, 'takes payments with Payment Intents'], [/\bsubscriptions?\.create\b/i, 'starts subscriptions'], [/\brefunds?\.create\b/i, 'gives refunds']], razorpay: [[/\borders\.create\b/, 'creates payment orders']],
  aws: [[/S3Client|client-s3|client\(['"]s3['"]|AWS\.S3\b/, 'stores files in Amazon S3'], [/DynamoDB|client-dynamodb|['"]dynamodb['"]/, 'uses the Amazon DynamoDB database'], [/client-ses\b|['"]ses(v2)?['"]/, 'sends emails with Amazon SES'], [/client-sqs|['"]sqs['"]/, 'uses Amazon SQS queues'], [/client-lambda|['"]lambda['"]/, 'runs AWS Lambda functions'], [/bedrock-runtime/, 'gets AI replies from Amazon Bedrock']],
  firebase: [[/firebase\/auth|getAuth\(|\bauth\(\)/, 'signs people in with Firebase Authentication'], [/firebase\/firestore|getFirestore\(|\bfirestore\(\)/, 'stores data in Cloud Firestore'], [/firebase\/database|getDatabase\(/, 'stores data in Firebase Realtime Database'], [/firebase\/storage|getStorage\(/, 'stores files in Firebase Storage'], [/firebase\/messaging|getMessaging\(|\bmessaging\(\)/, 'sends push messages with Firebase Cloud Messaging']],
  auth0: [[/auth0/i, 'signs people in with Auth0']] };
// Several libraries share the same call names. When a file loads two of them, a shared call counts only if the line names the service.
const SHARED = [[/\bchat\.completions\b|\baudio\.transcriptions\b/, ['openai', 'groq', 'together', 'openrouter', 'azure-openai']], [/\bmessages\.(create|stream|parse)\b/, ['twilio', 'anthropic', 'mailgun']]];
const mixedUp = (id, line, here) => SHARED.some(([re, ids]) => ids.includes(id) && re.test(line) && here.filter((x) => ids.includes(x)).length > 1 && !line.toLowerCase().includes(id));
// A model name can hold a company's own words, as in a fine-tuned model. Only public names leave.
const MODEL_WORD = /^(gpt|chatgpt|o\d|meta|openai|scout|maverick|kimi|moonshotai|\d+[a-z]{0,2}|v\d+|claude|opus|sonnet|haiku|fable|gemini|pro|flash|lite|ultra|nova|aura|thalia|asteria|medical|general|phonecall|meeting|llama|instruct|versatile|instant|mixtral|mistral|ministral|codestral|large|medium|small|mini|nano|turbo|preview|latest|whisper|tts|transcribe|realtime|audio|text|embedding|sonic|eleven|multilingual|monolingual|flux|scribe|command|embed|rerank|deepseek|qwen|gemma|oss|en|us|in|hi|r|plus|best|universal|english|hd)$/i;
const publicModel = (m) => (m.split(/[-:./_]/).every((w) => /^(gpt)?\d*[a-z]?$/.test(w) || MODEL_WORD.test(w)) ? `model ${m}` : 'its own custom model');
/** Blanks out comments and docstrings, and keeps the line numbers. A service named only in a note is not in use. */
export function withoutNotes(path, text) {
  const py = /\.pyi?$/i.test(path), hash = py || /\.(rb|sh|bash)$/i.test(path); let block = null, inText = null;
  return text.split(/\r?\n/).map((l) => {
    if (block) { const end = l.indexOf(block); if (end < 0) return ''; l = l.slice(end + block.length); block = null; if (!l.trim()) return ''; }
    if (!py) { const m = /^\s*(\/\*|<!--)/.exec(l); if (m) { const close = m[1] === '/*' ? '*/' : '-->', end = l.indexOf(close); if (end < 0) { block = close; return ''; } l = l.slice(end + close.length); } }
    else {
      const open = !inText && /^\s*("""|''')/.exec(l);
      if (open) { const end = l.indexOf(open[1], open[0].length); if (end < 0) block = open[1]; return ''; }
      for (const q of ['"""', "'''"]) { const n = l.split(q).length - 1; if (n % 2 && (!inText || inText === q)) inText = inText ? null : q; }
    }
    return l.replace(hash ? /(^|\s)#\s.*$/ : /(^|[\s;,{(])\/\/\s.*$/, '$1');
  });
}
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
    for (const r of RULES) { const h = HOSTED[r.s.id]; if (h?.[0].test(path)) add(r.s, 'setting', path, 1, h[1], h[1]); }
    const hits = RULES.filter(({ s }) => text.toLowerCase().includes(s.id) || s.host.some((h) => text.includes(h)) || s.pkg.some((p) => text.includes(p)) || s.env.some((p) => text.includes(p)));
    if (!hits.length) continue;
    const lines = code ? withoutNotes(path, text) : text.split(/\r?\n/), here = hits.map(({ s }) => s.id), before = hits.some(({ s }) => s.id === 'aws') ? text.match(REGION) ?? [] : [];
    for (const r of before) places.add(r);
    for (let i = 0; i < lines.length; i++) {
      // An id inside an address, like /postgres/${id}/recovery, must not hide the part after it.
      const l = lines[i].replace(/\$\{[^}]*\}|(?<=\/)\{[\w.]*\}/g, '_id_'); if (l.length > 600 || /^\s*(#|\/\/|\*|<!--)/.test(l)) continue;
      for (const r of hits) {
        const { s } = r;
        const o = OTHER[s.id]?.exec(l); if (o && (manifest || /\.go$/.test(path))) { add(s, manifest ? 'installed' : 'code', path, i + 1, `${manifest ? 'installs' : 'loads'} ${o[0]}`); continue; }
        if (manifest) { const m = r.dep?.exec(l); if (m) add(s, 'installed', path, i + 1, `installs ${m[2]}`); continue; }
        if (envFile) { const m = r.env.exec(l); if (m) add(s, 'setting', path, i + 1, `setting ${m[0]}`); continue; }
        const h = r.host?.exec(l); if (h) { const a = shared(h[1], s.host, s.bare); if (!/^(your|example|my)[\w-]*\./i.test(h[1])) add(s, code ? 'code' : 'setting', path, i + 1, `calls ${a}`, `calls ${a}`); }
        if (!code) continue;
        const m = r.imp?.exec(l) || r.plug.exec(l); if (m) add(s, 'code', path, i + 1, 'loads its library');
        const c = r.member.exec(l);
        if (c) { const model = MODEL.exec(l)?.[1]; const f = `uses ${s.id}.${c[1]}${model ? ` with ${publicModel(model)}` : ''}`; add(s, 'code', path, i + 1, f, f); }
        const d = !mixedUp(s.id, l, here) && DOES[s.id]?.find(([re]) => re.test(l)); if (d) {
          const model = HAS_MODELS.has(s.id) && MODEL.exec(lines.slice(i, i + 6).join('\n'))?.[1], f = model ? `${d[1]} with ${publicModel(model)}` : d[1]; add(s, 'code', path, i + 1, d[1], f);
        }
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

/** Names of services we recognise but cannot check, so the answer can say so. A database with an unknown home counts too, unless a known database service explains it. */
export const seenOnly = (files, found = []) => {
  const own = files.filter((f) => !TEST.test(f.path) && !/\.(md|mdx|lock)$|lock\.(json|yaml)$/i.test(f.path)), has = ([, re]) => own.some((f) => re.test(f.text));
  const homes = found.filter((s) => ['supabase', 'neon', 'render', 'mongodb', 'upstash'].includes(s.id)).length;
  return [...SEEN.filter(has), ...(homes ? [] : DATABASES.filter(has))].map(([name]) => name);
};
