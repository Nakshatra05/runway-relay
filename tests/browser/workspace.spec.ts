import { expect, test, type Page } from '@playwright/test';

async function expectFits(page: Page) {
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(fits, 'the page fits its viewport').toBe(true);
}

test('landing to workspace to practice settlement', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /make agents earn the fill/i })).toBeVisible();
  await expectFits(page);
  await page.getByRole('link', { name: 'Open workspace' }).first().click();
  await expect(page.getByRole('heading', { name: 'Treasury overview' })).toBeVisible();
  await expectFits(page);
  await page.getByRole('button', { name: 'Run reserve check' }).click();
  await page.getByRole('button', { name: 'Review proposal' }).click();
  await page.getByRole('button', { name: 'Approve in practice' }).click();
  await expect(page.getByText('Practice reserve funded. No transaction was submitted.')).toBeVisible();
  await page.getByRole('button', { name: 'Overview' }).click();
  await expect(page.getByText('100.0%')).toBeVisible();
  await page.reload();
  await expect(page.getByText('100.0%')).toBeVisible();
  expect(errors).toEqual([]);
});

test('landing walkthrough, on-chain evidence, and FAQ work on every layout', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Walk through a top-up' }).click();
  const walkthrough = page.getByRole('group', { name: 'Walkthrough stage' });
  const check = walkthrough.getByRole('button', { name: 'Check the reserve' });
  const review = walkthrough.getByRole('button', { name: 'Review the top-up' });
  await expect(check).toHaveAttribute('aria-pressed', 'true');
  await review.focus();
  await page.keyboard.press('Enter');
  await expect(review).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('0.5098 WETH', { exact: true })).toBeVisible();
  await walkthrough.getByRole('button', { name: 'Confirm settlement' }).click();
  await expect(page.getByRole('heading', { name: 'Verify that funds arrived.' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Authorized top-up/ })).toHaveAttribute('href', /^https:\/\/sepolia\.etherscan\.io\/tx\/0x[0-9a-f]+$/i);
  await page.getByText('What can the AI advisory see and do?', { exact: true }).click();
  await expect(page.getByText(/The advisory uses the testnet reserve balance/)).toBeVisible();
  await expectFits(page);
});

test('settings validation, empty review, and declined proposal', async ({ page }) => {
  await page.goto('/app');
  await page.getByRole('button', { name: 'Approvals' }).click();
  await expect(page.getByText('No proposals to review')).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Slippage allowance (%)').fill('3');
  await page.getByRole('button', { name: 'Save funding policy' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('Slippage');
  await page.getByRole('button', { name: 'Reset practice data' }).click();
  await page.getByRole('button', { name: 'Overview' }).click();
  await page.getByRole('button', { name: 'Run reserve check' }).click();
  await page.getByRole('button', { name: 'Review proposal' }).click();
  await page.getByRole('button', { name: 'Decline', exact: true }).click();
  await expect(page.getByText('Proposal declined.')).toBeVisible();
  await expectFits(page);
});

test('Sepolia balances and real quote are readable without a wallet', async ({ page, request }) => {
  const response = await request.get('/api/treasury');
  expect(response.ok()).toBeTruthy();
  const data = await response.json();
  test.skip(!data.snapshot, 'a funded governed treasury has not been configured');
  await page.goto('/app');
  await page.getByRole('button', { name: 'Sepolia', exact: true }).click();
  await expect(page.getByText(/WETH · block \d+/)).toBeVisible();
  await page.getByRole('button', { name: 'Run reserve check' }).click();
  await expect(page.getByRole('status').first()).toBeVisible();
  await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
  if (process.env.RELAY_REQUIRE_ADVISORY === 'true') {
    await expect(page.getByText(/Agent review · (routine|priority)/)).toBeVisible();
  }
  if (Number(data.snapshot.usdc) < 5) {
    await page.getByRole('button', { name: 'Review proposal' }).click();
    await page.getByRole('button', { name: 'Connect wallet and sign' }).click();
    await expect(page.getByText('Open the workspace in an Ethereum wallet browser to sign.')).toBeVisible();
  }
  await expectFits(page);
});

test('API rejects malformed treasury and approval requests', async ({ request }) => {
  expect((await request.get('/api/treasury?account=invalid')).status()).toBe(400);
  expect((await request.get('/api/agent/resolve?name=missing')).status()).toBe(400);
  expect((await request.post('/api/relay', { data: { action: 'broadcast', packet: 'invalid', signature: '0x00' } })).status()).toBe(400);
});
