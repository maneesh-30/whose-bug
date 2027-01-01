// Check from a terminal: npm run check -- owner/repo "what broke" [--break]. A folder on this computer works too: npm run check -- . "what broke"
import fs from 'node:fs';
import { Produck } from './produck.mjs';
import { readRepo } from './github.mjs';
import { readFolder } from './folder.mjs';
import { check } from './engine.mjs';
const args = process.argv.slice(2), block = args.includes('--break'), [repo, question] = args.filter((a) => a !== '--break');
if (!repo || !question) { console.error('Use: npm run check -- owner/repo "what broke", or a folder in place of owner/repo'); process.exit(2); }
const files = fs.existsSync(repo) ? readFolder(repo) : (await readRepo(repo, process.env.GITHUB_TOKEN)).files;
const r = await check({ produck: new Produck(), repo, files, question, block, say: (e) => console.log(`  ${e.kind.padEnd(8)} ${e.text}${e.route ? `  [${e.route}]` : ''}${e.ms ? `  ${e.ms} ms` : ''}`) });
console.log(`\n${r.verdict.toUpperCase()}: ${r.title}\nSays: ${r.say}\nNext: ${r.next}`);
