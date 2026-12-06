import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, http, isAddressEqual, parseAbi, toHex, zeroAddress, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { packetToBytes } from 'viem/ens';
import { EXPLORER, type Deployment } from '../lib/treasury';

const registrar = '0xf633e7FC17e2bbE0D0965D18ec1821dcB754a3d3';
const paymentToken = '0x240b0316df57887dbbe58b586508b19e633a14aa';
const factory = '0xDa70306C98E97eCe36F997a21368e53298572991';
const registerAbi = parseAbi([
  'function isAvailable(string label) view returns (bool)',
  'function getRegisterPrice(string label, uint64 duration, address token) view returns (uint256 base, uint256 premium)',
  'function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)',
  'function commit(bytes32 commitment)',
  'function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256)',
]);
const resolverAbi = parseAbi([
  'function setAddress(bytes name, uint256 coinType, bytes addressBytes)',
  'function setText(bytes name, string key, string value)',
  'function multicall(bytes[] data) returns (bytes[])',
]);

async function registerAgent() {
  const planPath = process.env.ENS_RESOLVER_PLAN;
  const key = process.env.OWNER_PRIVATE_KEY;
  if (!planPath || !key || !/^0x[0-9a-f]{64}$/i.test(key)) throw new Error('Set ENS_RESOLVER_PLAN and OWNER_PRIVATE_KEY in the local operator environment.');
  const label = process.env.ENS_LABEL || 'runwayrelay';
  if (!/^[a-z0-9-]{5,38}$/.test(label)) throw new Error('Use a lowercase ENS label with at least five characters.');
  const name = `${label}.eth`;
  const profile = process.env.ENS_PROFILE_URL;
  if (profile && new URL(profile).protocol !== 'https:') throw new Error('ENS_PROFILE_URL must be HTTPS.');
  const manifest = process.env.RELAY_DEPLOYMENT_FILE || 'deployments/sepolia.json';
  const published = JSON.parse(readFileSync(manifest, 'utf8').replace(/^\uFEFF/, '')) as Deployment;
  const plan = JSON.parse(readFileSync(planPath, 'utf8').replace(/^\uFEFF/, '')) as { resolver: Address; deployer: Address; to?: Address; data?: Hex; value?: string; chain: string };
  const owner = privateKeyToAccount(key as Hex);
  if (!published.broadcaster || !published.treasury || !isAddressEqual(owner.address, plan.deployer) || plan.chain !== 'sepolia') throw new Error('Resolver plan or treasury configuration does not match the operator.');
  const transport = http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com', { timeout: 15_000 });
  const client = createPublicClient({ chain: sepolia, transport });
  if (await client.getChainId() !== sepolia.id) throw new Error('The RPC must report Ethereum Sepolia.');
  const wallet = createWalletClient({ account: owner, chain: sepolia, transport });

  async function confirmed(hash: Hex, title: string) {
    console.log(`${title} · ${EXPLORER}/tx/${hash}`);
    const receipt = await client.waitForTransactionReceipt({ hash, timeout: 140_000 });
    if (receipt.status !== 'success') throw new Error(`${title} reverted.`);
    return receipt;
  }

  if (!await client.getCode({ address: plan.resolver })) {
    if (!plan.to || !plan.data || !isAddressEqual(plan.to, factory) || BigInt(plan.value || '0') !== 0n) throw new Error('The resolver plan must deploy through the official Sepolia factory.');
    await confirmed(await wallet.sendTransaction({ to: plan.to, data: plan.data }), 'Deploy ENSv2 resolver');
    if (!await client.getCode({ address: plan.resolver })) throw new Error('The resolver factory did not deploy the predicted contract.');
  }

  const registrarContract = { address: registrar, abi: registerAbi } as const;
  if (await client.readContract({ ...registrarContract, functionName: 'isAvailable', args: [label] })) {
    const duration = 31_536_000n;
    const secret = toHex(randomBytes(32));
    const referrer = `0x${'0'.repeat(64)}` as Hex;
    const commitment = await client.readContract({ ...registrarContract, functionName: 'makeCommitment', args: [label, owner.address, secret, zeroAddress, plan.resolver, duration, referrer] });
    const committed = await confirmed(await wallet.writeContract({ ...registrarContract, functionName: 'commit', args: [commitment] }), 'Commit ENS name');
    const block = await client.getBlock({ blockNumber: committed.blockNumber });
    const [base, premium] = await client.readContract({ ...registrarContract, functionName: 'getRegisterPrice', args: [label, duration, paymentToken] });
    const cost = base + premium;
    const balance = await client.readContract({ address: paymentToken, abi: erc20Abi, functionName: 'balanceOf', args: [owner.address] });
    if (balance < cost) await confirmed(await wallet.writeContract({ address: paymentToken, abi: parseAbi(['function mint(address to, uint256 value)']), functionName: 'mint', args: [owner.address, cost - balance] }), 'Mint test registration funds');
    await confirmed(await wallet.writeContract({ address: paymentToken, abi: erc20Abi, functionName: 'approve', args: [registrar, cost] }), 'Approve ENS registration fee');
    for (let i = 0; i < 24; i++) {
      if ((await client.getBlock()).timestamp >= block.timestamp + 60n) break;
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    }
    await confirmed(await wallet.writeContract({ ...registrarContract, functionName: 'register', args: [label, owner.address, secret, zeroAddress, plan.resolver, duration, paymentToken, referrer] }), 'Register ENSv2 name');
  }

  const currentResolver = await client.getEnsResolver({ name });
  if (!isAddressEqual(currentResolver, plan.resolver)) throw new Error('The existing name uses a different resolver.');
  const dnsName = toHex(packetToBytes(name));
  const context = 'Runway Relay reserve agent. Checks a USDC payroll target, quotes a bounded WETH top-up, and broadcasts only after treasury owner approval.';
  const updates = [encodeFunctionData({ abi: resolverAbi, functionName: 'setAddress', args: [dnsName, 60n, published.broadcaster] }), encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [dnsName, 'agent-context', context] })];
  if (profile) updates.push(encodeFunctionData({ abi: resolverAbi, functionName: 'setText', args: [dnsName, 'agent-endpoint[web]', profile] }));
  await confirmed(await wallet.writeContract({ address: plan.resolver, abi: resolverAbi, functionName: 'multicall', args: [updates] }), 'Publish ENS agent records');
  const resolved = await client.getEnsAddress({ name });
  if (!resolved || !isAddressEqual(resolved, published.broadcaster)) throw new Error('The agent name did not resolve to the expected broadcaster.');
  console.log(`${name} resolves to ${resolved}`);
  const latest = JSON.parse(readFileSync(manifest, 'utf8'));
  writeFileSync(manifest, JSON.stringify({ ...latest, agentName: name }, null, 2) + '\n');
}

registerAgent().catch((error: unknown) => {
  const brief = error as { shortMessage?: string; message?: string };
  console.error((brief.shortMessage ?? brief.message ?? 'ENS registration failed.').split('\n')[0]);
  process.exitCode = 1;
});
