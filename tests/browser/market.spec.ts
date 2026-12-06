import { expect, test } from '@playwright/test';
import market from '../../deployments/fill-market.json' with { type: 'json' };
import type { MarketRound } from '../../lib/market-types';

test('compares live ENS-verified bids and displays the rejection on each layout', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('link', { name: 'Open Fill Market' }).click();
  await expect(page.getByRole('heading', { name: 'Fill Market', exact: true })).toBeVisible();
  await expect(page.getByText('Open a round to compare live bids.')).toBeVisible();
  const opened = page.waitForResponse((response) => response.url().includes('/api/market/round?'));
  await page.getByRole('button', { name: 'Open a bidding round' }).click();
  const response = await opened;
  expect(response.ok()).toBeTruthy();
  const round = await response.json() as MarketRound;
  expect(round.offers).toHaveLength(2);
  expect(round.offers.every((offer) => offer.verdict === 'verified')).toBe(true);
  expect(round.winner).toEqual(round.offers.reduce((best, current) => BigInt(current.totalLimit) < BigInt(best.totalLimit) ? current : best).bid.nonce);
  await expect(page.getByText('ENS verified', { exact: true })).toHaveCount(2);
  await expect(page.getByText('Best verified bid')).toBeVisible();
  await page.getByRole('button', { name: 'Check an unverified offer' }).click();
  await expect(page.getByText('Offer rejected.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Connect wallet and sign' }).click();
  await expect(page.getByText('Open the workspace in an Ethereum wallet browser to sign.')).toBeVisible();
  await expect(page.getByRole('link', { name: /Verified fill/ })).toHaveAttribute('href', `https://sepolia.etherscan.io/tx/${market.allowedTransaction}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});

test('keeps a bid outside the cap and reads real settled and rejected receipts', async ({ page, request }) => {
  const invalid = await request.get('/api/market/round?amount=0&cap=0.1');
  expect(invalid.status()).toBe(400);
  const allowed = await request.get(`/api/relay?hash=${market.allowedTransaction}&amount=350000`);
  expect(allowed.ok()).toBeTruthy();
  expect(await allowed.json()).toMatchObject({ status: 'settled', fill: { solverFee: expect.stringMatching(/^[1-9]\d+$/) } });
  const rejected = await request.get(`/api/relay?hash=${market.rejectedTransaction}&amount=350000`);
  expect(rejected.ok()).toBeTruthy();
  expect(await rejected.json()).toEqual({ status: 'failed' });

  await page.goto('/market');
  await page.getByLabel('Maximum total spend').fill('0.000001');
  await page.getByRole('button', { name: 'Open a bidding round' }).click();
  await expect(page.getByText('Over budget', { exact: true })).toHaveCount(2);
  await expect(page.getByText(/No verified bid fits the spend cap/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Connect wallet and sign' })).toHaveCount(0);
});
