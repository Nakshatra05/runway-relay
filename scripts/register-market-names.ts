import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createWalletClient, encodeAbiParameters, encodeFunctionData, http, isAddressEqual, keccak256, namehash, parseAbi, parseEventLogs, toHex, zeroAddress, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { sepoliaClient } from '../lib/chain';
import type { MarketEvidence } from '../lib/market-types';

const manifestPath = 'deployments/fill-market.json';
const state = JSON.parse(readFileSync(manifestPath, 'utf8')) as MarketEvidence;
const parent = 'runwayrelay.eth';
const parentLabel = 'runwayrelay';
// Published in the ENS Sepolia deployment catalog.
const ethRegistry = '0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4';
const factory = '0xda70306c98e97ece36f997a21368e53298572991';
const userRegistryImpl = '0x0822d199699f0a9d378617817a1439663234a126';
const registryRoles = (1n << 0n) | (1n << 8n) | (1n << 16n);
const agentRoles = (1n << 24n) | (1n << 16n);
const factoryAbi = parseAbi([
  'function deployProxy(address implementation, uint256 salt, bytes data) returns (address)',
  'function verifyContract(address proxy) view returns (address)',
  'event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)',
]);
const registryAbi = parseAbi([
  'function initialize((address account, uint256 roleBitmap)[] grants)',
  'function findOwner(string label) view returns (address)',
  'function findExpiry(string label) view returns (uint64)',
  'function getParent() view returns (address, string)',
  'function getResolver(string label) view returns (address)',
  'function getSubregistry(string label) view returns (address)',
  'function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)',
  'function setParent(address parent, string label)',
  'function setSubregistry(uint256 anyId, address registry)',
]);

function save() {
  writeFileSync(manifestPath, JSON.stringify(state, null, 2) + '\n');
}

async function main() {
  const key = process.env.OWNER_PRIVATE_KEY;
  assert(key && /^0x[0-9a-f]{64}$/i.test(key), 'Configure the Sepolia owner key in the operator environment.');
  assert(state.agents.length === 2 && state.ensTransaction, 'Publish the agent records first.');
  const account = privateKeyToAccount(key as Hex);
  const client = sepoliaClient();
  assert.equal(await client.getChainId(), sepolia.id);
  const wallet = createWalletClient({
    account, chain: sepolia,
    transport: http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com'),
  });

  async function confirm(hash: Hex, label: string) {
    console.log(label, hash);
    const receipt = await client.waitForTransactionReceipt({ hash, timeout: 150_000 });
    assert.equal(receipt.status, 'success', `${label} reverted.`);
    return receipt;
  }

  const [parentOwner, expiry, resolver, attached] = await Promise.all([
    client.readContract({ address: ethRegistry, abi: registryAbi, functionName: 'findOwner', args: [parentLabel] }),
    client.readContract({ address: ethRegistry, abi: registryAbi, functionName: 'findExpiry', args: [parentLabel] }),
    client.getEnsResolver({ name: parent }),
    client.readContract({ address: ethRegistry, abi: registryAbi, functionName: 'getSubregistry', args: [parentLabel] }),
  ]);
  assert(isAddressEqual(parentOwner, account.address), 'The signer must own the ENSv2 parent name.');
  assert(expiry > BigInt(Math.floor(Date.now() / 1_000)), 'Renew the parent name before registering solvers.');
  assert(attached === zeroAddress || state.ensRegistry && isAddressEqual(attached, state.ensRegistry), 'The parent already has a different subregistry.');

  if (!state.ensRegistry) {
    const salt = BigInt(keccak256(encodeAbiParameters(
      [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }],
      [keccak256(toHex('UserRegistry')), namehash(parent), 0n],
    )));
    const init = encodeFunctionData({ abi: registryAbi, functionName: 'initialize', args: [[{ account: account.address, roleBitmap: registryRoles }]] });
    const hash = await wallet.writeContract({ address: factory, abi: factoryAbi, functionName: 'deployProxy', args: [userRegistryImpl, salt, init] });
    const receipt = await confirm(hash, 'Deploy the ENSv2 agent registry');
    const proxy = parseEventLogs({ abi: factoryAbi, eventName: 'ProxyDeployed', logs: receipt.logs })
      .find((log) => isAddressEqual(log.address, factory) && isAddressEqual(log.args.sender, account.address));
    assert(proxy, 'The official ENS factory did not return a proxy.');
    state.ensRegistry = proxy.args.proxyAddress;
    state.ensRegistryTransaction = hash;
    save();
  }

  const registry = state.ensRegistry as Address;
  const implementation = await client.readContract({ address: factory, abi: factoryAbi, functionName: 'verifyContract', args: [registry] });
  assert(isAddressEqual(implementation, userRegistryImpl), 'Registry implementation does not match the published ENSv2 deployment.');
  const [currentParent, currentLabel] = await client.readContract({ address: registry, abi: registryAbi, functionName: 'getParent' });
  if (currentParent === zeroAddress) {
    const hash = await wallet.writeContract({ address: registry, abi: registryAbi, functionName: 'setParent', args: [ethRegistry, parentLabel] });
    await confirm(hash, 'Set the canonical ENS parent');
  } else assert(isAddressEqual(currentParent, ethRegistry) && currentLabel === parentLabel, 'Registry canonical parent differs.');

  for (const agent of state.agents) {
    const [label, ...rest] = agent.name.split('.');
    assert(rest.join('.') === parent && agent.address, 'Agent must have published a qualified name and address.');
    const current = await client.readContract({ address: registry, abi: registryAbi, functionName: 'findOwner', args: [label] });
    if (current === zeroAddress) {
      const hash = await wallet.writeContract({
        address: registry, abi: registryAbi, functionName: 'register',
        args: [label, agent.address, zeroAddress, resolver, agentRoles, expiry],
      });
      await confirm(hash, `Register ${agent.name}`);
      state.ensRegistrations = { ...state.ensRegistrations, [agent.name]: hash };
      save();
    } else assert(isAddressEqual(current, agent.address), 'Agent label is already owned by a different wallet.');
    const [owner, nameResolver] = await Promise.all([
      client.readContract({ address: registry, abi: registryAbi, functionName: 'findOwner', args: [label] }),
      client.readContract({ address: registry, abi: registryAbi, functionName: 'getResolver', args: [label] }),
    ]);
    assert(isAddressEqual(owner, agent.address) && isAddressEqual(nameResolver, resolver), 'Registered name ownership or resolver mismatch.');
  }

  if (attached === zeroAddress) {
    const hash = await wallet.writeContract({ address: ethRegistry, abi: registryAbi, functionName: 'setSubregistry', args: [BigInt(keccak256(toHex(parentLabel))), registry] });
    await confirm(hash, 'Attach the verified registry to the live ENS namespace');
    state.ensRegistryAttachTransaction = hash;
    save();
  }
  for (const agent of state.agents) {
    const [address, context, endpoint] = await Promise.all([
      client.getEnsAddress({ name: agent.name }),
      client.getEnsText({ name: agent.name, key: 'agent-context' }),
      client.getEnsText({ name: agent.name, key: 'agent-endpoint[web]' }),
    ]);
    assert(address && agent.address && isAddressEqual(address, agent.address) && context && endpoint, 'An agent is missing a published ENS record.');
    console.log(agent.name, address, endpoint);
  }
}

main().catch((error: unknown) => {
  const brief = error as { shortMessage?: string; message?: string };
  console.error((brief.shortMessage ?? brief.message ?? 'ENS registration failed.').split('\n')[0]);
  process.exitCode = 1;
});
