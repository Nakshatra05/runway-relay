import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, formatEther, http, isAddressEqual, parseAbi, parseEther, parseUnits, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import {
  assertInnerSuccess, assertNetworkIsOfficial, assertOwnedAccount, BasicFactory, basicFactorySendGasLimit,
  createBitmapFromActions, encodeAddFunctionToRole, encodeAddTargetToWhitelist, encodeRegisterFunction,
  EngineBlox, getBitValue, getOfficialAddress, getOfficialBasicMint, GuardConfigActionType,
  GuardController, guardConfigBatchExecutionParams, GUARD_CONTROLLER_FUNCTION_SELECTORS, GUARD_CONTROLLER_OPERATION_TYPES,
  MetaTransactionSigner, resolveOfficialNetwork, RoleConfigActionType, roleConfigBatchExecutionParams,
  RuntimeRBAC, RUNTIME_RBAC_FUNCTION_SELECTORS, RUNTIME_RBAC_OPERATION_TYPES, TxAction, type OfficialAddressesFile,
} from '@bloxchain/sdk';
import official from '@bloxchain/contracts/official-deployed-addresses.json' with { type: 'json' };
import { APPROVE_OPERATION, APPROVE_OPERATION_NAME, APPROVE_SELECTOR, APPROVE_SIGNATURE, HANDLER, swapOperation, SWAP_OPERATION_NAME, SWAP_SELECTOR, SWAP_SIGNATURE, unsignedOperation } from '../lib/governance';
import { EXPLORER, POOL_FEE, QUOTER, ROUTER, USDC, WETH, inputCeiling, type Deployment } from '../lib/treasury';

const transport = http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com', { timeout: 15_000 });
const client = createPublicClient({ chain: sepolia, transport });
const statePath = process.env.RELAY_DEPLOYMENT_FILE || 'deployments/sepolia.json';
const state = (existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf-8')) : {}) as Deployment & { guardConfig?: Hex; roleConfig?: Hex; wethApproval?: Hex };
const CONFIG_INNER_GAS = 12_000_000n;
const CONFIG_OUTER_GAS = 19_000_000n;
const EXECUTION_GAS = 7_000_000n;

function signer(name: string) {
  const key = process.env[name];
  if (!key || !/^0x[0-9a-f]{64}$/i.test(key)) throw new Error(`Set ${name} to a fresh Sepolia private key.`);
  return privateKeyToAccount(key as Hex);
}

function save() { writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n'); }

async function confirmed(hash: Hex, title: string) {
  console.log(`${title} · ${EXPLORER}/tx/${hash}`);
  const receipt = await client.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (receipt.status !== 'success') throw new Error(`${title} reverted.`);
  return receipt;
}

async function deploy() {
  const owner = signer('OWNER_PRIVATE_KEY');
  const broadcaster = signer('BROADCASTER_PRIVATE_KEY');
  const recovery = signer('RECOVERY_PRIVATE_KEY');
  if (new Set([owner.address, broadcaster.address, recovery.address]).size !== 3) throw new Error('Configure three distinct accounts.');
  if (await client.getChainId() !== sepolia.id) throw new Error('The RPC must report Ethereum Sepolia.');
  const [ownerBalance, broadcasterBalance] = await Promise.all([owner, broadcaster].map((wallet) => client.getBalance({ address: wallet.address })));
  console.log(`Owner gas ${formatEther(ownerBalance)} ETH · Broadcaster gas ${formatEther(broadcasterBalance)} ETH`);
  if (ownerBalance < parseEther('0.003') || broadcasterBalance < parseEther('0.0001')) throw new Error('Fund the owner and broadcaster on Sepolia before deployment.');

  const ownerWallet = createWalletClient({ account: owner, chain: sepolia, transport });
  const broadcasterWallet = createWalletClient({ account: broadcaster, chain: sepolia, transport });
  const network = resolveOfficialNetwork(official as OfficialAddressesFile, sepolia.id);
  assertNetworkIsOfficial(network);

  if (!state.treasury) {
    const { factory } = getOfficialBasicMint(network);
    const minter = new BasicFactory(client, ownerWallet, factory, sepolia, basicFactorySendGasLimit(network));
    const mint = await minter.cloneBlox({ initialOwner: owner.address, broadcaster: broadcaster.address, recovery: recovery.address, timeLockPeriodSec: 86_400n }, { from: owner.address });
    const receipt = await confirmed(mint.hash, 'Mint governed treasury');
    const treasury = minter.cloneAddressFromReceipt(receipt);
    if (!treasury) throw new Error('The mint receipt did not identify the treasury.');
    Object.assign(state, { treasury, owner: owner.address, broadcaster: broadcaster.address, setupTransaction: mint.hash });
    save();
  }

  if (!state.treasury || !state.owner || !state.broadcaster) throw new Error('Treasury metadata is incomplete.');
  const treasury = state.treasury;
  if (!isAddressEqual(state.owner, owner.address) || !isAddressEqual(state.broadcaster, broadcaster.address)) throw new Error('Operator roles do not match this deployment.');
  await assertOwnedAccount(client, treasury, owner.address);
  console.log(`Treasury · ${EXPLORER}/address/${treasury}`);

  const sign = new MetaTransactionSigner(client, ownerWallet, treasury, sepolia);
  const guard = new GuardController(client, broadcasterWallet, treasury, sepolia);
  const roles = new RuntimeRBAC(client, broadcasterWallet, treasury, sepolia);
  const operations = [
    { signature: SWAP_SIGNATURE, selector: SWAP_SELECTOR, name: SWAP_OPERATION_NAME, target: ROUTER },
    { signature: APPROVE_SIGNATURE, selector: APPROVE_SELECTOR, name: APPROVE_OPERATION_NAME, target: WETH },
  ] as const;
  const actions = [TxAction.SIGN_META_REQUEST_AND_APPROVE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE];

  async function makeApproval(handler: Hex, operation: Hex, target: Address, selector: Hex, args: Hex, gas: bigint) {
    const unsigned = await unsignedOperation({ client, wallet: ownerWallet, treasury, owner: owner.address, handler, operation, target, selector, args, gas, ttl: 900n });
    return sign.signMetaTransactionWithWallet(unsigned);
  }

  if (!state.guardConfig) {
    const definitions = getOfficialAddress(network, 'GuardControllerDefinitions');
    const changes = operations.flatMap(({ signature, selector, name, target }) => [
      { actionType: GuardConfigActionType.REGISTER_FUNCTION, data: encodeRegisterFunction(client, definitions, signature, name, actions) },
      { actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: encodeAddTargetToWhitelist(client, definitions, selector, target) },
    ]);
    const signed = await makeApproval(GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_META_SELECTOR, GUARD_CONTROLLER_OPERATION_TYPES.CONTROLLER_CONFIG_BATCH, treasury, GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR, guardConfigBatchExecutionParams(client, definitions, changes), CONFIG_INNER_GAS);
    const sent = await guard.guardConfigBatchRequestAndApprove(signed, { from: broadcaster.address, gas: CONFIG_OUTER_GAS });
    assertInnerSuccess(await confirmed(sent.hash, 'Register approved contracts and selectors'), { address: treasury });
    state.guardConfig = sent.hash;
    save();
  }

  if (!state.roleConfig) {
    const definitions = getOfficialAddress(network, 'RuntimeRBACDefinitions');
    const changes = operations.flatMap(({ selector }) => [EngineBlox.OWNER_ROLE, EngineBlox.BROADCASTER_ROLE].map((role, index) => ({
      actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
      data: encodeAddFunctionToRole(client, definitions, role, { functionSelector: selector, grantedActionsBitmap: getBitValue(createBitmapFromActions([actions[index]])), handlerForSelectors: [selector] }),
    })));
    const signed = await makeApproval(RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_META_SELECTOR, RUNTIME_RBAC_OPERATION_TYPES.ROLE_CONFIG_BATCH, treasury, RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR, roleConfigBatchExecutionParams(client, definitions, changes), CONFIG_INNER_GAS);
    const sent = await roles.roleConfigBatchRequestAndApprove(signed, { from: broadcaster.address, gas: CONFIG_OUTER_GAS });
    assertInnerSuccess(await confirmed(sent.hash, 'Apply owner and broadcaster permissions'), { address: treasury });
    state.roleConfig = sent.hash;
    save();
  }

  const seed = parseEther('0.002');
  const existingWeth = await client.readContract({ address: WETH, abi: erc20Abi, functionName: 'balanceOf', args: [treasury] });
  if (!state.allowedTransaction && existingWeth < seed) {
    const amount = seed - existingWeth;
    const ownedWeth = await client.readContract({ address: WETH, abi: erc20Abi, functionName: 'balanceOf', args: [owner.address] });
    if (ownedWeth < amount) await confirmed(await ownerWallet.writeContract({ address: WETH, abi: parseAbi(['function deposit() payable']), functionName: 'deposit', value: amount - ownedWeth }), 'Wrap test ETH');
    await confirmed(await ownerWallet.writeContract({ address: WETH, abi: erc20Abi, functionName: 'transfer', args: [treasury, amount] }), 'Fund treasury with test WETH');
  }

  if (!state.wethApproval) {
    const calldata = encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [ROUTER, seed] });
    const signed = await makeApproval(HANDLER, APPROVE_OPERATION, WETH, APPROVE_SELECTOR, `0x${calldata.slice(10)}`, 1_500_000n);
    const sent = await guard.requestAndApproveExecution(signed, { from: broadcaster.address, gas: EXECUTION_GAS });
    assertInnerSuccess(await confirmed(sent.hash, 'Set bounded WETH allowance'), { address: treasury });
    const allowance = await client.readContract({ address: WETH, abi: erc20Abi, functionName: 'allowance', args: [treasury, ROUTER] });
    if (allowance !== seed) throw new Error('Allowance did not match the signed bounded amount.');
    state.wethApproval = sent.hash;
    save();
  }

  if (state.allowedTransaction && state.rejectedTransaction) return;
  const amountOut = parseUnits('0.25', 6);
  const quoteAbi = parseAbi(['function quoteExactOutputSingle((address tokenIn,address tokenOut,uint256 amount,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountIn,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)']);
  const { result } = await client.simulateContract({ address: QUOTER, abi: quoteAbi, functionName: 'quoteExactOutputSingle', args: [{ tokenIn: WETH, tokenOut: USDC, amount: amountOut, fee: POOL_FEE, sqrtPriceLimitX96: 0n }] });
  const maxIn = inputCeiling(result[0], 75n);
  if (maxIn > seed / 2n) throw new Error('The route needs too much WETH to verify safely.');
  const unsigned = await swapOperation(client, ownerWallet, treasury, owner.address, amountOut, maxIn, 600n);

  if (!state.rejectedTransaction) {
    const invalidSignature = await broadcaster.sign({ hash: unsigned.message });
    const invalid = { ...unsigned, signature: invalidSignature };
    const rejected = await guard.requestAndApproveExecution(invalid, { from: broadcaster.address, gas: EXECUTION_GAS, simulationMode: 'skip' });
    const receipt = await rejected.wait();
    if (receipt.status !== 'reverted') throw new Error('Unauthorized attempt did not revert.');
    state.rejectedTransaction = rejected.hash;
    save();
    console.log(`Unauthorized signature rejected · ${EXPLORER}/tx/${rejected.hash}`);
  }

  if (!state.allowedTransaction) {
    const before = await client.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [treasury] });
    const signed = await sign.signMetaTransactionWithWallet(unsigned);
    const allowed = await guard.requestAndApproveExecution(signed, { from: broadcaster.address, gas: EXECUTION_GAS });
    assertInnerSuccess(await confirmed(allowed.hash, 'Settle authorized Uniswap swap'), { address: treasury });
    const after = await client.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [treasury] });
    if (after - before !== amountOut) throw new Error('The reserve did not receive the expected USDC.');
    state.allowedTransaction = allowed.hash;
    save();
  }
}

deploy().catch((error: unknown) => {
  const brief = error as { shortMessage?: string; message?: string };
  console.error((brief.shortMessage ?? brief.message ?? 'Deployment failed.').split('\n')[0]);
  process.exitCode = 1;
});
