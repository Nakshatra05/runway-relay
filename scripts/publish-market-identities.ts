import { readFileSync, writeFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, encodeFunctionData, http, isAddressEqual, parseAbi, toHex, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { packetToBytes } from 'viem/ens';
import type { MarketEvidence } from '../lib/market-types';

const path = 'deployments/fill-market.json';
const resolverAbi = parseAbi([
  'function setAddress(bytes name,uint256 coinType,bytes addressBytes)',
  'function setText(bytes name,string key,string value)',
  'function multicall(bytes[] data) returns (bytes[])',
]);

function account(key: string) {
  const value = process.env[key];
  if (!value || !/^0x[0-9a-f]{64}$/i.test(value)) throw new Error(`Configure ${key} in the local operator environment.`);
  return privateKeyToAccount(value as Hex);
}

async function main() {
  const current = JSON.parse(readFileSync(path, 'utf8')) as MarketEvidence;
  const owner = account('OWNER_PRIVATE_KEY');
  const bidders = [account('MARKET_SCOUT_PRIVATE_KEY'), account('BROADCASTER_PRIVATE_KEY')];
  if (bidders.some((bidder) => isAddressEqual(bidder.address, owner.address))) throw new Error('Treasury owner and solver identities must remain separate.');
  const transport = http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com');
  const client = createPublicClient({ chain: sepolia, transport });
  if (await client.getChainId() !== sepolia.id) throw new Error('Use a Sepolia RPC.');
  const resolver = await client.getEnsResolver({ name: 'runwayrelay.eth' });
  const wallet = createWalletClient({ chain: sepolia, account: owner, transport });
  const agents = current.agents.map((agent, i) => ({ ...agent, address: bidders[i].address }));
  const updates = agents.flatMap((agent) => {
    const dnsName = toHex(packetToBytes(agent.name));
    const context = agent.strategy === 'cost'
      ? 'Scout fits liquidity curves from live Uniswap quotes and bids on lower-fee exact-output routes.'
      : 'Anchor models price impact from live quotes and bids on routes with more depth as size grows.';
    return [
      encodeFunctionData({ abi: resolverAbi, functionName: 'setAddress', args: [dnsName, 60n, agent.address] }),
      encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [dnsName, 'agent-context', context] }),
      encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [dnsName, 'agent-endpoint[web]', `https://runway-relay.vercel.app/api/agent/resolve?name=${agent.name}`] }),
    ];
  });
  const hash = await wallet.writeContract({ address: resolver, abi: resolverAbi, functionName: 'multicall', args: [updates] });
  console.log('ENS agent records', hash);
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 150_000 });
  if (receipt.status !== 'success') throw new Error('ENS record write reverted.');
  for (const agent of agents) {
    const resolved = await client.getEnsAddress({ name: agent.name });
    if (!resolved || !isAddressEqual(resolved, agent.address)) throw new Error(`ENS name did not resolve as expected: ${agent.name}`);
    console.log(agent.name, resolved);
  }
  const latest = JSON.parse(readFileSync(path, 'utf8')) as MarketEvidence;
  writeFileSync(path, JSON.stringify({ ...latest, agents, ensTransaction: hash }, null, 2) + '\n');
}

main().catch((error: unknown) => {
  const brief = error as { shortMessage?: string; message?: string };
  console.error((brief.shortMessage ?? brief.message ?? 'ENS publication failed.').split('\n')[0]);
  process.exitCode = 1;
});
