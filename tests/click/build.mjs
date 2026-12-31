// Builds the site for the click tests. The page gets the stand-in's address, never
// the real database in .env: on 2026-12-31 a run without this saved test results
// in the live database. Usage: node tests/click/build.mjs [folder]
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const folder = process.argv[2] ?? '.test-site';
const run = (...args) => {
  const { status } = spawnSync(process.execPath, args, { stdio: 'inherit', env: { ...process.env, VITE_SUPABASE_URL: 'http://127.0.0.1:4310', VITE_SUPABASE_ANON_KEY: 'test-public-key' } });
  if (status) process.exit(status);
};
run('node_modules/vite/bin/vite.js', 'build', '--outDir', folder);
run('scripts/check-bundle.mjs', folder);

// Pictures stored there are fine; a bare address is the database.
const files = readdirSync(folder, { recursive: true }).filter(f => /\.(js|html)$/.test(f)).map(f => readFileSync(join(folder, f), 'utf8'));
if (files.some(text => /https:\/\/[a-z0-9]{15,}\.supabase\.co(?!\/storage\/)/.test(text)) || !files.some(text => text.includes('http://127.0.0.1:4310'))) {
  console.error('Stopped: the test build does not point only at the stand-in database.');
  process.exit(1);
}
