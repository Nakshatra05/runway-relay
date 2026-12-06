import { randomBytes } from 'node:crypto';
import { bytesToHex, encodeFunctionData, isAddressEqual, keccak256, parseAbi, parseUnits, recoverTypedDataAddress, toHex, type Address, type Hex, type PublicClient, type WalletClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import data from '@/deployments/fill-market.json';
import { deployment, quoteExactUsdc, resolveAgent, sepoliaClient } from './chain';
import { HANDLER, unsignedOperation } from './governance';
import { BID_TTL, bidTypedData, chainBid, MARKET_ABI, MARKET_MAX_WETH, MARKET_OPERATION_NAME, MARKET_SELECTOR, type MarketAgent, type MarketEvidence, type MarketOffer, type MarketRound, type SignedOffer } from './market-types';
import { inputCeiling } from './treasury';

export const market = data as MarketEvidence;
export const maximumOutput = 25_000_000n;
const agentFees = { cost: 20_000_000_000n, depth: 40_000_000_000n };
const quoteSizes = [1, 4, 16] as const;
const registryOwnerAbi = parseAbi(['function findOwner(string label) view returns (address)']);

export class MarketError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export function estimateDepth(samples: { size: number; inputPerUnit: number }[]) {
  if (samples.length < 2) return null;
  const meanSize = samples.reduce((sum, sample) => sum + sample.size, 0) / samples.length;
  const meanInput = samples.reduce((sum, sample) => sum + sample.inputPerUnit, 0) / samples.length;
  const variance = samples.reduce((sum, sample) => sum + (sample.size - meanSize) ** 2, 0);
  if (variance === 0) return null;
  const slope = samples.reduce((sum, sample) => sum + (sample.size - meanSize) * (sample.inputPerUnit - meanInput), 0) / variance;
  const base = meanInput + slope * (1 - meanSize);
  if (base <= 0) return null;
  return Math.max(0, (slope * 31 / base) * 10_000);
}

export async function verifyBidSignature(offer: SignedOffer, contract: Address, address: Address) {
  try {
    const recovered = await recoverTypedDataAddress({ ...bidTypedData(offer.bid, contract), signature: offer.signature as Hex });
    return isAddressEqual(recovered, address);
  } catch { return false; }
}

async function resolveMarketIdentity(agent: MarketAgent, client: PublicClient) {
  const registry = market.ensRegistry;
  if (!registry) throw new MarketError('The ENS agent registry is unavailable.', 503);
  const [identity, owner] = await Promise.all([
    resolveAgent(agent.name, client),
    client.readContract({ address: registry, abi: registryOwnerAbi, functionName: 'findOwner', args: [agent.name.split('.')[0]] }),
  ]);
  return { ...identity, verifiedAddress: identity.address && isAddressEqual(identity.address, owner) ? owner : null };
}

export async function verifyMarketOffer(offer: SignedOffer, treasury: Address, contract: Address) {
  const bid = chainBid(offer.bid);
  const agent = market.agents.find((item) => item.address && isAddressEqual(item.address, bid.solver));
  if (!agent || !agent.pools.includes(bid.poolFee) || !isAddressEqual(bid.treasury, treasury)) {
    throw new MarketError('This bid does not belong to an admitted agent for this treasury and pool.', 400);
  }
  if (bid.amountOut <= 0n || bid.amountOut > maximumOutput || bid.maxSwapIn <= 0n || bid.maxSwapIn + bid.fee > MARKET_MAX_WETH || bid.fee !== agentFees[agent.strategy]) {
    throw new MarketError('This bid exceeds the treasury’s fill limits.', 400);
  }
  const now = BigInt(Math.floor(Date.now() / 1_000));
  if (bid.expiresAt <= now + 5n || bid.expiresAt > now + BigInt(BID_TTL)) throw new MarketError('This bid expired. Open a fresh round.', 409);
  const identity = await resolveMarketIdentity(agent, sepoliaClient());
  if (!identity.verifiedAddress || !isAddressEqual(identity.verifiedAddress, bid.solver) || !await verifyBidSignature(offer, contract, identity.verifiedAddress)) {
    throw new MarketError('The bid signature does not match the agent’s current ENS address.', 409);
  }
}

async function quoteAgent(agent: MarketAgent, treasury: Address, contract: Address, client: PublicClient, block: bigint, amountOut: bigint, budget: bigint, expiry: bigint): Promise<MarketOffer | null> {
  const key = agent.strategy === 'cost' ? process.env.MARKET_SCOUT_PRIVATE_KEY : process.env.SEPOLIA_RELAY_PRIVATE_KEY || process.env.BROADCASTER_PRIVATE_KEY;
  if (!key || !/^0x[0-9a-f]{64}$/i.test(key) || !agent.address) throw new MarketError('An agent’s signer is unavailable.', 503);
  const signer = privateKeyToAccount(key as Hex);
  if (!isAddressEqual(signer.address, agent.address)) throw new MarketError('An agent’s configured signer does not match its admitted address.', 503);

  const [identity, lanes] = await Promise.all([
    resolveMarketIdentity(agent, client),
    Promise.all(agent.pools.map(async (poolFee) => {
      const probes = await Promise.allSettled(quoteSizes.map((size) => quoteExactUsdc(client, amountOut * BigInt(size), poolFee, block)));
      if (probes[0].status !== 'fulfilled' || probes[0].value <= 0n) return null;
      const observations = probes.flatMap((probe, index) => probe.status === 'fulfilled' && probe.value > 0n
        ? [{ size: quoteSizes[index], inputPerUnit: Number(probe.value) / quoteSizes[index] }] : []);
      return { poolFee, amountIn: probes[0].value, depth: estimateDepth(observations) };
    })),
  ]);
  const ordered = lanes.flatMap((lane) => lane && lane.depth !== null ? [{ ...lane, depth: lane.depth }] : []).sort((a, b) => {
    if (agent.strategy === 'depth' && a.depth !== b.depth) return a.depth - b.depth;
    return a.amountIn < b.amountIn ? -1 : a.amountIn > b.amountIn ? 1 : 0;
  });
  const lane = ordered[0];
  if (!lane) return null;

  const maxSwapIn = inputCeiling(lane.amountIn, 50n);
  const fee = agentFees[agent.strategy];
  const bid = {
    nonce: bytesToHex(randomBytes(32)), treasury, solver: signer.address, amountOut: amountOut.toString(),
    maxSwapIn: maxSwapIn.toString(), fee: fee.toString(), expiresAt: expiry.toString(), poolFee: lane.poolFee,
  };
  const signature = await signer.signTypedData(bidTypedData(bid, contract));
  const matched = identity.verifiedAddress && isAddressEqual(identity.verifiedAddress, agent.address) && await verifyBidSignature({ bid, signature }, contract, identity.verifiedAddress);
  const total = maxSwapIn + fee;
  return {
    agent, bid, signature, amountIn: lane.amountIn.toString(), impactBps: Math.round(lane.depth * 100) / 100, profile: identity.endpoint,
    totalLimit: total.toString(), verdict: !matched ? 'identity-mismatch' : total > budget ? 'over-budget' : 'verified',
  };
}

export async function createMarketRound(output: string, cap: string): Promise<MarketRound> {
  if (!/^\d{1,2}(\.\d{1,6})?$/.test(output) || !/^\d{1,2}(\.\d{1,18})?$/.test(cap)) {
    throw new MarketError('Enter an amount with up to 6 decimals and a cap with up to 18 decimals.', 400);
  }
  const amountOut = parseUnits(output, 6);
  const budget = parseUnits(cap, 18);
  if (amountOut < 100_000n || amountOut > maximumOutput || budget <= 0n || budget > MARKET_MAX_WETH) {
    throw new MarketError('Request 0.1–25 USDC and enter a positive cap of up to 0.002 WETH.', 400);
  }
  const treasury = deployment.treasury;
  const contract = market.contract;
  if (!treasury || !contract) throw new MarketError('The market is awaiting its Sepolia deployment.', 503);

  const client = sepoliaClient();
  const block = await client.getBlockNumber();
  const expiry = BigInt(Math.floor(Date.now() / 1_000) + BID_TTL);
  const results = await Promise.allSettled(market.agents.map((agent) => quoteAgent(agent, treasury, contract, client, block, amountOut, budget, expiry)));
  const offers = results.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []);
  if (!offers.length && results.some((result) => result.status === 'rejected')) throw new MarketError('The agent market is temporarily unavailable. Open a new round in a moment.', 503);
  const ranked = offers.filter((offer) => offer.verdict === 'verified').sort((a, b) => BigInt(a.totalLimit) < BigInt(b.totalLimit) ? -1 : BigInt(a.totalLimit) > BigInt(b.totalLimit) ? 1 : 0);

  // Compare an existing signed bid with the other admitted identity in an isolated verification example.
  const [original, comparison] = offers.filter((offer) => offer.verdict !== 'identity-mismatch');
  const other = comparison?.agent;
  const identityCheck = original && other?.address && !await verifyBidSignature(original, contract, other.address)
    ? { ...original, agent: other, verdict: 'identity-mismatch' as const, profile: null }
    : null;
  return {
    treasury, amountOut: output, budget: cap, block: block.toString(),
    offers, winner: ranked[0]?.bid.nonce ?? null, identityCheck, unavailable: results.flatMap((result, index) =>
      result.status === 'rejected' || !result.value ? [market.agents[index].label] : []),
  };
}

export function marketOperation(client: PublicClient, wallet: WalletClient, treasury: Address, owner: Address, contract: Address, offer: SignedOffer, ttl: bigint) {
  const call = encodeFunctionData({ abi: MARKET_ABI, functionName: 'settle', args: [chainBid(offer.bid), offer.signature as Hex] });
  return unsignedOperation({
    client, wallet, treasury, owner, handler: HANDLER, operation: keccak256(toHex(MARKET_OPERATION_NAME)),
    target: contract, selector: MARKET_SELECTOR, args: `0x${call.slice(10)}`, gas: 4_500_000n, ttl,
  });
}
