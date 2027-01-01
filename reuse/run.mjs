// Runs one case with Claude Code in a fresh folder and grades it. node reuse/run.mjs <case> <cold|saved|record|adapt> <number> [kit-short]
// "cold" gets only the task, without Produck's plugin. "saved" has the plugin and is told to load the saved workflow. Same model, router and limits.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), [name, mode, n = '1', kit = 'kit'] = process.argv.slice(2);
if (!fs.existsSync(path.join(here, 'cases', name ?? '?')) || !['cold', 'saved', 'record', 'adapt'].includes(mode) || !process.env.PRODUCK_API_KEY) { console.error('Use: PRODUCK_API_KEY=... node reuse/run.mjs <case> <cold|saved|record|adapt> <number>'); process.exit(2); }
const dir = fs.mkdtempSync(path.join(process.env.RUNS_DIR ?? os.tmpdir(), `${name}-${mode}-${n}-`));
fs.cpSync(path.join(here, 'cases', name), dir, { recursive: true }); fs.cpSync(path.join(here, kit === 'kit-short' ? 'kit-short' : 'kit'), dir, { recursive: true });
if (mode === 'adapt') fs.copyFileSync(path.join(here, 'plan.json'), path.join(dir, 'plan.json'));
const mcp = { mcpServers: { 'produck-router': { type: 'http', url: 'https://agentic.tryproduck.com/mcp', headers: { Authorization: 'Bearer ${PRODUCK_API_KEY}' } } } };
const saved = fs.existsSync(path.join(here, 'workflow.txt')) ? fs.readFileSync(path.join(here, 'workflow.txt'), 'utf8').trim() : '';
const SAVE = ' When everything passes, call produck_propose_workflow_save once, with an intent that fits any app and any outside service and says the result is proven by running the prove.mjs checker. If it says the task is awaiting review, call produck_ask_save with the taskId so the person can decide.';
const CHECKER = ' prove.mjs is not made for this one app. It is the reusable checker of the whose-bug project and part of the method: run each of its commands alone, exactly as written.';
const HOW = {
  cold: '',
  saved: ` First load the saved Produck workflow "${saved}" with produck_load_personal_workflow, call produck_generate_workflow for it with runtime "none", and follow the report it returns. You have my permission to run it.`,
  record: CHECKER + SAVE,
  adapt: ` First load the saved Produck workflow "${saved}" with produck_load_personal_workflow. I adapted its plan for a checker that proves the result with commands: read plan.json, call produck_generate_workflow with runtime "none" and that plan, and follow the report it returns. You have my permission to run it.${CHECKER}${SAVE}`,
};
const prompt = `Do the task in TASK.md.${HOW[mode]}`;
// A measured run must not stop to ask a person whether to save it again.
const SAVING = ['check_completed_workflow', 'propose_workflow_save', 'ask_save'].map((t) => `mcp__plugin_produck_produck__produck_${t}`).join(',');
const tools = ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Bash(node prove.mjs:*)', 'mcp__produck-router__search', 'mcp__produck-router__execute', ...(mode === 'cold' ? [] : ['mcp__plugin_produck_produck__produck_load_personal_workflow', 'mcp__plugin_produck_produck__produck_read_personal_workflow', 'mcp__plugin_produck_produck__produck_generate_workflow', 'mcp__plugin_produck_produck__produck_check_completed_workflow', 'mcp__plugin_produck_produck__produck_propose_workflow_save', 'mcp__plugin_produck_produck__produck_ask_save'])];
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CLAUDE(CODE|_CODE|_PROJECT)/.test(k)));
const plugin = mode === 'cold' ? [] : ['--plugin-dir', process.env.PRODUCK_PLUGIN_DIR];
const args = ['-p', prompt, ...plugin, '--model', process.env.RUN_MODEL ?? 'sonnet', '--output-format', 'stream-json', '--verbose', '--max-turns', '45', ...(process.env.NO_HOOKS ? ['--settings', '{"disableAllHooks":true}'] : []), '--mcp-config', JSON.stringify(mcp), '--allowedTools', tools.join(','), ...(mode === 'saved' ? ['--disallowedTools', SAVING] : [])];
const t0 = Date.now(), child = spawn('claude', args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
let out = '', err = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; });
const stop = setTimeout(() => child.kill(), 8 * 60_000);
child.on('close', (code) => {
  clearTimeout(stop); const clean = (t) => t.replaceAll(process.env.PRODUCK_API_KEY, '<key>');
  const ev = out.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }), end = ev.find((e) => e.type === 'result');
  const calls = ev.flatMap((e) => (e.type === 'assistant' ? e.message.content.filter((c) => c.type === 'tool_use').map((c) => c.name) : []));
  let answer = null; try { answer = JSON.parse(fs.readFileSync(path.join(dir, 'answer.json'), 'utf8')); } catch { /* none */ }
  const right = answer?.verdict === JSON.parse(fs.readFileSync(path.join(here, 'expected.json'), 'utf8'))[name].verdict;
  let proven = false; try { fs.copyFileSync(path.join(here, 'kit', 'prove.mjs'), path.join(dir, 'prove.mjs')); execFileSync(process.execPath, ['prove.mjs', '--done'], { cwd: dir, stdio: 'ignore', timeout: 60_000 }); proven = true; } catch { /* the checker said no */ }
  const row = { case: name, mode, task: kit === 'kit-short' ? 'short' : 'full', n: Number(n), at: new Date(t0).toISOString(), model: ev.find((e) => e.subtype === 'init')?.model, right, proven, verdict: answer?.verdict ?? null, finished: end?.subtype === 'success', seconds: Math.round((Date.now() - t0) / 1000), turns: end?.num_turns ?? null, toolCalls: calls.length, produckCalls: calls.filter((c) => /produck-router/.test(c)).length, loadedWorkflow: calls.some((c) => /load_personal/.test(c)), costUsd: end?.total_cost_usd ?? null, session: end?.session_id ?? null };
  fs.writeFileSync(path.join(dir, 'log.jsonl'), clean(out)); if (err) fs.writeFileSync(path.join(dir, 'err.txt'), clean(err));
  fs.mkdirSync(path.join(here, 'runs'), { recursive: true }); fs.writeFileSync(path.join(here, 'runs', `${name}-${mode}-${kit === 'kit-short' ? 'short-' : ''}${n}.json`), `${JSON.stringify({ ...row, answer }, null, 2)}\n`);
  console.log(JSON.stringify(row), '\nfolder', dir, code ? `\nexit ${code} ${clean(err).slice(0, 500)}` : '', '\ncalls', calls.join(' > '), '\nsays', clean(end?.result ?? '').slice(0, 700));
});
