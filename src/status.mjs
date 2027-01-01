import { Produck } from './produck.mjs';

// Reads a service's own status page, live, through whichever page reader Produck offers.
// A page reader once gave us a copy over three hours old, even with maxAge 0. A new ending each time makes it read the real page.
const fresh = (url) => `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`;
// Best first. Only the ones Produck offers right now are used. Tavily drops links out of data feeds, so it only reads ordinary pages.
const READERS = [
  { match: /^firecrawl:post:.*\/scrape$/, feeds: true, body: (url, raw) => ({ url: fresh(url), formats: [raw ? 'rawHtml' : 'markdown'], maxAge: 0, storeInCache: false }), pick: 'r.body?.data?.rawHtml ?? r.body?.data?.markdown' },
  { match: /^exa:post:.*\/contents$/, feeds: true, body: (url) => ({ urls: [fresh(url)], text: true, livecrawl: 'always' }), pick: 'r.body?.results?.[0]?.text' },
  { match: /^tavily:post:.*\/extract$/, feeds: false, body: (url) => ({ urls: [url], format: 'text' }), pick: 'r.body?.results?.[0]?.raw_content' },
];
export const usable = (routes, feed) => READERS.map((r) => ({ r, id: routes.find((x) => r.match.test(x)) })).filter((x) => x.id && (x.r.feeds || !feed));
const cache = new Map(), FRESH = 4 * 60_000;
const clean = (t) => t.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

/**
 * Some companies publish their open problems in their own format. This turns each one into the common form.
 * It also runs inside Produck, next to the page reader, so a long feed is never cut short on the way. That is why it uses nothing from outside itself.
 */
export function shrink(text, kind) {
  const unreadable = () => new Error('the page was not readable');
  text = text.replace(/\u0000/g, '').replace(/[\u0001-\u001f]/g, ' ');
  const plain = (t) => String(t ?? '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, ' ').replace(/[*#]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 900);
  const data = (a, z) => { const from = text.indexOf(a), part = text.slice(from, text.lastIndexOf(z) + 1); if (from < 0) throw unreadable(); try { return JSON.parse(part); } catch { return JSON.parse(part.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')); } };
  const one = (name, body, more = {}) => ({ name: plain(name).slice(0, 220), status: 'open', incident_updates: [{ body: plain(body) }], ...more });
  let incidents;
  try {
    if (kind === 'google') incidents = data('[', ']').filter((i) => !i.end).map((i) => one(i.external_desc, i.most_recent_update?.text, { started_at: i.begin, components: (i.affected_products ?? []).map((p) => ({ name: p.title })) }));
    else if (kind === 'aws') incidents = data('[', ']').filter((i) => String(i.status) !== '0').map((i) => one(`${i.service_name}: ${i.summary} (${i.region_name})`, i.event_log?.at(-1)?.message, { started_at: new Date(Number(i.date) * 1000).toISOString(), region: i.arn?.split(':')[3], place: i.region_name }));
    else if (kind === 'slack') incidents = data('{', '}').active_incidents.map((i) => one(i.title, i.notes?.[0]?.body, { started_at: i.date_created, shortlink: i.url, components: (i.services ?? []).map((name) => ({ name })) }));
    else if (kind === 'azure') { if (!/<channel[\s>]/.test(text)) throw unreadable(); incidents = (text.match(/<item>[\s\S]*?<\/item>/g) ?? []).map((i) => one(/<title>([\s\S]*?)<\/title>/.exec(i)?.[1], /<description>([\s\S]*?)<\/description>/.exec(i)?.[1])); }
    else if (kind === 'auth0') {
      const all = JSON.parse(/__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(text)[1]).props.pageProps.activeIncidents; if (!all?.length) throw unreadable();
      incidents = all.filter((r) => r.environment === 'Production').flatMap((r) => r.response.incidents.filter((i) => !['operational', 'resolved'].includes(i.status)).map((i) => one(`${i.name} (${r.region})`, i.incident_updates?.[0]?.body, { started_at: i.created_at, shortlink: i.shortlink })));
    }
  } catch { throw unreadable(); }
  if (!Array.isArray(incidents)) throw unreadable();
  return JSON.stringify({ incidents });
}

const CLOSED = ['resolved', 'postmortem', 'completed'];
const tidy = (i) => ({ title: i.name, state: i.status, since: i.started_at ?? i.created_at, link: i.shortlink, impact: i.impact, region: i.region, place: i.place,
  parts: [...new Set((i.components ?? []).map((c) => c.name))].slice(0, 8), text: clean(i.incident_updates?.[0]?.body ?? '').slice(0, 700) });

export function parseIncidents(text) {
  const from = text.indexOf('{'), to = text.lastIndexOf('}');
  for (const t of [text.slice(from, to + 1), text.slice(from, to + 1).replace(/&quot;/g, '"').replace(/&amp;/g, '&')]) {
    try { const j = JSON.parse(t); return Array.isArray(j.incidents) ? j.incidents.filter((i) => !CLOSED.includes(i.status)).map(tidy) : null; } catch { /* try the next form */ }
  }
  return null;
}

/** Long lists arrive cut short. Newest incidents come first, so this reads every complete one before the cut. */
export function parseCut(text) {
  const t = text.replace(/&quot;/g, '"').replace(/&amp;/g, '&'), start = t.indexOf('"incidents":['); if (start < 0) return null;
  const out = []; let depth = 0, from = 0, quoted = false;
  for (let i = start + 13; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; continue; }
    if (c === '"') quoted = true; else if (c === '{') { if (!depth++) from = i; } else if (c === '}') { if (!--depth) { try { out.push(JSON.parse(t.slice(from, i + 1))); } catch { return null; } } } else if (c === ']' && !depth) break;
  }
  return out.filter((i) => !CLOSED.includes(i.status)).map(tidy);
}

/** A page with no data feed: only a clear "all is well" with no sign of trouble counts. "No incidents reported" does not, because history lists say it for every quiet day. */
export function parsePage(text) {
  const t = clean(text.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')).slice(0, 6000);
  const trouble = /\b(degraded|partial(ly)? (outage|degraded)|major outage|service disruption|experiencing (issues|problems|an?)|(investigating|identified|monitoring)\b[^.]{0,40}\b(we|issue|since|ago|fix))/i;
  if (/all systems (are )?(operational|normal|go)|all services are online|(we.re|is|are) (fully operational|up and running)/i.test(t) && !trouble.test(t)) return { ok: true, text: t };
  return { ok: null, text: t };
}

function judge(svc, text, route) {
  const stamp = { url: svc.status, route, at: new Date().toISOString() };
  if (svc.brief && !svc.long) {
    const mood = /"indicator"\s*:\s*"(\w+)"/.exec(text.replace(/&quot;/g, '"'))?.[1]; if (!mood) throw new Error('the page was not readable');
    return { state: mood === 'none' ? 'ok' : 'more', incidents: [], ...stamp };
  }
  if (svc.json) {
    const incidents = svc.long ? parseCut(text) : parseIncidents(text); if (!incidents) throw new Error('the page was not readable');
    return { state: incidents.length ? 'incident' : 'ok', incidents, ...stamp };
  }
  const page = parsePage(text);
  return { state: page.ok ? 'ok' : 'unread', incidents: [], ...(page.ok ? {} : { text: page.text }), ...stamp };
}

export async function readStatus(produck, svc, routes, opts) {
  const first = await readOnce(produck, svc, routes, opts);
  if (first.state !== 'more') return first;
  // The one-line status says something is wrong, so now read what it is.
  const more = await readOnce(produck, { ...svc, id: `${svc.id}:list`, long: true }, routes, opts);
  return more.incidents.length ? more : { ...first, state: 'unread' };
}

async function readOnce(produck, svc, routes, { block, say }) {
  const saved = cache.get(svc.id);
  if (saved && !block && Date.now() - saved.at < FRESH) { say({ kind: 'saved', text: `${svc.name}: status read ${Math.round((Date.now() - saved.at) / 1000)} s ago`, service: svc.id }); return saved.value; }
  const url = svc.feed ? svc.feed.url : svc.json ? `${svc.status}/api/v2/${svc.long ? 'incidents' : svc.brief ? 'status' : 'incidents/unresolved'}.json` : svc.status;
  const readers = usable(routes, svc.json);
  for (const [n, { id, r }] of readers.entries()) {
    const t0 = Date.now();
    if (block && n === 0) { say({ kind: 'fail', text: `${svc.name}: ${id} was switched off for this test`, route: id, service: svc.id }); continue; }
    try {
      const spec = { route_id: id, body: r.body(url, svc.json) };
      const out = await produck.run('execute', Produck.pick(spec, svc.feed ? `(() => { const t = ${r.pick}; return typeof t === 'string' ? (${shrink})(t, ${JSON.stringify(svc.feed.kind)}) : null; })()` : r.pick), { tries: 2, onRetry: (_, m) => say({ kind: 'retry', text: `${svc.name}: trying again (${m})`, route: id, service: svc.id }) });
      if (out?.s >= 400 || !out?.v) throw new Error(`no page (${out?.s ?? 'empty'})`);
      const value = judge(svc, out.v, id);
      say({ kind: value.state === 'incident' ? 'found' : value.state === 'ok' ? 'ok' : 'warn', text: `${svc.name}: ${value.state === 'ok' ? 'no open incidents' : value.state === 'incident' ? `${value.incidents.length} open incident${value.incidents.length > 1 ? 's' : ''}` : value.state === 'more' ? 'something is wrong, reading the details' : 'page has no clear answer'}`, route: id, ms: Date.now() - t0, service: svc.id });
      if (!block) cache.set(svc.id, { at: Date.now(), value });
      return value;
    } catch (e) {
      say({ kind: 'fail', text: `${svc.name}: ${e.message}`, route: id, ms: Date.now() - t0, service: svc.id });
      if (e.status === 402) break; // every paid route would fail the same way
    }
  }
  // Last resort: ask the status page ourselves. This is not Produck's work, and the trace says so.
  const t0 = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': 'whose-bug' } });
    if (!res.ok) throw new Error(`it answered ${res.status}`);
    const raw = Buffer.from(await res.arrayBuffer()), wide = raw[0] === 0xfe && raw[1] === 0xff ? 'utf-16be' : raw[0] === 0xff && raw[1] === 0xfe ? 'utf-16le' : 'utf-8', page = new TextDecoder(wide).decode(raw);
    const value = judge(svc, svc.feed ? shrink(page, svc.feed.kind) : page.slice(0, 400_000), 'direct');
    say({ kind: value.state === 'incident' ? 'found' : value.state === 'ok' ? 'ok' : 'warn', text: `${svc.name}: read straight from its status page, without Produck`, route: 'direct', ms: Date.now() - t0, service: svc.id });
    return value;
  } catch (e) { say({ kind: 'fail', text: `${svc.name}: could not reach its status page (${e.message})`, route: 'direct', service: svc.id }); }
  return { state: 'unknown', incidents: [], url: svc.status };
}
