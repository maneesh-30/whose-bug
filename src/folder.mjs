// Reads the project on this computer. Only files git knows about, and never a real .env file.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { wanted } from './github.mjs';

export const allowed = (f) => wanted(f) && (!/(^|\/)\.env[\w.-]*$/i.test(f) || /\.(example|sample|template)$/i.test(f));
export function readFolder(dir) {
  let names;
  try { names = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: dir, maxBuffer: 50 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8').split('\0').filter(Boolean); }
  catch { throw new Error('This folder is not a git project, so it was not read.'); }
  const files = [];
  for (const f of names.filter(allowed).slice(0, 6000)) {
    try { const full = path.join(dir, f), st = fs.lstatSync(full); if (st.isFile() && st.size <= 400 * 1024) files.push({ path: f, text: fs.readFileSync(full, 'utf8') }); } catch { /* deleted or unreadable */ }
  }
  return files;
}
