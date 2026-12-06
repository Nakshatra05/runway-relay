import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { assertInnerSuccess, GuardController, MetaTransactionSigner, readInnerOutcomes } from '@bloxchain/sdk';
import { createWalletClient, erc20Abi, hashTypedData, http, isAddressEqual, parseEventLogs, toFunctionSelector, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { deployment, sepoliaClient } from '../lib/chain';
import { createMarketRound, marketOperation } from '../lib/market';
import { bidTypedData, chainBid, MARKET_ABI, type MarketEvidence, type SignedOffer } from '../lib/market-types';
import { EXPLORER, USDC, WETH } from '../lib/treasury';

const path = 'deployments/fill-market.json';
const evidence = JSON.parse(readFileSync(path, 'utf8')) as MarketEvidence;

function account(name: string) {
  const key = process.env[name];
  if (!key || !/^0x[0-9a-f]{64}$/i.test(key)) throw new Error(`Configure ${name} in the local operator environment.`);
  return privateKeyToAccount(key as Hex);
}

function save() {
  writeFileSync(path, JSON.stringify(evidence, null, 2) + '\n');
}

async function main() {
  const { contract } = evidence;
  const { treasury, owner, broadcaster } = deployment;
  const ownerAccount = account('OWNER_PRIVATE_KEY');
  const relayAccount = account('BROADCASTER_PRIVATE_KEY');
  assert(contract && treasury && owner && broadcaster);
  assert(isAddressEqual(owner, ownerAccount.address) && isAddressEqual(broadcaster, relayAccount.address));
  const client = sepoliaClient();
  assert.equal(await client.getChainId(), sepolia.id);

  const transport = http(process.env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com');
  const ownerWallet = createWalletClient({ chain: sepolia, account: ownerAccount, transport });
  const relayWallet = createWalletClient({ chain: sepolia, account: relayAccount, transport });
  const signer = new MetaTransactionSigner(client, ownerWallet, treasury, sepolia);
  const guard = new GuardController(client, relayWallet, treasury, sepolia);

  async function newOffer() {
    const round = await createMarketRound('0.35', '0.00010');
    const offer = round.offers.find((candidate) => candidate.bid.nonce === round.winner);
    assert(offer && round.offers.length === 2 && round.identityCheck?.verdict === 'identity-mismatch');
    return { bid: offer.bid, signature: offer.signature };
  }

  function balance(token: Address, holder: Address) {
    return client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [holder] });
  }

  async function execute(offer: SignedOffer, valid: boolean) {
    const unsigned = await marketOperation(client, ownerWallet, treasury!, owner!, contract!, offer, 90n);
    const signed = await signer.signMetaTransactionWithWallet(unsigned);
    const transaction = await guard.requestAndApproveExecution(signed, { from: relayAccount.address, gas: 11_000_000n, simulationMode: valid ? 'strict' : 'skip' });
    console.log(`${valid ? 'Approved fill' : 'Rejected fill'} · ${EXPLORER}/tx/${transaction.hash}`);
    return client.waitForTransactionReceipt({ hash: transaction.hash, timeout: 180_000 });
  }

  if (!evidence.rejectedTransaction) {
    const offer = await newOffer();
    const altered = { ...offer, bid: { ...offer.bid, fee: (BigInt(offer.bid.fee) - 1n).toString() } };
    const before = await Promise.all([balance(USDC, treasury), balance(WETH, treasury), balance(WETH, offer.bid.solver as Address)]);
    const receipt = await execute(altered, false);
    assert.equal(receipt.status, 'success', 'Guard should record the inner adapter failure.');
    const failure = readInnerOutcomes(receipt, { address: treasury, abi: MARKET_ABI }).find((outcome) => outcome.statusName === 'FAILED');
    assert(failure, 'Guard should record the failed inner transaction.');
    assert(failure.result?.startsWith(toFunctionSelector('InvalidSolverSignature()')), 'Adapter should reject the changed signed bid.');
    const after = await Promise.all([balance(USDC, treasury), balance(WETH, treasury), balance(WETH, offer.bid.solver as Address)]);
    assert.deepEqual(after, before);
    evidence.rejectedTransaction = receipt.transactionHash;
    save();
    console.log('Rejected bid signature; treasury and solver token balances stayed unchanged.');
  }

  if (!evidence.allowedTransaction) {
    const offer = await newOffer();
    const bid = chainBid(offer.bid);
    const before = await Promise.all([balance(USDC, treasury), balance(WETH, treasury), balance(WETH, bid.solver)]);
    const digest = await client.readContract({ address: contract, abi: MARKET_ABI, functionName: 'bidHash', args: [bid] });
    assert.equal(digest, hashTypedData(bidTypedData(offer.bid, contract)));
    const receipt = await execute(offer, true);
    assertInnerSuccess(receipt, { address: treasury, abi: MARKET_ABI });
    const event = parseEventLogs({ abi: MARKET_ABI, eventName: 'BidFilled', logs: receipt.logs }).find((log) => isAddressEqual(log.address, contract));
    assert(event && event.args.amountOut === bid.amountOut && event.args.solverFee === bid.fee && event.args.bidHash === digest);
    assert(event.args.swapInput <= bid.maxSwapIn && isAddressEqual(event.args.solver, bid.solver));
    const after = await Promise.all([balance(USDC, treasury), balance(WETH, treasury), balance(WETH, bid.solver)]);
    assert.equal(after[0] - before[0], bid.amountOut);
    assert.equal(before[1] - after[1], event.args.swapInput + bid.fee);
    assert.equal(after[2] - before[2], bid.fee);
    assert(await client.readContract({ address: contract, abi: MARKET_ABI, functionName: 'settled', args: [digest] }));
    evidence.allowedTransaction = receipt.transactionHash;
    save();
    console.log('Verified exact USDC output, charged WETH input, solver payout, and consumed bid hash.');
  }
}

main().catch((error: unknown) => {
  const brief = error as { shortMessage?: string; message?: string };
  console.error((brief.shortMessage ?? brief.message ?? 'Market verification failed.').split('\n')[0]);
  process.exitCode = 1;
});
