import { readFileSync, writeFileSync } from 'node:fs';
import solc from 'solc';
import {
  assertInnerSuccess, assertNetworkIsOfficial, assertOwnedAccount, createBitmapFromActions, encodeAddFunctionToRole,
  encodeAddTargetToWhitelist, encodeRegisterFunction, EngineBlox, getBitValue, getOfficialAddress, GuardConfigActionType,
  GuardController, guardConfigBatchExecutionParams, GUARD_CONTROLLER_FUNCTION_SELECTORS, GUARD_CONTROLLER_OPERATION_TYPES,
  MetaTransactionSigner, resolveOfficialNetwork, RoleConfigActionType, roleConfigBatchExecutionParams, RuntimeRBAC,
  RUNTIME_RBAC_FUNCTION_SELECTORS, RUNTIME_RBAC_OPERATION_TYPES, TxAction, type OfficialAddressesFile,
} from '@bloxchain/sdk';
import official from '@bloxchain/contracts/official-deployed-addresses.json' with { type: 'json' };
import { createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, http, isAddressEqual, type Abi, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import publicTreasury from '../deployments/sepolia.json';
import { APPROVE_OPERATION, APPROVE_SELECTOR, HANDLER, unsignedOperation } from '../lib/governance';
import { MARKET_FUNCTION, MARKET_MAX_WETH, MARKET_OPERATION_NAME, MARKET_SELECTOR, type MarketEvidence } from '../lib/market-types';
import { EXPLORER, ROUTER, USDC, WETH, type Deployment } from '../lib/treasury';

const manifest = 'deployments/fill-market.json';
const state = JSON.parse(readFileSync(manifest, 'utf8')) as MarketEvidence & { guardTransaction?: Hex; roleTransaction?: Hex; allowanceTransaction?: Hex };
const treasuryDeployment = publicTreasury as Deployment;
const CONFIG_INNER_GAS = 12_000_000n;
const CONFIG_OUTER_GAS = 19_000_000n;

function signer(name: string) {
  const value = process.env[name];
  if (!value || !/^0x[0-9a-f]{64}$/i.test(value)) throw new Error(`Configure ${name} in the local operator environment.`);
  return privateKeyToAccount(value as Hex);
}

function save() {
  writeFileSync(manifest, JSON.stringify(state, null, 2) + '\n');
}

function compile() {
  const source = readFileSync('contracts/FillMarket.sol', 'utf8');
  const output = JSON.parse(solc.compile(JSON.stringify({
    language: 'Solidity', sources: { 'FillMarket.sol': { content: source } },
    settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: 'cancun', outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
  })));
  const errors = (output.errors ?? []).filter((item: { severity: string }) => item.severity === 'error');
  if (errors.length) throw new Error(errors.map((item: { formattedMessage: string }) => item.formattedMessage).join('\n'));
  const contract = output.contracts['FillMarket.sol'].FillMarket;
  return { abi: contract.abi as Abi, bytecode: `0x${contract.evm.bytecode.object}` as Hex };
}

async function main() {
  const owner = signer('OWNER_PRIVATE_KEY');
  const relay = signer('BROADCASTER_PRIVATE_KEY');
  const treasury = treasuryDeployment.treasury;
  const scout = state.agents[0]?.address;
  const anchor = state.agents[1]?.address;
  if (!treasury || !scout || !anchor || !treasuryDeployment.broadcaster || !isAddressEqual(relay.address, treasuryDeployment.broadcaster)) throw new Error('Publish solver identities and configure the governed account first.');
  const transport = http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com', { timeout: 15_000 });
  const client = createPublicClient({ chain: sepolia, transport });
  if (await client.getChainId() !== sepolia.id) throw new Error('Use a Sepolia RPC.');
  await assertOwnedAccount(client, treasury, owner.address);
  const [resolvedScout, resolvedAnchor] = await Promise.all(state.agents.map(({ name }) => client.getEnsAddress({ name })));
  if (!resolvedScout || !resolvedAnchor || !isAddressEqual(scout, resolvedScout) || !isAddressEqual(anchor, resolvedAnchor)) throw new Error('ENS solver records do not match the deployment manifest.');

  const ownerWallet = createWalletClient({ chain: sepolia, account: owner, transport });
  const relayWallet = createWalletClient({ chain: sepolia, account: relay, transport });
  const guard = new GuardController(client, relayWallet, treasury, sepolia);
  const roles = new RuntimeRBAC(client, relayWallet, treasury, sepolia);
  const signerClient = new MetaTransactionSigner(client, ownerWallet, treasury, sepolia);
  const network = resolveOfficialNetwork(official as OfficialAddressesFile, sepolia.id);
  assertNetworkIsOfficial(network);

  async function receipt(hash: Hex, label: string) {
    console.log(`${label} · ${EXPLORER}/tx/${hash}`);
    const result = await client.waitForTransactionReceipt({ hash, timeout: 180_000 });
    if (result.status !== 'success') throw new Error(`${label} reverted.`);
    return result;
  }

  if (!state.contract) {
    const { abi, bytecode } = compile();
    const hash = await ownerWallet.deployContract({ abi, bytecode, args: [treasury, scout, anchor, WETH, USDC, ROUTER] });
    const deployed = await receipt(hash, 'Deploy Fill Market');
    if (!deployed.contractAddress) throw new Error('Contract deployment did not return an address.');
    state.contract = deployed.contractAddress;
    state.contractTransaction = hash;
    save();
  }
  const market = state.contract;
  if (!await client.getCode({ address: market })) throw new Error('Market contract code is unavailable.');
  console.log(`${EXPLORER}/address/${market}`);

  async function sign(handler: Hex, operation: Hex, target: Address, selector: Hex, args: Hex, gas: bigint) {
    const unsigned = await unsignedOperation({ client, wallet: ownerWallet, treasury: treasury!, owner: owner.address, handler, operation, target, selector, args, gas, ttl: 900n });
    return signerClient.signMetaTransactionWithWallet(unsigned);
  }

  const actions = [TxAction.SIGN_META_REQUEST_AND_APPROVE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE];
  if (!state.guardTransaction) {
    const definitions = getOfficialAddress(network, 'GuardControllerDefinitions');
    const config = guardConfigBatchExecutionParams(client, definitions, [
      { actionType: GuardConfigActionType.REGISTER_FUNCTION, data: encodeRegisterFunction(client, definitions, MARKET_FUNCTION, MARKET_OPERATION_NAME, actions) },
      { actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(client, definitions, MARKET_SELECTOR, market) },
    ]);
    const signed = await sign(GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_META_SELECTOR, GUARD_CONTROLLER_OPERATION_TYPES.CONTROLLER_CONFIG_BATCH, treasury, GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR, config, CONFIG_INNER_GAS);
    const sent = await guard.guardConfigBatchRequestAndApprove(signed, { from: relay.address, gas: CONFIG_OUTER_GAS });
    assertInnerSuccess(await receipt(sent.hash, 'Allowlist the Fill Market settlement'), { address: treasury });
    state.guardTransaction = sent.hash;
    save();
  }

  if (!state.roleTransaction) {
    const definitions = getOfficialAddress(network, 'RuntimeRBACDefinitions');
    const grants = roleConfigBatchExecutionParams(client, definitions, [EngineBlox.OWNER_ROLE, EngineBlox.BROADCASTER_ROLE].map((role, i) => ({
      actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
      data: encodeAddFunctionToRole(client, definitions, role, {
        functionSelector: MARKET_SELECTOR, grantedActionsBitmap: getBitValue(createBitmapFromActions([actions[i]])), handlerForSelectors: [MARKET_SELECTOR],
      }),
    })));
    const signed = await sign(RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_META_SELECTOR, RUNTIME_RBAC_OPERATION_TYPES.ROLE_CONFIG_BATCH, treasury, RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR, grants, CONFIG_INNER_GAS);
    const sent = await roles.roleConfigBatchRequestAndApprove(signed, { from: relay.address, gas: CONFIG_OUTER_GAS });
    assertInnerSuccess(await receipt(sent.hash, 'Grant signer and broadcaster permissions'), { address: treasury });
    state.roleTransaction = sent.hash;
    save();
  }

  if (!state.allowanceTransaction) {
    const calldata = encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [market, MARKET_MAX_WETH] });
    const signed = await sign(HANDLER, APPROVE_OPERATION, WETH, APPROVE_SELECTOR, `0x${calldata.slice(10)}`, 1_500_000n);
    const sent = await guard.requestAndApproveExecution(signed, { from: relay.address, gas: 7_000_000n });
    assertInnerSuccess(await receipt(sent.hash, 'Approve a bounded market allowance'), { address: treasury });
    state.allowanceTransaction = sent.hash;
    save();
  }
}

main().catch((error: unknown) => {
  const brief = error as { shortMessage?: string; message?: string };
  console.error((brief.shortMessage ?? brief.message ?? 'Market deployment failed.').split('\n')[0]);
  process.exitCode = 1;
});
