// A stand-in for Google Gemini, Claude and the Supabase database, for tests only.
// The product code runs unchanged and talks to this over HTTP, so no key, no
// credit and no live data are needed. Every "rule" below is invented test text.
import http from 'node:http';

export const RULES = [
  { id: 'rule-ear-1', document_name: 'TEST_EAR_Part774', jurisdiction: 'EAR_US', section: 'ECCN 3A001', clause_id: 'a.7', content: 'Invented test text: programmable logic devices are listed here.', similarity: 0.9 },
  { id: 'rule-sco-1', document_name: 'TEST_SCOMET_List', jurisdiction: 'SCOMET_INDIA', section: '8A301', clause_id: 'a', content: 'Invented test text: integrated circuits are listed here.', similarity: 0.9 },
];

const ANSWER = `1. DIRECT ANSWER: Test answer: the part is listed.
2. DETAILED ANALYSIS: It matches the listed entry [Source: TEST_EAR_Part774, Section: ECCN 3A001, Clause: a.7].
3. JURISDICTION BREAKDOWN:
   - SCOMET: listed under 8A301.
   - EAR: listed under 3A001.
4. ACTION REQUIRED: Check the license rules.
5. RISK RATING & CONFIDENCE: 🔴 HIGH RISK | Confidence: 85% — HIGH
   - Risk Rationale: test rationale.
6. CITATIONS: [1] [Source: TEST_EAR_Part774, Section: ECCN 3A001, Clause: a.7]`;

const SCOPES = ['Export Control Compliance', 'End-Use / End-User Statements', 'Re-Export Restrictions', 'Licensing Delay / Force Majeure', 'Audit / Compliance Cooperation Rights', 'Regulatory Change / Update Mechanism'];
const PARTS = ['Management Commitment & Policy Statement', 'Export Control Officer Appointment', 'Product Classification Procedures', 'Customer & End-User Screening', 'Transaction Screening & Red Flag Review', 'License Determination Procedures', 'License Application & Tracking', 'Recordkeeping Policy (minimum 5 years)', 'Employee Training Programme', 'Auditing & Monitoring Procedures', 'Violation Reporting & Escalation', 'Third-Party / Intermediary Controls', 'Technology Transfer & Deemed Export Controls', 'Sanctions & Entity List Screening'];
const CITE = '[Source: TEST_EAR_Part774, Section: ECCN 3A001]';
const clauses = SCOPES.map((category, i) => ({ category, status: i ? 'ADEQUATE' : 'MISSING', extractedText: i ? 'Test clause.' : null, riskLevel: i ? 'LOW' : 'HIGH', riskReason: 'Test reason.', jurisdiction: 'Both', citation: CITE }));
const gaps = PARTS.map((component, i) => ({ component, status: i % 2 ? 'Present' : 'Missing', jurisdiction: 'Both', priority: 'P1', gapDescription: 'Test gap.', citation: CITE, sopText: 'Test procedure text.' }));

function reply(system, user) {
  if (system.includes('regulatory document assistant')) return 'Invented rule excerpt for search.';
  if (/^Classify against|^Perform cross/.test(user)) return `## Finding\nTest finding ${CITE}`;
  if (user.startsWith('Generate final determination')) return JSON.stringify({ summary: 'Test determination summary.', dualJurisdiction: true, scomet: { controlled: true, category: 'Category 8A', clause: '8A301.a', confidence: 'HIGH', citation: CITE }, ear: { controlled: true, eccn: '3A001.a.7', controls: 'NS', licenseException: 'None', confidence: 'HIGH', citation: CITE }, actionPlan: [{ priority: 'P1', action: 'Test action.', jurisdiction: 'Both', timeline: 'Now' }] });
  if (user.startsWith('Retrieve required')) return JSON.stringify({ requirements: SCOPES });
  if (user.startsWith('Assess adequacy')) return JSON.stringify({ confidenceScore: 81, confidenceNote: 'Test note.', clauses });
  if (user.startsWith('List WEAK')) return JSON.stringify(clauses.slice(0, 1));
  if (user.startsWith('Generate clause')) return JSON.stringify({ summary: 'Test contract summary.', clauses: [{ ...clauses[0], generatedClauseText: 'Test replacement clause.' }] });
  if (user.startsWith('Map against')) return JSON.stringify({ components: gaps });
  if (/^Evaluate ALL|^Add sopText/.test(user)) return JSON.stringify(gaps);
  if (user.startsWith('Build the recommended')) return JSON.stringify([{ stepNumber: 1, label: 'Test policy', type: 'Policy', jurisdictionTags: ['Both'] }]);
  if (user.startsWith('Synthesize')) return 'Test executive summary.';
  if (system.includes('6 numbered sections')) return ANSWER;
  return JSON.stringify({ productName: 'Test chip', keySpecifications: 'FPGA', endUse: 'Test', componentOrigin: 'US', clauses: [{ category: SCOPES[1], text: 'Test clause.' }], productSummary: { sellerName: 'Test Seller', products: [{ description: 'Test chip' }] } });
}

const CREDIT = 'Your prepayment credits are depleted. Please go to AI Studio to manage your billing.';
const googleError = (code, status, message) => [code, { error: { code, status, message } }];

export function startFake(port = 0) {
  let mode = {}; let calls = [];
  const server = http.createServer((req, res) => {
    const body = [];
    req.on('data', d => body.push(d)).on('end', () => {
      const url = new URL(req.url, 'http://fake');
      const json = (() => { try { return JSON.parse(Buffer.concat(body).toString()); } catch { return null; } })();
      const send = (status, data) => {
        res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' });
        res.end(JSON.stringify(data));
      };
      if (req.method === 'OPTIONS') return send(200, {});
      if (url.pathname === '/__mode') { mode = json ?? {}; calls = []; return send(200, {}); }
      if (url.pathname === '/__calls') return send(200, calls);

      if (url.pathname.startsWith('/v1beta/models/')) {
        const embed = /embed/i.test(url.pathname);
        const system = json?.systemInstruction?.parts?.map(p => p.text).join('') ?? '';
        const user = json?.contents?.[0]?.parts?.[0]?.text ?? '';
        calls.push({ to: 'gemini', embed, path: url.pathname, system, user, config: json?.generationConfig, size: json?.requests?.[0]?.outputDimensionality });
        const nth = calls.filter(c => c.to === 'gemini').length;
        if (mode.gemini === 'no_credit_402' || nth > mode.creditFor) return send(...googleError(402, 'FAILED_PRECONDITION', CREDIT));
        if (mode.gemini === 'no_credit_429') return send(...googleError(429, 'RESOURCE_EXHAUSTED', CREDIT));
        if (mode.gemini === 'bad_key') return send(...googleError(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.'));
        if (mode.gemini === 'busy' || (mode.gemini === 'busy_once' && nth === 1)) return send(...googleError(503, 'UNAVAILABLE', 'The model is overloaded.'));
        if (embed) return send(200, { embeddings: [{ values: Array(768).fill(0.01) }], embedding: { values: Array(768).fill(0.01) } });
        const text = mode.gemini === 'broken_json' && json?.generationConfig?.responseMimeType ? '{"clauses": ['
          : mode.gemini === 'no_clauses' && user.startsWith('Assess adequacy') ? '{"clauses": []}' : mode.gemini === 'raw_math' ? reply(system, user).replace('It matches', () => String.raw`The limit is $\ge 5 \times 10^5\text{ rads}$. It matches`)
          : mode.gemini === 'unseen_source' && user.startsWith('Assess adequacy') ? JSON.stringify({ clauses: clauses.map((c, i) => (i === 2 ? { ...c, citation: '[Source: TEST_NEVER_FOUND, Section: 1]' } : c)) })
          : mode.gemini === 'unseen_source' ? reply(system, user).replace('6. CITATIONS:', '6. CITATIONS: [Source: TEST_NEVER_FOUND, Section: 1]') : reply(system, user);
        const answer = () => send(200, { candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: mode.gemini === 'cut_off' ? 'MAX_TOKENS' : 'STOP' }] });
        return mode.slowMs ? setTimeout(answer, mode.slowMs) : answer();
      }

      if (url.pathname === '/v1/messages') {
        const system = typeof json.system === 'string' ? json.system : json.system.map(s => s.text).join('');
        const user = json.messages[0].content;
        calls.push({ to: 'claude', body: json, system, user });
        if (mode.claude === 'no_credit') return send(402, { type: 'error', error: { type: 'billing_error', message: 'Your credit balance is too low to access the API.' } });
        const refused = mode.claude === 'refusal';
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
        ev('message_start', { message: { id: 'msg_test', type: 'message', role: 'assistant', model: json.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
        ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
        if (!refused) ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: reply(system, user) } });
        ev('content_block_stop', { index: 0 });
        ev('message_delta', { delta: { stop_reason: refused ? 'refusal' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } });
        ev('message_stop', {});
        return res.end();
      }

      if (url.pathname === '/rest/v1/rpc/hybrid_search') {
        calls.push({ to: 'search', args: { ...json, query_embedding: json.query_embedding.length } });
        if (mode.search === 'down') return send(500, { code: 'XX000', message: 'database is down' });
        return send(200, mode.search === 'empty' ? [] : RULES.filter(r => json.jurisdiction_filter.includes(r.jurisdiction)));
      }
      if (url.pathname === '/rest/v1/regulatory_chunks') {
        calls.push({ to: 'rules_by_id', query: url.search });
        return send(200, RULES.filter(r => decodeURIComponent(url.search).includes(r.id)));
      }
      if (url.pathname === '/auth/v1/signup') {
        const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', is_anonymous: true };
        return send(200, { access_token: 'test.test.test', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'test', user });
      }
      if (url.pathname.startsWith('/rest/v1/')) {
        calls.push({ to: 'save', table: url.pathname.slice(9), row: json });
        return send(201, { id: 'saved-1' });
      }
      send(404, {});
    });
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => {
    const { port: p } = server.address();
    resolve({ url: `http://127.0.0.1:${p}`, setMode: m => { mode = m; calls = []; }, calls: () => calls, close: () => server.close() });
  }));
}

if (process.argv[2]) { const fake = await startFake(Number(process.argv[2])); console.log(`stand-in ready at ${fake.url}`); }
