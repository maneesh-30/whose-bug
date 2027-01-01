const $ = (id) => document.getElementById(id), el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const link = (text, href) => { const a = el('a', text); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; };
let repos = [], repo = null, answerId = null, audio = null, byVoice = false, running = false, parts = 1, turn = 0, glance = 0, voice = null;
const show = (id) => { for (const v of ['welcome', 'pick', 'ask']) $(v).hidden = v !== id; window.scrollTo(0, 0); };
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

// A copy of this page without a server (npm run site) plays the recorded examples, and shows what is open on seven status pages.
const ALONE = 'alone' in document.documentElement.dataset;
async function start() {
  if (ALONE) { liveNow(); if (new URLSearchParams(location.search).has('example')) return openExample(); return show('welcome'); }
  const me = await (await fetch('/api/me')).json();
  if (!me.user) {
    if (new URLSearchParams(location.search).has('example')) return openExample(); show('welcome');
    const why = { login: 'Sign in did not finish. Please try again.', cookie: 'Your browser did not keep the sign-in cookie. Press the button once more. If this comes back, allow cookies for this site or use a private window.', setup: 'GitHub sign in is not set up on this site yet.' }[new URLSearchParams(location.search).get('problem')];
    if (why) { $('problem').textContent = why; $('problem').hidden = false; history.replaceState(null, '', '/'); } return;
  }
  $('me').hidden = false; $('login').textContent = me.user.login; $('avatar').src = me.user.avatar; show('pick');
  const r = await fetch('/api/repos'), data = await r.json();
  if (r.status === 401) return location.reload();
  if (!r.ok) { $('repo-status').textContent = `${data.error} Reload the page to try again.`; return; }
  repos = data.repos; $('private-note').hidden = data.connected; draw();
}
/** Read straight from each company's own status page by the visitor's browser. It lists open incidents and gives no verdict. */
const FEEDS = { Render: 'status.render.com', Deepgram: 'status.deepgram.com', Twilio: 'status.twilio.com', Cloudflare: 'www.cloudflarestatus.com', GitHub: 'www.githubstatus.com', Vercel: 'www.vercel-status.com', Claude: 'status.claude.com' };
async function liveNow() {
  $('live').hidden = false; $('live-when').textContent = 'Reading seven status pages…';
  const rows = await Promise.all(Object.entries(FEEDS).map(async ([name, host]) => {
    try { const r = await fetch(`https://${host}/api/v2/incidents/unresolved.json`, { signal: AbortSignal.timeout(9000) }); if (!r.ok) throw new Error('no reply'); return { name, host, open: (await r.json()).incidents.map((i) => String(i.name)) }; }
    catch { return { name, host, open: null }; }
  }));
  rows.sort((a, b) => (b.open?.length ?? -1) - (a.open?.length ?? -1));
  $('live-list').replaceChildren(...rows.map(({ name, host, open }) => { const li = el('li', null, open?.length ? 'open' : ''); li.append(link(name, `https://${host}`), el('span', !open ? 'Could not be read' : !open.length ? 'No open incidents' : open.length > 1 ? `${open[0]} (and ${open.length - 1} more)` : open[0])); return li; }));
  $('live-when').textContent = `Read at ${new Date().toLocaleTimeString([], { timeStyle: 'short' })} from the companies' own status pages. An open incident doesn't mean your app is hit. Whose Bug? reads your code to work that out.`;
}
function ago(when) {
  const days = Math.floor((Date.now() - new Date(when)) / 86_400_000); if (!Number.isFinite(days)) return '';
  const [n, unit] = days < 1 ? [0, 'day'] : days < 30 ? [days, 'day'] : days < 365 ? [Math.floor(days / 30), 'month'] : [Math.floor(days / 365), 'year'];
  return `updated ${new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-n, unit)}`;
}
function draw() {
  const f = $('filter').value.trim().toLowerCase(), found = repos.filter((r) => `${r.name} ${r.about}`.toLowerCase().includes(f));
  $('repo-status').textContent = !repos.length ? 'No repositories yet. Press "Choose what to share" to add some.' : found.length ? `${found.length} ${found.length === 1 ? 'repository' : 'repositories'}, ${found.filter((r) => r.private).length} private` : 'Nothing matches that name.';
  $('repos').replaceChildren(...found.slice(0, 200).map((r) => {
    const li = el('li'), b = el('button'); const head = el('span', null, 'head'); head.append(el('strong', r.name.split('/')[1]), el('span', r.private ? 'Private' : 'Public', r.private ? 'lock' : ''));
    b.append(head, el('span', r.about || 'No description', 'about'), el('span', [r.language, ago(r.pushed)].filter(Boolean).join(', '), 'meta')); b.onclick = () => choose(r.name); li.append(b); return li;
  }));
}
function choose(name) { repo = name; $('repo-name').textContent = name; $('answer').hidden = $('steps-box').hidden = true; $('question').value = ''; show('ask'); look(); }

const MARK = { ok: '✓', found: '!', fail: '×', retry: '↻', warn: '?', read: '✓', discover: '→', pick: '→', scan: '→', saved: '✓' };
function addStep(s) {
  const li = el('li', null, s.kind); li.append(el('b', MARK[s.kind] ?? '→'), el('span', s.text), el('time', s.ms ? `${(s.ms / 1000).toFixed(1)} s` : ''));
  const via = s.route ?? s.routes?.join(', '); if (via) li.append(el('code', via === 'direct' ? 'not through Produck' : `Produck: ${via}`)); $('steps').append(li);
}
/** Checks every service the app uses as soon as a repository is opened. A question from the person always comes first. */
async function look() {
  const mine = ++glance, here = repo; $('steps').replaceChildren(); $('steps-box').hidden = false; $('hint').textContent = 'Checking every outside service this app uses. You can ask a question at any time.';
  const current = () => mine === glance && here === repo;
  try {
    const r = await post('/api/ask', { repo: here, auto: true }); if (!r.ok) throw new Error((await r.json()).error);
    await lines(r, (m) => { if (!current()) return; if (m.step) addStep(m.step); if (m.error) throw new Error(m.error); if (m.result) { render(m.result, true); $('hint').textContent = 'Is something failing? Press the microphone and say what, or type it.'; } });
  } catch (e) { if (current()) $('hint').textContent = `The automatic check did not finish. ${e.message} You can still ask a question.`; }
}
async function lines(r, use) {
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader(); let rest = '';
  for (;;) { const { value, done } = await reader.read(); if (done) return; rest += value; const all = rest.split('\n'); rest = all.pop(); for (const l of all) use(JSON.parse(l)); }
}
async function ask(question) {
  question = question.trim(); if (running || question.length < 3) return;
  running = true; glance++; $('send').disabled = true; hush(); $('question').value = question; $('answer').hidden = true; $('steps').replaceChildren(); $('steps-box').hidden = false; $('hint').textContent = 'Checking now. This takes about 10 seconds.';
  try {
    const r = await post('/api/ask', { repo, question, block: $('block').checked });
    if (!r.ok) { const j = await r.json(); if (r.status === 401) location.reload(); throw new Error(j.error); }
    let done = false;
    await lines(r, (m) => { if (m.step) addStep(m.step); if (m.error) throw new Error(m.error); if (m.result) { done = true; render(m.result); } });
    if (!done) throw new Error('The connection closed before the answer arrived. Please ask again.');
    $('hint').textContent = 'Ask another question, by voice or by typing.';
  } catch (e) { $('hint').textContent = e.message; } finally { running = false; $('send').disabled = false; }
}
// The spoken answer starts with the title. On screen the title is already above it, so show only the rest.
const belowTitle = ({ title, say }) => (say.startsWith(`${title}. `) ? say.slice(title.length + 2) : say);
function render(r, auto = false) {
  answerId = r.id; parts = r.parts; voice = r.voice ?? null; $('scale').className = `scale ${r.verdict}`; $('title').textContent = r.title; $('said').textContent = belowTitle(r); $('next').textContent = r.next;
  $('when').textContent = `Checked at ${new Date(r.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Status pages can be slow to admit a problem.`;
  const items = r.verdict === 'info' ? r.services.map((s) => ({ ...s, state: 'listed' })) : r.checked;
  $('checked').replaceChildren(...items.map((s) => {
    const box = el('div', null, 'service'), head = el('header'), [text, cls] = s.affects === 'yes' ? ['Open problem that affects you', 'yes'] : s.affects === 'no' ? ["Open problem, but it doesn't match your app", 'ok'] : s.affects === 'unclear' ? ['Open problem that might affect you', 'yes'] : { ok: ['No open problems', 'ok'], unread: ['Status page has no clear answer', ''], unknown: ['Could not check', 'yes'], listed: ['Used by this app', ''] }[s.state] ?? ['', ''];
    head.append(el('span', s.name), el('span', text, `tag ${cls}`)); box.append(head);
    if (s.incident) { const p = el('p'); p.append(`${s.incident.title}. `, link('Read the incident', s.incident.link || s.url)); box.append(p); } else if (s.url) { const p = el('p'); p.append(link('Open the status page', s.url)); box.append(p); }
    if (s.canSwap && s.affects && !tape) { const b = el('button', `Find a replacement for ${s.name}`, 'small-button'); b.onclick = () => { byVoice = false; ask(`What can I use instead of ${s.name}?`); }; box.append(b); }
    if (auto && s.state === 'ok') return box;
    if (s.answers) box.append(el('p', s.answers.ok ? `Its API answered us in ${s.answers.ms < 950 ? `${s.answers.ms} ms` : `${(s.answers.ms / 1000).toFixed(1)} seconds`}.` : 'Its API did not answer us, twice.'));
    if (s.why) box.append(el('p', s.why));
    if (s.proof?.length) { const ul = el('ul'); for (const p of s.proof.slice(0, 3)) { const li = el('li'); li.append(`${p.what}: `, lineLink(r.repo, p)); ul.append(li); } box.append(ul); }
    return box;
  }));
  $('swap').replaceChildren(...(r.swap ? drawSwap(r.swap, r.repo) : [])); $('swap').hidden = !r.swap;
  $('answer').hidden = false; $('play').hidden = false; if (auto) return;
  $('answer').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  if (byVoice) play();
}
const lineLink = (repo, c) => c.code ? sample(c) : link(`${c.file}, line ${c.line}`, `https://github.com/${repo}/blob/HEAD/${c.file.split('/').map(encodeURIComponent).join('/')}#L${c.line}`);
function drawSwap(swap, repo) {
  const out = [el('h3', `Instead of ${swap.service}`)];
  for (const { job, options } of swap.jobs) {
    const box = el('div', null, 'service'); box.append(el('header', `For ${job}`)); const ul = el('ul');
    for (const o of options) {
      const li = el('li'), how = o.tried ? 'tried just now, it worked' : o.tried === false ? 'tried just now, it failed' : 'needs your own account to try', state = { ok: 'no open problems', incident: 'has its own open problem' }[o.state] ?? 'status not confirmed';
      li.append(el('strong', o.name), `: ${how}, `); if (o.url) li.append(link(state, o.url)); else li.append(state); ul.append(li);
    }
    box.append(options.length ? ul : el('p', 'Produck offers nothing else for this job.')); out.push(box);
  }
  if (swap.change.length) { const box = el('div', null, 'service'), ul = el('ul'); box.append(el('header', 'What you would change')); for (const c of swap.change) { const li = el('li'); li.append(`${c.what}: `, lineLink(repo, c)); ul.append(li); } box.append(ul); out.push(box); }
  return out;
}
/** In a recorded example the line of code itself is shown, because the sample apps are not on GitHub on their own. */
function sample(c) { const s = el('span', `${c.file}, line ${c.line}`); s.append(el('code', c.code)); return s; }
// The recorded examples: real checks saved earlier, so anyone can look without signing in. Nothing is checked while they play.
let tape = null, reel = 0;
async function openExample() {
  const r = await fetch('example.json'); if (!r.ok) throw new Error('no example'); tape = await r.json();
  $('examples').replaceChildren(...tape.items.map((x) => { const b = el('button', x.question); b.onclick = () => playTape(x, b); return b; }));
  $('form').hidden = $('ideas').hidden = $('switch').hidden = true; $('examples').hidden = $('recorded').hidden = false; show('ask'); await playTape(tape.items[0], $('examples').firstChild);
}
async function playTape(x, button) {
  hush(); const mine = ++reel; for (const b of $('examples').children) b.setAttribute('aria-pressed', String(b === button));
  $('repo-name').textContent = `${x.app} (sample app)`; $('recorded-when').textContent = `Made on ${new Date(x.result.at).toLocaleString([], { dateStyle: 'long', timeStyle: 'short' })}. It took ${Math.round(x.result.ms / 1000)} seconds, and waits are shortened here.`;
  $('answer').hidden = true; $('steps').replaceChildren(); $('steps-box').hidden = false; let last = 0;
  for (const s of x.steps) { await new Promise((done) => setTimeout(done, Math.min(650, s.at - last))); if (mine !== reel) return; last = s.at; addStep(s); }
  render({ ...x.result, parts: x.voice.length, voice: x.voice });
}
const fromTape = (b64) => new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'audio/ogg' });
function hush() { turn++; if (audio) { audio.pause(); audio = null; } }
// The answer comes in short parts. All are fetched at once and played in order, so the first words start early.
async function play() {
  hush(); const mine = turn; $('play').disabled = true; $('play').textContent = 'Getting the voice…';
  const ready = () => { $('play').disabled = false; $('play').textContent = 'Hear the answer'; };
  const clips = Array.from({ length: parts }, async (_, part) => { if (voice) return fromTape(voice[part]); const r = await post('/api/speak', { id: answerId, part }); if (!r.ok) throw new Error((await r.json()).error); return r.blob(); });
  for (const c of clips) c.catch(() => {});
  try {
    for (const c of clips) {
      const src = URL.createObjectURL(await c); if (mine !== turn) return URL.revokeObjectURL(src);
      audio = new Audio(src); await audio.play(); ready();
      await new Promise((done) => { audio.onended = audio.onpause = audio.onerror = done; }); URL.revokeObjectURL(src); if (mine !== turn) return;
    }
  } catch (e) { $('hint').textContent = e.name === 'NotAllowedError' ? 'Press "Hear the answer" to play it.' : `No sound this time. ${e.message}`; } finally { if (mine === turn) ready(); }
}
const Listen = window.SpeechRecognition ?? window.webkitSpeechRecognition; let ear = null;
$('mic').onclick = () => {
  if (ear) return ear.stop(); if (running) return; hush();
  if (!Listen) { $('hint').textContent = 'This browser cannot listen. Use Chrome or Edge, or type your question.'; return; }
  ear = new Listen(); ear.lang = 'en-IN'; ear.interimResults = true; let heard = '', failed = false;
  ear.onstart = () => { $('mic').setAttribute('aria-pressed', 'true'); $('hint').textContent = 'Listening. Say what broke.'; };
  ear.onresult = (e) => { heard = [...e.results].map((r) => r[0].transcript).join(' '); $('question').value = heard; };
  ear.onerror = (e) => { failed = true; $('hint').textContent = { 'not-allowed': 'Allow the microphone in your browser, then press it again.', 'no-speech': 'I heard nothing. Press the microphone and try again.', network: 'Your browser could not reach its speech service. Type your question instead.' }[e.error] ?? 'Listening stopped. Please try again.'; };
  ear.onend = () => { ear = null; $('mic').setAttribute('aria-pressed', 'false'); if (heard.trim()) { byVoice = true; ask(heard); } else if (!failed) $('hint').textContent = 'I heard nothing. Press the microphone and try again.'; };
  ear.start();
};
$('form').onsubmit = (e) => { e.preventDefault(); byVoice = false; ask($('question').value); };
$('ideas').onclick = (e) => { if (e.target.tagName === 'BUTTON') { byVoice = false; ask(e.target.textContent); } };
$('play').onclick = play; $('filter').oninput = draw; $('back').onclick = () => { hush(); glance++; reel++; if (tape) { tape = null; $('form').hidden = $('ideas').hidden = $('switch').hidden = false; $('examples').hidden = $('recorded').hidden = true; show('welcome'); } else show('pick'); };
$('see-example').onclick = () => openExample().catch(() => { $('problem').textContent = 'The example did not load. Please reload the page.'; $('problem').hidden = false; });
$('logout').onclick = async () => { await post('/auth/logout', {}); location.href = '/'; };
start().catch(() => { show('welcome'); $('problem').textContent = 'We could not load the page. Please reload it.'; $('problem').hidden = false; });
