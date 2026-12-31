// Asks one real question through a running copy of the site and checks that the
// answer cites rules the search really returned. Uses a little AI credit.
// Usage: npm run dev   (in one window), then   npm run check:live
const site = process.argv[2] ?? 'http://localhost:3000';
const question = 'What ECCN applies to a radiation-hardened FPGA designed for military use?';

const started = Date.now();
const response = await fetch(`${site}/api/ask`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: site },
  body: JSON.stringify({ question, jurisdictions: ['SCOMET_INDIA', 'EAR_US'] }),
}).catch(() => { console.log(`Nothing answered at ${site}. Is the site running?`); process.exit(1); });
const last = JSON.parse((await response.text()).trim().split('\n').at(-1));
if (last.type !== 'result') { console.log(`FAILED (${last.code}): ${last.message}`); process.exit(1); }

const { answer, chunks, model } = last.data;
const found = new Set(chunks.map(c => c.document_name));
const cited = [...new Set([...answer.matchAll(/\[Source:\s*([^|,\]]+)/g)].map(m => m[1].trim()))];
const invented = cited.filter(c => !found.has(c));
console.log(`Question:  ${question}\nModel:     ${model}\nTime:      ${((Date.now() - started) / 1000).toFixed(1)} s (one run)\nRules:     ${chunks.length} pieces from ${[...found].join(', ')}\nCited:     ${cited.join(', ') || 'none'}\n\n${answer.slice(0, 700)}\n`);
console.log(!cited.length ? 'FAILED: the answer cites nothing.' : invented.length ? `FAILED: cited but not found by search: ${invented.join(', ')}` : 'PASSED: every cited document came from the rule search. This does not check that the answer is right.');
process.exit(!cited.length || invented.length ? 1 : 0);
