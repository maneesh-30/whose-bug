#!/usr/bin/env node
// The safety check for coding agents: ask before changing code, so nobody "fixes" an app during someone else's outage.
import readline from 'node:readline';
import path from 'node:path';
import { Produck } from './produck.mjs';
import { check } from './engine.mjs';
import { readFolder } from './folder.mjs';

const DIR = process.env.CLAUDE_PROJECT_DIR || process.cwd(), produck = new Produck();
const text = (d, min, max) => ({ type: 'string', minLength: min, maxLength: max, description: d });
const TOOLS = [
  { name: 'check_before_editing', description: 'Call this BEFORE changing any code when something that used to work has stopped working (login, payments, voice, email, AI replies, data, deploys). It finds which outside services this project uses, checks them live, and says STOP (the cause is an outage, so leave the code alone), GO (look in the code, and where) or ASK (not enough proof).',
    inputSchema: { type: 'object', properties: { problem: text('What stopped working, in the words of the person who reported it', 3, 400) }, required: ['problem'] }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: 'find_replacement', description: 'Finds another service that can do the same job as one this project already uses, tries it live where possible, and lists the lines to change. It changes nothing.',
    inputSchema: { type: 'object', properties: { service: text('The service to replace, for example Deepgram', 2, 60) }, required: ['service'] }, annotations: { readOnlyHint: true, openWorldHint: true } },
];
const ORDER = { them: 'STOP. Do not change the code.', us: 'GO. The cause is probably in this project.', unsure: 'ASK. There is not enough proof. Tell the person what is unclear before changing code.', info: 'ASK. No outside service matched.', swap: 'FOUND. Show this to the person and let them decide. Do not switch services on your own.' };

export function report(r) {
  // No problem was named, so this is a look at every service. It can warn, but it can't clear the code.
  const general = (r.checked ?? []).some((s) => s.affects === 'yes') ? 'STOP. A service this project uses has a problem that affects it. Call again with the problem to see if that is the cause.' : 'ASK. Call again with "problem" set to what stopped working. Until then this is only a general look.';
  const out = [r.verdict === 'health' ? general : ORDER[r.verdict] ?? '', r.title, r.say, `Next: ${r.next}`];
  for (const s of r.checked ?? []) out.push(`- ${s.name}: ${s.incident ? `open incident "${s.incident.title}" (affects this project: ${s.affects}) ${s.incident.link ?? s.url}` : s.state === 'ok' ? `no open problems ${s.url}` : `status unclear ${s.url}`}${s.proof?.[0] ? `; used at ${s.proof[0].file}:${s.proof[0].line}` : ''}`);
  const swap = r.swap; if (swap) { if (r.verdict !== 'swap') out.push(`Replacement: ${swap.say}`); for (const c of swap.change) out.push(`- would change ${c.file}:${c.line} (${c.what})`); }
  return out.filter(Boolean).join('\n');
}

async function call(name, args) {
  const question = name === 'find_replacement' ? `What can I use instead of ${String(args?.service ?? '').slice(0, 60)}?` : String(args?.problem ?? '').slice(0, 400);
  if (!TOOLS.some((t) => t.name === name)) throw new Error('Unknown tool');
  const auto = question.trim().length < 3; // agents often make an empty first call, so give them something useful
  return report(await check({ produck, repo: path.basename(DIR), files: readFolder(DIR), question: auto ? '' : question, auto }));
}

async function answer(m) {
  if (m.method === 'initialize') return { protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'whose-bug', version: '0.1.0' }, instructions: 'When someone says something in this project stopped working, call check_before_editing before you read for a fix or edit files. If it says STOP, leave the code alone and tell the person what is down.' };
  if (m.method === 'ping') return {};
  if (m.method === 'tools/list') return { tools: TOOLS };
  if (m.method === 'tools/call') {
    try { return { content: [{ type: 'text', text: await call(m.params?.name, m.params?.arguments) }] }; }
    catch (e) { return { isError: true, content: [{ type: 'text', text: `ASK. The check could not finish: ${e.message} This proves nothing about the outside services.` }] }; }
  }
  throw Object.assign(new Error('Method not found'), { code: -32601 });
}
if (process.argv[1]?.endsWith('mcp.mjs')) readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return;
  const send = (o) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: m.id, ...o })}\n`);
  try { send({ result: await answer(m) }); } catch (e) { send({ error: { code: e.code ?? -32603, message: e.message } }); }
});
