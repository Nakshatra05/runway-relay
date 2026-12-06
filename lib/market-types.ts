import { formatUnits, parseAbi, toFunctionSelector, type Address, type Hex } from 'viem';
import { z } from 'zod';
import { CHAIN_ID } from './treasury';

export const BID_TTL = 180;
export const MARKET_MAX_WETH = 2_000_000_000_000_000n;
export const MARKET_FUNCTION = 'settle((bytes32,address,address,uint256,uint256,uint256,uint256,uint24),bytes)';
export const MARKET_OPERATION_NAME = 'RELAY_SETTLE_SOLVER_BID';
export const MARKET_SELECTOR = toFunctionSelector(MARKET_FUNCTION);
export const MARKET_ABI = parseAbi([
  'function settle((bytes32 nonce,address treasury,address solver,uint256 amountOut,uint256 maxSwapIn,uint256 fee,uint256 expiresAt,uint24 poolFee) bid, bytes signature) returns (uint256)',
  'function bidHash((bytes32 nonce,address treasury,address solver,uint256 amountOut,uint256 maxSwapIn,uint256 fee,uint256 expiresAt,uint24 poolFee) bid) view returns (bytes32)',
  'error InvalidSolverSignature()',
  'function settled(bytes32 digest) view returns (bool)',
  'event BidFilled(bytes32 indexed bidHash, address indexed solver, address indexed treasury, uint256 amountOut, uint256 swapInput, uint256 solverFee, uint24 poolFee)',
]);

const uint = z.string().regex(/^\d{1,25}$/);
export const bidSchema = z.object({
  nonce: z.string().regex(/^0x[0-9a-f]{64}$/i),
  treasury: z.string().regex(/^0x[0-9a-f]{40}$/i),
  solver: z.string().regex(/^0x[0-9a-f]{40}$/i),
  amountOut: uint, maxSwapIn: uint, fee: uint, expiresAt: uint,
  poolFee: z.union([z.literal(100), z.literal(500), z.literal(3000), z.literal(10000)]),
}).strict();
export const signedOfferSchema = z.object({ bid: bidSchema, signature: z.string().regex(/^0x[0-9a-f]{130}$/i) }).strict();

export const BID_TYPES = { Bid: [
  { name: 'nonce', type: 'bytes32' }, { name: 'treasury', type: 'address' }, { name: 'solver', type: 'address' },
  { name: 'amountOut', type: 'uint256' }, { name: 'maxSwapIn', type: 'uint256' }, { name: 'fee', type: 'uint256' },
  { name: 'expiresAt', type: 'uint256' }, { name: 'poolFee', type: 'uint24' },
] } as const;

export type Bid = z.infer<typeof bidSchema>;
export type SignedOffer = z.infer<typeof signedOfferSchema>;
export type MarketAgent = { name: string; label: string; strategy: 'cost' | 'depth'; address: Address | null; pools: Bid['poolFee'][] };
export type MarketEvidence = { contract: Address | null; contractTransaction: Hex | null; ensTransaction: Hex | null; allowedTransaction: Hex | null; rejectedTransaction: Hex | null; agents: MarketAgent[]; ensRegistry?: Address; ensRegistryTransaction?: Hex; ensRegistryAttachTransaction?: Hex; ensRegistrations?: Record<string, Hex> };
export type MarketOffer = SignedOffer & { agent: MarketAgent; amountIn: string; impactBps: number; totalLimit: string; verdict: 'verified' | 'identity-mismatch' | 'over-budget'; profile: string | null };
export type MarketRound = { treasury: Address; amountOut: string; budget: string; block: string; offers: MarketOffer[]; winner: string | null; identityCheck: MarketOffer | null; unavailable: string[] };
export type MarketFill = { bidHash: Hex; solver: Address; swapInput: string; solverFee: string; poolFee: number };
export type FillStatus = { status: 'pending' | 'settled' | 'failed' | 'reverted'; fill?: MarketFill };

export function chainBid(bid: Bid) {
  return {
    nonce: bid.nonce as Hex, treasury: bid.treasury as Address, solver: bid.solver as Address,
    amountOut: BigInt(bid.amountOut), maxSwapIn: BigInt(bid.maxSwapIn), fee: BigInt(bid.fee),
    expiresAt: BigInt(bid.expiresAt), poolFee: bid.poolFee,
  };
}

export function bidTypedData(bid: Bid, contract: Address) {
  return {
    domain: { name: 'Runway Relay Fill Market', version: '1', chainId: CHAIN_ID, verifyingContract: contract },
    types: BID_TYPES, primaryType: 'Bid' as const, message: chainBid(bid),
  };
}

export function wethText(amount: string) {
  return formatUnits(BigInt(amount), 18);
}
