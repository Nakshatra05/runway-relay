import { createHmac, timingSafeEqual } from 'node:crypto';
import { buildMetaTxTypedData, GuardController, resolveProtocolVersion, type MetaTransaction } from '@bloxchain/sdk';
import { guardControllerAbi } from '@bloxchain/sdk/abi';
import { createWalletClient, erc20Abi, http, isAddressEqual, parseEventLogs, parseUnits, type Hash, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { deployment, readTreasury, sepoliaClient } from './chain';
import { market, marketOperation, verifyMarketOffer } from './market';
import { chainBid, MARKET_ABI, type FillStatus, type SignedOffer } from './market-types';
import { swapOperation } from './governance';
import { ROUTER, USDC, WETH } from './treasury';

const SECONDS_TO_SIGN = 120n;
const MAX_RELAY_SPEND = parseUnits('0.02', 18);
const MAX_USDC_OUTPUT = parseUnits('1000', 6);

export class RelayError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

function relayConfig() {
  const key = process.env.SEPOLIA_RELAY_PRIVATE_KEY;
  const secret = process.env.RELAY_REQUEST_SECRET;
  const { treasury, owner, broadcaster } = deployment;
  if (!key || !/^0x[0-9a-f]{64}$/i.test(key) || !secret || secret.length < 32 || !treasury || !owner || !broadcaster) {
    throw new RelayError('The Sepolia broadcaster is unavailable. You can still run reserve checks or use Practice mode.', 503);
  }
  const relay = privateKeyToAccount(key as Hex);
  if (!isAddressEqual(relay.address, broadcaster)) throw new RelayError('The configured broadcaster does not match the treasury role.', 503);
  return { relay, secret, treasury, owner };
}

const json = (value: unknown) => JSON.stringify(value, (_key, item: unknown) => typeof item === 'bigint' ? item.toString() : item);
const tag = (payload: string, secret: string) => createHmac('sha256', secret).update('runway-relay:approval:v1:').update(payload).digest();

function seal(unsigned: MetaTransaction, expectedUSDC: bigint, secret: string) {
  const packet = json({ unsigned, expectedUSDC });
  return `${Buffer.from(packet).toString('base64url')}.${tag(packet, secret).toString('hex')}`;
}

function unseal(encoded: string, secret: string) {
  const [encodedPacket, provided] = encoded.split('.');
  if (!encodedPacket || !provided || !/^[0-9a-f]{64}$/.test(provided)) throw new RelayError('Approval packet is invalid.', 400);
  const packet = Buffer.from(encodedPacket, 'base64url').toString('utf-8');
  if (!timingSafeEqual(tag(packet, secret), Buffer.from(provided, 'hex'))) throw new RelayError('Approval packet is invalid.', 400);
  const integerKeys = new Set(['expectedUSDC', 'txId', 'releaseTime', 'value', 'gasLimit', 'nativeTokenAmount', 'erc20TokenAmount', 'chainId', 'nonce', 'deadline', 'maxGasPrice']);
  return JSON.parse(packet, (key, value) => integerKeys.has(key) ? BigInt(value) : value) as { unsigned: MetaTransaction; expectedUSDC: bigint };
}

export async function prepareApproval(amountOut: string, maxIn: string, target: string, expiresAt: number) {
  if (expiresAt <= Date.now() || expiresAt > Date.now() + 180_000) throw new RelayError('This quote expired. Run a new reserve check.', 409);
  const { treasury, owner, secret } = relayConfig();
  const amount = parseUnits(amountOut, 6);
  const cap = parseUnits(maxIn, 18);
  if (amount <= 0n || amount > MAX_USDC_OUTPUT || cap <= 0n || cap > MAX_RELAY_SPEND) {
    throw new RelayError('This quote exceeds the hosted treasury’s transaction limits.', 400);
  }
  const client = sepoliaClient();
  const [snapshot, allowance] = await Promise.all([
    readTreasury(treasury),
    client.readContract({ address: WETH, abi: erc20Abi, functionName: 'allowance', args: [treasury, ROUTER] }),
  ]);
  if (parseUnits(snapshot.usdc, 6) + amount !== parseUnits(target, 6)) throw new RelayError('The reserve changed. Run a fresh check before approving.', 409);
  if (parseUnits(snapshot.weth, 18) < cap) throw new RelayError('The treasury no longer holds enough WETH to cover the signed limit.', 409);
  if (allowance < cap) throw new RelayError('The treasury’s router allowance is below the signed limit.', 409);
  const wallet = createWalletClient({ account: owner, chain: sepolia, transport: http() });
  const secondsRemaining = BigInt(Math.floor((expiresAt - Date.now()) / 1_000));
  if (secondsRemaining <= 0n) throw new RelayError('This quote expired. Run a new reserve check.', 409);
  const unsigned = await swapOperation(client, wallet, treasury, owner, amount, cap, secondsRemaining < SECONDS_TO_SIGN ? secondsRemaining : SECONDS_TO_SIGN);
  const version = await resolveProtocolVersion(client, treasury);
  const typedData = buildMetaTxTypedData(unsigned, treasury, sepolia.id, version);
  return { owner, packet: seal(unsigned, amount, secret), typedData: json(typedData) };
}

export async function prepareMarketApproval(offer: SignedOffer) {
  const { treasury, owner, secret } = relayConfig();
  const contract = market.contract;
  if (!contract) throw new RelayError('Sepolia settlement is unavailable.', 503);
  await verifyMarketOffer(offer, treasury, contract);

  const bid = chainBid(offer.bid);
  const cap = bid.maxSwapIn + bid.fee;
  const client = sepoliaClient();
  const [balance, allowance, digest] = await Promise.all([
    client.readContract({ address: WETH, abi: erc20Abi, functionName: 'balanceOf', args: [treasury] }),
    client.readContract({ address: WETH, abi: erc20Abi, functionName: 'allowance', args: [treasury, contract] }),
    client.readContract({ address: contract, abi: MARKET_ABI, functionName: 'bidHash', args: [bid] }),
  ]);
  const used = await client.readContract({ address: contract, abi: MARKET_ABI, functionName: 'settled', args: [digest] });
  if (used) throw new RelayError('This bid is already filled. Open a fresh round.', 409);
  if (balance < cap) throw new RelayError('This treasury holds less WETH than the bid’s all-in cap.', 409);
  if (allowance < cap) throw new RelayError('The treasury’s fill allowance is below the bid’s all-in cap.', 409);
  const secondsRemaining = bid.expiresAt - BigInt(Math.floor(Date.now() / 1_000));
  if (secondsRemaining <= 5n) throw new RelayError('This bid expired. Open a fresh round.', 409);
  const wallet = createWalletClient({ account: owner, chain: sepolia, transport: http() });
  const ttl = secondsRemaining < SECONDS_TO_SIGN ? secondsRemaining : SECONDS_TO_SIGN;
  const [unsigned, version] = await Promise.all([
    marketOperation(client, wallet, treasury, owner, contract, offer, ttl),
    resolveProtocolVersion(client, treasury),
  ]);
  return { owner, packet: seal(unsigned, bid.amountOut, secret), typedData: json(buildMetaTxTypedData(unsigned, treasury, sepolia.id, version)) };
}

export async function broadcastApproval(packet: string, signature: Hex) {
  const { treasury, owner, relay, secret } = relayConfig();
  const { unsigned, expectedUSDC } = unseal(packet, secret);
  if (unsigned.params.deadline <= BigInt(Math.floor(Date.now() / 1_000))) throw new RelayError('The signature expired. Run a fresh reserve check.', 409);
  if (!isAddressEqual(unsigned.params.signer, owner) || !isAddressEqual(unsigned.params.handlerContract, treasury)) throw new RelayError('Approval does not belong to this treasury.', 400);
  const client = sepoliaClient();
  const signed = { ...unsigned, signature };

  try {
    await client.simulateContract({ account: relay.address, address: treasury, abi: guardControllerAbi, functionName: 'requestAndApproveExecution', args: [signed], blockTag: 'pending' });
  } catch {
    throw new RelayError('The account rejected this approval. Check the signer, expiry, and current quote before retrying.', 409);
  }

  const wallet = createWalletClient({ account: relay, chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com', { timeout: 8_000, retryCount: 0 }) });
  const guard = new GuardController(client, wallet, treasury, sepolia);
  const marketTarget = market.contract && isAddressEqual(unsigned.txRecord.params.target, market.contract);
  const transaction = await guard.requestAndApproveExecution(signed, { from: relay.address, gas: marketTarget ? 11_000_000n : 7_000_000n });
  return { hash: transaction.hash, expectedUSDC: expectedUSDC.toString() };
}

export async function settlementStatus(hash: Hash, expectedUSDC: bigint): Promise<FillStatus> {
  const { treasury, broadcaster } = deployment;
  if (!treasury || !broadcaster) throw new RelayError('Treasury is unavailable.', 503);
  const client = sepoliaClient();
  try {
    const receipt = await client.getTransactionReceipt({ hash });
    if (!receipt.to || !isAddressEqual(receipt.to, treasury) || !isAddressEqual(receipt.from, broadcaster)) {
      throw new RelayError('Transaction does not belong to this treasury.', 404);
    }
    if (receipt.status === 'reverted') return { status: 'reverted' } as const;
    const transfers = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs });
    const output = transfers.filter((event) => isAddressEqual(event.address, USDC) && isAddressEqual(event.args.to, treasury))
      .reduce((sum, event) => sum + event.args.value, 0n);
    if (output !== expectedUSDC) return { status: 'failed' };
    const fill = parseEventLogs({ abi: MARKET_ABI, eventName: 'BidFilled', logs: receipt.logs })
      .find((event) => market.contract && isAddressEqual(event.address, market.contract) && isAddressEqual(event.args.treasury, treasury) && event.args.amountOut === output);
    if (!fill) return { status: 'settled' };
    const { bidHash, solver, swapInput, solverFee, poolFee } = fill.args;
    return { status: 'settled', fill: { bidHash, solver, swapInput: swapInput.toString(), solverFee: solverFee.toString(), poolFee } };
  } catch (error) {
    if (error instanceof RelayError) throw error;
    if (error instanceof Error && error.name === 'TransactionReceiptNotFoundError') return { status: 'pending' } as const;
    throw error;
  }
}
