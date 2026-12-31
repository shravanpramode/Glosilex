import { expect, test, type Page } from '@playwright/test';

// Each lane has its own site and its own stand-in, so lanes cannot disturb each other.
const lane = Number(process.env.TEST_PARALLEL_INDEX);
const FAKE = `http://127.0.0.1:${4310 + lane}`;
test.use({ baseURL: `http://localhost:${4300 + lane}` });
const setMode = (mode: object) => fetch(`${FAKE}/__mode`, { method: 'POST', body: JSON.stringify(mode) });
const calls = async (to: string) => (await (await fetch(`${FAKE}/__calls`)).json()).filter((c: any) => c.to === to);

const outside: string[] = [];
test.beforeEach(async ({ page }) => {
  // Nothing may leave this computer: not to an AI service, not to the real database.
  await page.route(url => !['localhost', '127.0.0.1'].includes(url.hostname), r => {
    if (!['image', 'font', 'stylesheet'].includes(r.request().resourceType())) outside.push(new URL(r.request().url()).hostname);
    return r.abort();
  });
  // The build has one database address in it; send each lane's saves to its own stand-in.
  if (lane) await page.route('http://127.0.0.1:4310/**', r => r.continue({ url: r.request().url().replace(':4310', `:${4310 + lane}`) }));
  await setMode({});
  outside.length = 0;
});
test.afterEach(() => { expect(outside, 'the page contacted an outside service').toEqual([]); });

const ask = async (page: Page, question = 'What ECCN applies to this chip?') => {
  await page.goto('/ask');
  await page.getByLabel('Ask a compliance question').fill(question);
  await page.getByRole('button', { name: 'Send message' }).click();
};

for (const path of ['/ask', '/classify', '/icp', '/contracts']) {
  test(`opening ${path} directly stays there and asks for no credentials`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('textarea').first()).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByText('Supabase Anon Key')).toHaveCount(0);
  });
}

test('Ask: question, answer, cited rule, saved', async ({ page }) => {
  await ask(page);
  await expect(page.getByText('Test answer: the part is listed.')).toBeVisible();
  await page.getByRole('button', { name: /View Citations \(1\)|View Citations/ }).click();
  await page.getByRole('button', { name: /TEST_EAR_Part774 \(1 excerpt\)/ }).click();
  await page.getByRole('button', { name: /Show|View/ }).filter({ hasNotText: 'Citations' }).last().click();
  await expect(page.getByText('programmable logic devices are listed here').first()).toBeVisible();
  await expect.poll(async () => (await calls('save')).map((c: any) => c.table)).toContain('conversations');
});

test('Ask: a citation the search did not return is pointed out', async ({ page }) => {
  await setMode({ gemini: 'unseen_source' });
  await ask(page);
  await expect(page.getByText(/Check this answer: it cites TEST_NEVER_FOUND/)).toBeVisible();
  await expect(page.getByText('Test answer: the part is listed.')).toBeVisible();
});

test('Ask: an example question fills the box and can be sent', async ({ page }) => {
  await page.goto('/ask');
  await page.getByText('What are the penalties for violating US EAR export controls?').first().click();
  await expect(page.getByLabel('Ask a compliance question')).toHaveValue(/penalties/);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('Test answer: the part is listed.')).toBeVisible();
});

for (const gemini of ['no_credit_402', 'no_credit_429']) {
  test(`Ask: ${gemini} shows a clear message at once, after one call`, async ({ page }) => {
    await setMode({ gemini });
    const start = Date.now();
    await ask(page);
    await expect(page.getByText(/run out of credit/)).toBeVisible({ timeout: 4_000 });
    await expect(page.getByText('UNKNOWN')).toHaveCount(0);
    expect(Date.now() - start).toBeLessThan(5_000);
    await expect(page.getByText(/Trying again in/)).toHaveCount(0);
    expect(await calls('gemini')).toHaveLength(1);
  });
}

// Vercel's firewall answers before our server does, in its own format.
test('Ask: a visitor stopped by the firewall is told to wait', async ({ page }) => {
  await page.route('**/api/ask', r => r.fulfill({ status: 429, contentType: 'application/json', body: '{"error":{"code":"429","message":"Too Many Requests","id":"test"}}' }));
  await ask(page);
  await expect(page.getByText('Please wait up to 10 minutes')).toBeVisible();
  await expect(page.getByText('check your connection')).toHaveCount(0);
});

test('Ask: a busy service shows the wait, then the answer', async ({ page }) => {
  await setMode({ gemini: 'busy_once' });
  await ask(page);
  await expect(page.getByText(/AI service is busy\. Trying again in \d+s \(attempt 2 of 4\)/)).toBeVisible();
  await expect(page.getByText('Test answer: the part is listed.')).toBeVisible();
});

test('Classify: result, then report', async ({ page }) => {
  await page.goto('/classify');
  await page.locator('textarea').first().fill('FPGA with 500 I/O');
  await page.getByRole('button', { name: /Run Classification|Classify/ }).last().click();
  await expect(page.getByText('Test determination summary.').first()).toBeVisible();
  await page.getByRole('button', { name: /Report/ }).last().click();
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.getByText('Test determination summary.').first()).toBeVisible();
});

test('Classify: no credit shows the message; a stopped run resumes where it stopped', async ({ page }) => {
  await page.goto('/classify');
  await page.locator('textarea').first().fill('FPGA with 500 I/O');
  await setMode({ gemini: 'no_credit_402' });
  await page.getByRole('button', { name: /Run Classification|Classify/ }).last().click();
  await expect(page.getByText(/run out of credit/)).toBeVisible();
  await setMode({ search: 'down' });
  await page.getByRole('button', { name: 'Retry Classification' }).click();
  await expect(page.getByText(/rule library could not be searched/)).toBeVisible();
  await setMode({});
  await page.getByRole('button', { name: 'Resume from Step 2 of 5' }).click();
  await expect(page.getByText('Test determination summary.').first()).toBeVisible();
});

test('ICP: result, then a report with a written summary', async ({ page }) => {
  await page.goto('/icp');
  await page.getByPlaceholder('e.g. Acme Semiconductors').fill('Test Co');
  await page.getByRole('button', { name: '+ Start fresh' }).click();
  await page.getByRole('button', { name: 'Run ICP Assessment' }).click();
  await expect(page.getByText('Test gap.').first()).toBeVisible();
  await page.getByRole('button', { name: /Report/ }).last().click();
  await expect(page.getByText('Test executive summary.').first()).toBeVisible();
});

test('ICP: a run stopped after step 1 resumes at step 2', async ({ page }) => {
  await setMode({ creditFor: 2 }); // one search and one mapping, then the balance is empty
  await page.goto('/icp');
  await page.getByPlaceholder('e.g. Acme Semiconductors').fill('Test Co');
  await page.getByRole('button', { name: '+ Start fresh' }).click();
  await page.getByRole('button', { name: 'Run ICP Assessment' }).click();
  await expect(page.getByText(/run out of credit/)).toBeVisible();
  await setMode({});
  await page.getByRole('button', { name: 'Resume from Step 2 of 5' }).click();
  await expect(page.getByText('Test gap.').first()).toBeVisible();
  expect((await calls('gemini')).filter((c: any) => c.user === 'Map against SCOMET')).toHaveLength(0);
});

test('Contracts: upload a file, get a result', async ({ page }) => {
  await page.goto('/contracts');
  await page.locator('input[type=file]').setInputFiles({ name: 'test.txt', mimeType: 'text/plain', buffer: Buffer.from('Test contract text.') });
  await page.getByRole('button', { name: /Analyse Contract/ }).click();
  await expect(page.getByText('Test contract summary.').first()).toBeVisible();
  await expect(page.getByText('Test replacement clause.').first()).toBeVisible();
  await expect(page.getByText('Check these clauses')).toHaveCount(0);
});

test('Contracts: a citation the search did not return is pointed out, in the report too', async ({ page }) => {
  await setMode({ gemini: 'unseen_source' });
  await page.goto('/contracts');
  await page.locator('input[type=file]').setInputFiles({ name: 'test.txt', mimeType: 'text/plain', buffer: Buffer.from('Test contract text.') });
  await page.getByRole('button', { name: /Analyse Contract/ }).click();
  const warning = page.getByRole('note').filter({ hasText: 'Check these clauses: Re-Export Restrictions (TEST_NEVER_FOUND)' });
  await expect(warning).toBeVisible();
  await page.getByRole('button', { name: /Report/ }).last().click();
  await expect(page).toHaveURL(/report/);
  await expect(warning).toBeVisible();
});

test('Contracts and ICP: no credit shows the message', async ({ page }) => {
  await setMode({ gemini: 'no_credit_402' });
  await page.goto('/contracts');
  await page.locator('input[type=file]').setInputFiles({ name: 'test.txt', mimeType: 'text/plain', buffer: Buffer.from('Test contract text.') });
  await page.getByRole('button', { name: /Analyse Contract/ }).click();
  await expect(page.getByText(/run out of credit/)).toBeVisible();
  await page.goto('/icp');
  await page.getByPlaceholder('e.g. Acme Semiconductors').fill('Test Co');
  await page.getByRole('button', { name: '+ Start fresh' }).click();
  await page.getByRole('button', { name: 'Run ICP Assessment' }).click();
  await expect(page.getByText(/run out of credit/)).toBeVisible();
});

test('the privacy text opens and says what is saved', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Privacy' }).click();
  await expect(page.getByText(/saved in our database under a random ID/)).toBeVisible();
});

test('Ask: a follow-up question gets its own answer', async ({ page }) => {
  await ask(page);
  await expect(page.getByText('Test answer: the part is listed.')).toHaveCount(1);
  await page.getByLabel('Ask a compliance question').fill('And for Taiwan?');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('Test answer: the part is listed.')).toHaveCount(2);
});
