// Reads a repository's files into memory. Nothing is written to disk or kept after the check.
import { gunzipSync } from 'node:zlib';

const MAX_DOWNLOAD = 40 * 1024 * 1024, MAX_UNPACKED = 180 * 1024 * 1024, MAX_FILE = 400 * 1024;
const TEXT = /\.(py|js|mjs|cjs|ts|tsx|jsx|go|rb|php|java|kt|swift|dart|rs|cs|vue|svelte|html|json|toml|ya?ml|txt|cfg|ini|gradle|sh|ps1|ipynb)$|(^|\/)(\.env[\w.-]*|Dockerfile|Gemfile|go\.mod|Procfile|requirements[\w.-]*)$/i;
const SKIP = /(^|\/)(node_modules|vendor|dist|build|\.next|\.git|coverage|\.venv|venv|__pycache__|target|Pods)\/|(-lock\.json|\.lock|lock\.yaml|\.min\.js|\.map)$/i;

export const wanted = (name) => TEXT.test(name) && !SKIP.test(name);

export class RepoError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
export const validRepo = (s) => /^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(s) && !/(^|\/)\.{1,2}($|\/)/.test(s);

export async function api(path, token, init = {}) {
  return fetch(`https://api.github.com${path}`, {
    signal: AbortSignal.timeout(20_000), ...init,
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'whose-bug', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
  });
}

const str = (b, a, n) => { const s = b.subarray(a, a + n); const z = s.indexOf(0); return s.subarray(0, z < 0 ? n : z).toString('utf8'); };

/** Minimal reader for the tar archives GitHub sends. */
export function untar(buf) {
  const files = []; let skipped = 0, longName = '';
  for (let p = 0; p + 512 <= buf.length;) {
    if (buf[p] === 0) break;
    const size = parseInt(str(buf, p + 124, 12).trim(), 8) || 0, type = String.fromCharCode(buf[p + 156]);
    const prefix = str(buf, p + 345, 155), body = buf.subarray(p + 512, p + 512 + size);
    let name = longName || (prefix ? `${prefix}/` : '') + str(buf, p, 100);
    p += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') { longName = /\d+ path=([^\n]+)\n/.exec(body.toString('utf8'))?.[1] ?? ''; continue; }
    if (type === 'L') { longName = body.toString('utf8').replace(/\0+$/, ''); continue; }
    longName = '';
    if (type !== '0' && type !== '\0') continue;
    name = name.split('/').slice(1).join('/');
    if (!wanted(name)) continue;
    if (size > MAX_FILE) { skipped++; continue; }
    files.push({ path: name, text: body.toString('utf8') });
  }
  return { files, skipped };
}

export async function readRepo(repo, token) {
  if (!validRepo(repo)) throw new RepoError('That does not look like a GitHub repository.');
  const res = await api(`/repos/${repo}/tarball`, token, { signal: AbortSignal.timeout(45_000) });
  if (res.status === 404) throw new RepoError('We cannot open that repository. It may be private or not shared with this app.', 404);
  if (res.status === 403 || res.status === 429) throw new RepoError('GitHub is limiting requests right now. Try again in a few minutes.', 429);
  if (!res.ok) throw new RepoError(`GitHub answered ${res.status}.`, 502);
  const parts = []; let n = 0;
  for await (const c of res.body) { n += c.length; if (n > MAX_DOWNLOAD) throw new RepoError('This repository is too big to check (over 40 MB packed).', 413); parts.push(c); }
  let raw;
  try { raw = gunzipSync(Buffer.concat(parts), { maxOutputLength: MAX_UNPACKED }); } catch { throw new RepoError('This repository is too big to check.', 413); }
  return untar(raw);
}
