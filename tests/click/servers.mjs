// Starts every lane at once: a stand-in and the built site for each. Answers on
// port 4399 when all are ready. Usage: node tests/click/servers.mjs <lanes> <site folder>
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';

const lanes = Number(process.argv[2] ?? 3);
const folder = process.argv[3] ?? '.test-site';
const urls = [];
const children = [];
const start = (args, env = {}) => {
  const child = spawn(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, ...env } });
  child.on('exit', code => { console.error(`A test server stopped (${code}): ${args.join(' ')}`); process.exit(1); });
  children.push(child);
};
process.on('exit', () => children.forEach(c => c.kill()));

for (let lane = 0; lane < lanes; lane++) {
  const fake = `http://127.0.0.1:${4310 + lane}`;
  start(['tests/fake/upstream.mjs', String(4310 + lane)]);
  start(['node_modules/vite/bin/vite.js', 'preview', '--outDir', folder, '--port', String(4300 + lane), '--strictPort', '--host', 'localhost'], {
    GOOGLE_GEMINI_BASE_URL: fake, VITE_SUPABASE_URL: fake, VITE_SUPABASE_ANON_KEY: 'test-public-key',
    GEMINI_API_KEY: 'test-gemini-key-not-real-0001', ANSWER_MODEL: 'gemini-3.5-flash-lite',
  });
  urls.push(`${fake}/__calls`, `http://localhost:${4300 + lane}`);
}
for (const url of urls) {
  while (!(await fetch(url).then(r => r.ok, () => false))) await new Promise(r => setTimeout(r, 200));
}
createServer((_, res) => res.end('ready')).listen(4399, '127.0.0.1');
