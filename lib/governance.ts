import { GuardController, GUARD_CONTROLLER_FUNCTION_SELECTORS, TxAction } from '@bloxchain/sdk';
import { encodeFunctionData, keccak256, parseAbi, toFunctionSelector, toHex, type Address, type Hex, type PublicClient, type WalletClient } from 'viem';
import { sepolia } from 'viem/chains';
import { POOL_FEE, ROUTER, USDC, WETH } from './treasury';

export const SWAP_SIGNATURE = 'exactOutputSingle((address,address,uint24,address,uint256,uint256,uint160))';
export const SWAP_OPERATION_NAME = 'RELAY_SWAP_EXACT_OUTPUT';
export const SWAP_OPERATION = keccak256(toHex(SWAP_OPERATION_NAME));
export const SWAP_SELECTOR = toFunctionSelector(SWAP_SIGNATURE);
export const APPROVE_SIGNATURE = 'approve(address,uint256)';
export const APPROVE_OPERATION_NAME = 'RELAY_APPROVE_WETH';
export const APPROVE_OPERATION = keccak256(toHex(APPROVE_OPERATION_NAME));
export const APPROVE_SELECTOR = toFunctionSelector(APPROVE_SIGNATURE);
export const HANDLER = GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR;
export const SWAP_GAS = 2_500_000n;

const swapAbi = parseAbi(['function exactOutputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountOut, uint256 amountInMaximum, uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountIn)']);

export function swapArguments(treasury: Address, amountOut: bigint, amountInMaximum: bigint): Hex {
  const call = encodeFunctionData({
    abi: swapAbi, functionName: 'exactOutputSingle',
    args: [{ tokenIn: WETH, tokenOut: USDC, fee: POOL_FEE, recipient: treasury, amountOut, amountInMaximum, sqrtPriceLimitX96: 0n }],
  });
  return `0x${call.slice(10)}`;
}

export async function unsignedOperation({ client, wallet, treasury, owner, handler, operation, target, selector, args, gas, ttl }: {
  client: PublicClient;
  wallet: WalletClient;
  treasury: Address;
  owner: Address;
  handler: Hex;
  operation: Hex;
  target: Address;
  selector: Hex;
  args: Hex;
  gas: bigint;
  ttl: bigint;
}) {
  const reader = new GuardController(client, wallet, treasury, sepolia);
  const params = await reader.createMetaTxParams(treasury, handler, TxAction.SIGN_META_REQUEST_AND_APPROVE, ttl, 0n, owner);
  return reader.generateUnsignedMetaTransactionForNew(owner, target, 0n, gas, operation, selector, args, params);
}

export function swapOperation(client: PublicClient, wallet: WalletClient, treasury: Address, owner: Address, amountOut: bigint, maxIn: bigint, ttl = 120n) {
  return unsignedOperation({ client, wallet, treasury, owner, handler: HANDLER, operation: SWAP_OPERATION, target: ROUTER, selector: SWAP_SELECTOR, args: swapArguments(treasury, amountOut, maxIn), gas: SWAP_GAS, ttl });
}
