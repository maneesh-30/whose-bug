// A small client for Produck's hosted MCP router. Everything about outside services goes through here.
const URL_ = process.env.PRODUCK_MCP_URL || 'https://agentic.tryproduck.com/mcp';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ProduckError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

export class Produck {
  #key; #sid; #id = 0; #ready; #routes = new Map(); #asking = new Map();
  constructor(key = process.env.PRODUCK_API_KEY) { this.#key = key; }
  get configured() { return Boolean(this.#key); }

  async #rpc(method, params, notify = false) {
    const headers = {
      Authorization: `Bearer ${this.#key}`, 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18',
    };
    if (this.#sid) headers['Mcp-Session-Id'] = this.#sid;
    const res = await fetch(URL_, {
      method: 'POST', headers, signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ jsonrpc: '2.0', ...(notify ? {} : { id: ++this.#id }), method, params }),
    });
    this.#sid = res.headers.get('mcp-session-id') || this.#sid;
    const text = await res.text();
    if (!res.ok) throw new ProduckError(`Produck answered ${res.status}`, res.status);
    if (notify) return null;
    const data = text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).pop() || text;
    let msg;
    try { msg = JSON.parse(data); } catch { throw new ProduckError('Produck sent a reply we could not read', 502); }
    if (msg.error) throw new ProduckError(msg.error.message || 'Produck refused the request', 400);
    return msg.result;
  }

  #start() {
    this.#ready ??= (async () => {
      await this.#rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'whose-bug', version: '0.1.0' } });
      await this.#rpc('notifications/initialized', {}, true);
    })().catch((e) => { this.#ready = undefined; throw e; });
    return this.#ready;
  }

  /** Run code in Produck's `search` or `execute` tool. Retries outages and timeouts, never refusals. */
  async run(tool, code, { tries = 3, onRetry } = {}) {
    if (!this.#key) throw new ProduckError('PRODUCK_API_KEY is not set', 401);
    for (let n = 1; ; n++) {
      try {
        await this.#start();
        const out = await this.#rpc('tools/call', { name: tool, arguments: { code } });
        const text = (out?.content ?? []).map((c) => c.text ?? '').join('\n');
        let body;
        try { body = JSON.parse(text); } catch { throw new ProduckError(text.slice(0, 200) || 'Empty reply', 502); }
        if (body.error) throw new ProduckError(String(body.error.message ?? body.error).slice(0, 200), body.error.status ?? 400);
        const r = body.result;
        if (r?.error === 'out_of_credits') throw new ProduckError('out of Produck credits', 402);
        return r;
      } catch (e) {
        const passing = e.name === 'TimeoutError' || e.name === 'TypeError' || e.status === 429 || e.status >= 500 || e.status === 404;
        if (e.status === 404) { this.#sid = undefined; this.#ready = undefined; }
        if (!passing || n >= tries) throw e;
        onRetry?.(n, e.message);
        await sleep(400 * 2 ** n + Math.random() * 300);
      }
    }
  }

  /** Ask Produck which services can do a job: every route it offers, and whether it needs the person's own account. */
  options(job, words) {
    const saved = this.#routes.get(job);
    if (saved && Date.now() - saved.at < 10 * 60_000) return Promise.resolve(saved.all);
    // Two people asking at the same moment share one search.
    if (!this.#asking.has(job)) this.#asking.set(job, this.#search(job, words).finally(() => this.#asking.delete(job)));
    return this.#asking.get(job);
  }

  async #search(job, words) {
    const q = JSON.stringify(words);
    const all = await this.run('search', `async () => {
      // The search sometimes drops a reply, so each question gets a second try.
      const ask = (o) => produck.search(${q}, o).catch(() => produck.search(${q}, o));
      const found = (await ask({ limit: 5 })).providers ?? [];
      const all = await Promise.all(found.map(async (p) => {
        const r = await ask({ provider: p.id, limit: 4 }).catch(() => ({}));
        return (r.candidates ?? []).map((c) => ({ provider: p.id, route: c.routeId, access: c.auth_status }));
      }));
      return all.flat();
    }`);
    if (all?.length) this.#routes.set(job, { at: Date.now(), all });
    return all ?? [];
  }

  /** Forget what was offered for a job, so the next question is a new search. */
  forget(job) { this.#routes.delete(job); }

  /** The routes this key can use right now, without connecting anything. Best first. */
  async discover(job, words) {
    const saved = Date.now() - (this.#routes.get(job)?.at ?? 0) < 10 * 60_000, all = await this.options(job, words);
    return { routes: [...new Set(all.filter((o) => o.access !== 'connect_required').map((o) => o.route))], saved };
  }

  /** Code for `execute` that makes one call and keeps one part of the reply. Running out of credits is passed up as it is. */
  static pick(spec, expr) {
    return `async () => { const r = await produck.call(${JSON.stringify(spec)}); if (r?.error === 'out_of_credits') return r; const v = ${expr}; return { s: r.status, v: typeof v === 'string' ? v.slice(0, 30000) : v ?? null }; }`;
  }

  call(spec, opts) { return this.run('execute', `async () => produck.call(${JSON.stringify(spec)})`, opts); }
}
