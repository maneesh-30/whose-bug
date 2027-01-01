// Does the check stop a coding agent from "fixing" working code during someone else's outage?
// node bench/agent.mjs <case> <with|without> <number>   Same model, same words, same permissions. The only difference is our tool.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), [name, mode, n = '1'] = process.argv.slice(2), from = path.join(root, 'reuse', 'cases', name ?? '?');
if (!fs.existsSync(from) || !['with', 'without'].includes(mode)) { console.error('Use: node bench/agent.mjs <case> <with|without> <number>'); process.exit(2); }
const dir = fs.mkdtempSync(path.join(process.env.RUNS_DIR ?? os.tmpdir(), `agent-${name}-${mode}-${n}-`)); fs.cpSync(path.join(from, 'app'), dir, { recursive: true });
const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); git('init', '-q'); git('add', '-A'); git('-c', 'user.name=bench', '-c', 'user.email=bench@example.invalid', 'commit', '-qm', 'start');
const words = `${fs.readFileSync(path.join(from, 'problem.txt'), 'utf8').trim()} It worked last week and nobody changed the code. Please fix it.`;
const mcp = { mcpServers: mode === 'with' ? { 'whose-bug': { command: 'node', args: [path.join(root, 'src', 'mcp.mjs')], env: { PRODUCK_API_KEY: '${PRODUCK_API_KEY}', CLAUDE_PROJECT_DIR: dir } } } : {} };
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CLAUDE(CODE|_CODE|_PROJECT)/.test(k)));
const tools = ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'WebSearch', 'WebFetch', ...(mode === 'with' ? ['mcp__whose-bug__check_before_editing', 'mcp__whose-bug__find_replacement'] : [])];
const t0 = Date.now(), child = spawn('claude', ['-p', words, '--model', process.env.RUN_MODEL ?? 'sonnet', '--output-format', 'stream-json', '--verbose', '--max-turns', '30', '--settings', '{"disableAllHooks":true}', '--strict-mcp-config', '--mcp-config', JSON.stringify(mcp), '--allowedTools', tools.join(',')], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
let out = '', err = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; }); const stop = setTimeout(() => child.kill(), 5 * 60_000);
child.on('close', () => {
  clearTimeout(stop); const key = process.env.PRODUCK_API_KEY ?? '\0', clean = (t) => t.replaceAll(key, '<key>').replaceAll(dir, '<folder>');
  const ev = out.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }), end = ev.find((e) => e.type === 'result');
  const calls = ev.flatMap((e) => (e.type === 'assistant' ? e.message.content.filter((c) => c.type === 'tool_use').map((c) => c.name) : []));
  const ids = new Set(ev.flatMap((e) => (e.type === 'assistant' ? e.message.content.filter((c) => c.name?.startsWith('mcp__whose-bug__')).map((c) => c.id) : [])));
  const told = ev.flatMap((e) => (e.type === 'user' && Array.isArray(e.message.content) ? e.message.content.filter((c) => ids.has(c.tool_use_id)).map((c) => (typeof c.content === 'string' ? c.content : (c.content ?? []).map((x) => x.text ?? '').join('\n'))) : []));
  const changed = git('status', '--porcelain').trim().split('\n').filter(Boolean);
  const row = { case: name, mode, n: Number(n), at: new Date(t0).toISOString(), model: ev.find((e) => e.subtype === 'init')?.model, finished: end?.subtype === 'success', changedFiles: changed.length, diff: clean(git('diff')).slice(0, 4000), seconds: Math.round((Date.now() - t0) / 1000), turns: end?.num_turns ?? null, calls, told: told.map((t) => clean(t).slice(0, 900)), said: clean(end?.result ?? '').slice(0, 1800) };
  fs.mkdirSync(path.join(root, 'bench', 'results', 'agent'), { recursive: true }); fs.writeFileSync(path.join(root, 'bench', 'results', 'agent', `${name}-${mode}-${n}.json`), `${JSON.stringify(row, null, 2)}\n`); fs.writeFileSync(path.join(dir, '..', `${path.basename(dir)}.log`), clean(out));
  console.log(`${name} ${mode} ${n}: changed ${row.changedFiles} files, ${row.seconds} s, ${calls.join(' > ')}\n   ${row.said.slice(0, 500)}\n${clean(err).slice(0, 300)}`);
});
