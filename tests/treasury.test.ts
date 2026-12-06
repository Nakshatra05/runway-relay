import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { parseUnits } from 'viem';
import { assessPractice, finishAssessment, inputCeiling, PRACTICE_SETTINGS } from '../lib/treasury';
import { settingsSchema } from '../lib/validation';

test('occupied and underfunded reserves lead to different actions', () => {
  assert.equal(assessPractice(PRACTICE_SETTINGS, '10000', 0).outcome, 'covered');
  const underfunded = assessPractice(PRACTICE_SETTINGS, '8250', 0);
  assert.equal(underfunded.proposal?.amountOut, '1750');
  assert.equal(underfunded.proposal?.projected, '10000');
});

test('input limit rounds up, then rejects quotes beyond the user cap', () => {
  assert.equal(inputCeiling(1n, 1n), 2n);
  assert.equal(assessPractice({ ...PRACTICE_SETTINGS, cap: '0.1' }, '8250', 0).outcome, 'cap');
});

test('insufficient input balance does not produce an actionable quote', () => {
  const assessment = finishAssessment({ settings: PRACTICE_SETTINGS, balance: parseUnits('8250', 6), available: 1n, quoted: 2n, block: '1', network: 'sepolia', now: 0 });
  assert.equal(assessment.outcome, 'balance');
  assert.equal(assessment.proposal, undefined);
});

test('settings reject scientific notation, excess slippage, and precision loss', () => {
  for (const settings of [{ ...PRACTICE_SETTINGS, cap: '1e-4' }, { ...PRACTICE_SETTINGS, slippage: '2.01' }, { ...PRACTICE_SETTINGS, target: '12.1234567' }]) {
    assert.equal(settingsSchema.safeParse(settings).success, false);
  }
});
