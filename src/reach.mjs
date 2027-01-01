// A second opinion that does not depend on any status page: does the service answer us at all, right now?
import { SERVICES } from './services.mjs';

const FIXED = ['openrouter.ai', 'slack.com', 'discord.com', 'production.plaid.com'];
/** Only our own fixed list of public addresses is ever contacted, never an address found in someone's code. */
export const addressOf = (id) => SERVICES.find((s) => s.id === id)?.host.map((h) => h.split('/')[0]).find((h) => h.startsWith('api.') || FIXED.includes(h)) ?? null;

/** Any normal reply, even "not allowed", means it is up. Only silence or a server error, twice, counts as trouble. */
export async function reach(id, fetcher = fetch) {
  const host = addressOf(id); if (!host) return null;
  let code = null; const t0 = Date.now();
  for (let n = 0; n < 2; n++) {
    try { const r = await fetcher(`https://${host}/`, { redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'whose-bug' } }); code = r.status; await r.body?.cancel(); if (code < 500) return { ok: true, host, code, ms: Date.now() - t0 }; } catch { code = null; }
  }
  return { ok: false, host, code };
}
