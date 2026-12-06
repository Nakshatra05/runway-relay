import { createPublicClient, fallback, formatUnits, getAddress, http, parseAbi, parseUnits, type Address, type PublicClient } from 'viem';
import { sepolia } from 'viem/chains';
import { normalize } from 'viem/ens';
import deploymentData from '@/deployments/sepolia.json';
import { finishAssessment, POOL_FEE, QUOTER, USDC, WETH, type AgentIdentity, type Deployment, type Settings, type TreasurySnapshot } from './treasury';

export const deployment: Deployment = deploymentData as Deployment;

const balanceAbi = parseAbi(['function balanceOf(address account) view returns (uint256)']);
const quoteAbi = parseAbi(['function quoteExactOutputSingle((address tokenIn, address tokenOut, uint256 amount, uint24 fee, uint160 sqrtPriceLimitX96) params) returns (uint256 amountIn, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)']);

export function sepoliaClient() {
  const options = { timeout: 5_000, retryCount: 0 };
  const endpoints = [process.env.SEPOLIA_RPC_URL, 'https://ethereum-sepolia-rpc.publicnode.com', 'https://rpc.sepolia.org'].filter(Boolean);
  return createPublicClient({ chain: sepolia, ccipRead: false, transport: fallback(endpoints.map((url) => http(url, options)), { retryCount: 0 }) });
}

export async function readTreasury(account: Address): Promise<TreasurySnapshot> {
  const client = sepoliaClient();
  const block = await client.getBlockNumber();
  const [reserve, assets] = await Promise.all(([USDC, WETH] as const).map((address) => client.readContract({
    address, abi: balanceAbi, functionName: 'balanceOf', args: [account], blockNumber: block,
  })));
  return { account, usdc: formatUnits(reserve, 6), weth: formatUnits(assets, 18), block: block.toString(), checkedAt: new Date().toISOString() };
}

export async function quoteExactUsdc(client: PublicClient, amount: bigint, fee: number, blockNumber: bigint) {
  const { result } = await client.simulateContract({
    address: QUOTER, abi: quoteAbi, functionName: 'quoteExactOutputSingle',
    args: [{ tokenIn: WETH, tokenOut: USDC, amount, fee, sqrtPriceLimitX96: 0n }],
    blockNumber,
  });
  return result[0];
}

export async function evaluateTreasury(account: Address, settings: Settings) {
  const snapshot = await readTreasury(account);
  const balance = parseUnits(snapshot.usdc, 6);
  const target = parseUnits(settings.target, 6);
  let quoted = 0n;
  if (balance < target) {
    quoted = await quoteExactUsdc(sepoliaClient(), target - balance, POOL_FEE, BigInt(snapshot.block));
  }

  return {
    snapshot,
    ...finishAssessment({ settings, balance, available: parseUnits(snapshot.weth, 18), quoted, block: snapshot.block, network: 'sepolia', now: Date.now() }),
  };
}

export async function resolveAgent(input: string, client: PublicClient = sepoliaClient()): Promise<AgentIdentity> {
  const name = normalize(input);
  const [address, context, endpoint] = await Promise.all([
    client.getEnsAddress({ name }),
    client.getEnsText({ name, key: 'agent-context' }),
    client.getEnsText({ name, key: 'agent-endpoint[web]' }),
  ]);
  return { name, address: address ? getAddress(address) : null, context, endpoint };
}
