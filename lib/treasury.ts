import { formatUnits, parseUnits, type Address, type Hex } from 'viem';

export const CHAIN_ID = 11155111;
export const EXPLORER = 'https://sepolia.etherscan.io';
export const WETH = '0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14';
export const USDC = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238';
export const ROUTER = '0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E';
export const QUOTER = '0xEd1f6473345F45b75F8179591dd5bA1888cf2FB3';
export const POOL_FEE = 3_000;
export const QUOTE_LIFETIME = 180;

export type Settings = { target: string; cap: string; slippage: string };
export type ReviewStatus = 'review' | 'settled' | 'declined' | 'failed';
export type AgentIdentity = { name: string; address: Address | null; context: string | null; endpoint: string | null };
export type Deployment = {
  treasury: Address | null;
  owner: Address | null;
  broadcaster: Address | null;
  agentName: string | null;
  setupTransaction: Hex | null;
  allowedTransaction: Hex | null;
  rejectedTransaction: Hex | null;
};
export type TreasurySnapshot = {
  account: Address;
  usdc: string;
  weth: string;
  block: string;
  checkedAt: string;
};
export type Proposal = {
  id: string;
  amountOut: string;
  amountIn: string;
  maxIn: string;
  balance: string;
  projected: string;
  target: string;
  expiresAt: number;
  block: string | null;
  status: ReviewStatus;
  network: 'practice' | 'sepolia';
  advisory?: { rationale: string; reviewPriority: 'routine' | 'priority' };
  txHash?: Hex;
};
export type Assessment = {
  outcome: 'ready' | 'covered' | 'cap' | 'balance';
  message: string;
  proposal?: Proposal;
};

export const PRACTICE_BALANCE = '8250';
export const PRACTICE_SETTINGS: Settings = { target: '10000', cap: '0.8', slippage: '0.5' };
export const LIVE_SETTINGS: Settings = { target: '5', cap: '0.01', slippage: '0.5' };

export function usd(value: string | number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(value));
}

export function tokenDisplay(value: string, maxDigits = 6) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: maxDigits }).format(Number(value));
}

export function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function inputCeiling(quoted: bigint, basisPoints: bigint) {
  return (quoted * (10_000n + basisPoints) + 9_999n) / 10_000n;
}

export function finishAssessment({ settings, balance, available, quoted, block, network, now }: {
  settings: Settings;
  balance: bigint;
  available: bigint;
  quoted: bigint;
  block: string | null;
  network: Proposal['network'];
  now: number;
}): Assessment {
  const target = parseUnits(settings.target, 6);
  if (balance >= target) return { outcome: 'covered', message: 'The reserve meets its target. No funding action is needed.' };

  const maxIn = inputCeiling(quoted, parseUnits(settings.slippage, 2));
  if (maxIn > parseUnits(settings.cap, 18)) return { outcome: 'cap', message: 'The quote exceeds the maximum WETH spend. No proposal was created.' };
  if (maxIn > available) return { outcome: 'balance', message: 'The treasury has insufficient WETH for this top-up.' };

  return {
    outcome: 'ready',
    message: 'The reserve is below target. The top-up fits the spend policy and is ready for review.',
    proposal: {
      id: `RR-${now.toString(36).slice(-7).toUpperCase()}`,
      amountOut: formatUnits(target - balance, 6),
      amountIn: formatUnits(quoted, 18),
      maxIn: formatUnits(maxIn, 18),
      balance: formatUnits(balance, 6),
      projected: formatUnits(target, 6),
      target: settings.target,
      expiresAt: now + QUOTE_LIFETIME * 1_000,
      block,
      network,
      status: 'review',
    },
  };
}

export function assessPractice(settings: Settings, balance: string, now: number): Assessment {
  const reserve = parseUnits(balance, 6);
  const target = parseUnits(settings.target, 6);
  const gap = target > reserve ? target - reserve : 0n;
  return finishAssessment({ settings, balance: reserve, available: parseUnits('3.2', 18), quoted: gap * 10n ** 12n / 3_450n, block: null, network: 'practice', now });
}
