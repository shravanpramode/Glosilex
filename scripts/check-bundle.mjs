// Looks through every file visitors download for secret keys and for direct AI
// calls. Usage: node scripts/check-bundle.mjs [folder]   (default: dist)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const folder = process.argv[2] ?? 'dist';
const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => join(f.parentPath, f.name));
const looksFor = {
  'a Google key': /AIza[\w-]{30,}/,
  'a Claude key': /sk-ant-[\w-]{10,}/,
  'a database secret key': /sb_secret_[\w-]{10,}/,
  'the test key': /test-gemini-key-not-real/,
  'the name of an AI key setting': /(GEMINI|ANTHROPIC)_API_KEY/,
  'a direct call to Google AI': /generativelanguage\.googleapis\.com/,
  'a direct call to Claude': /api\.anthropic\.com/,
  'the private instructions to the AI': /You are Silex, an AI-powered/,
};
let found = 0;
for (const file of files) {
  const text = readFileSync(file, 'latin1');
  for (const [what, pattern] of Object.entries(looksFor)) if (pattern.test(text)) { found++; console.log(`FOUND ${what} in ${file}`); }
}
if (!files.length) { console.log(`No files in ${folder}. Build first.`); process.exit(1); }
console.log(found ? `${found} problem(s) in ${files.length} files.` : `Clean: ${files.length} files, none of ${Object.keys(looksFor).length} patterns found.`);
process.exit(found ? 1 : 0);
