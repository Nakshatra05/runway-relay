'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Anchor, ArrowRight, ArrowUpRight, CheckCircle2, CircleAlert, Clock, Fingerprint, Gavel, ReceiptText, ScanLine, ShieldCheck, Sparkles } from 'lucide-react';
import { formatUnits } from 'viem';
import { wethText, type FillStatus, type MarketEvidence, type MarketOffer, type MarketRound } from '@/lib/market-types';
import { EXPLORER, shortAddress, type Deployment } from '@/lib/treasury';
import { ApprovalActions, type PendingApproval } from './live-approval';

const pendingKey = 'runway-relay:fill:v1';
const strategies = {
  cost: { Icon: ScanLine, description: 'Finds the lower-cost route across low-fee pools.' },
  depth: { Icon: Anchor, description: 'Favors the route with lower modeled price impact as order size grows.' },
};
const verdicts = {
  verified: { label: 'ENS verified', style: 'pill-green' },
  'identity-mismatch': { label: 'Identity mismatch', style: 'pill-red' },
  'over-budget': { label: 'Over budget', style: 'pill-yellow' },
};

function BidCard({ offer, winner }: { offer: MarketOffer; winner: boolean }) {
  const { Icon, description } = strategies[offer.agent.strategy];
  const verdict = verdicts[offer.verdict];
  return <article className={`market-bid paper${winner ? ' market-bid-winner' : ''}`} aria-label={`${offer.agent.label} bid`}>
    <div className="market-bid-head"><span className="mini-icon"><Icon size={21} /></span><div><h3>{offer.agent.label}</h3>
      <a href={`/api/agent/resolve?name=${encodeURIComponent(offer.agent.name)}`} target="_blank" rel="noreferrer">{offer.agent.name}<ArrowUpRight size={12} /></a></div>
      <span className={`pill ${verdict.style}`}>{verdict.label}</span>
    </div>
    <p>{description}</p>
    <div className="market-price"><span>Maximum total</span><strong>{wethText(offer.totalLimit)} <small>WETH</small></strong></div>
    <dl className="market-stats">
      <div><dt>Live swap quote</dt><dd>{wethText(offer.amountIn)} WETH</dd></div>
      <div><dt>Agent fee</dt><dd>{wethText(offer.bid.fee)} WETH</dd></div>
      <div><dt>Uniswap pool fee</dt><dd>{offer.bid.poolFee / 10_000}%</dd></div>
      <div><dt title="Estimated increase in unit cost at 32× requested size, based on smaller live quotes">Modeled impact (32×)</dt><dd>{offer.impactBps} bps</dd></div>
    </dl>
    <div className="market-bid-foot"><Fingerprint size={15} /><code>{shortAddress(offer.bid.solver)}</code>{winner && <span><Sparkles size={14} /> Best verified bid</span>}</div>
  </article>;
}

export function FillMarket({ deployment, evidence }: { deployment: Deployment; evidence: MarketEvidence }) {
  const [round, setRound] = useState<MarketRound | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showCheck, setShowCheck] = useState(false);
  const [expired, setExpired] = useState(false);
  const [pending, setPending] = useState<PendingApproval | null>(null);
  const [result, setResult] = useState<FillStatus | null>(null);
  const [receiptError, setReceiptError] = useState(false);
  const [retry, setRetry] = useState(0);
  const winner = round?.offers.find((offer) => offer.bid.nonce === round.winner);
  const runnerUp = round?.offers.find((offer) => offer.bid.nonce !== round.winner && offer.verdict === 'verified');
  const savingsBps = winner && runnerUp ? (BigInt(runnerUp.totalLimit) - BigInt(winner.totalLimit)) * 10_000n / BigInt(runnerUp.totalLimit) : 0n;
  const waiting = pending !== null && (!result || result.status === 'pending');

  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        const value = JSON.parse(sessionStorage.getItem(pendingKey) || 'null') as PendingApproval | null;
        if (value && /^0x[0-9a-f]{64}$/i.test(value.hash) && /^\d{1,12}$/.test(value.expectedUSDC)) {
          setPending((current) => current ?? value);
        }
      } catch { /* Keep the market usable when session storage is unavailable. */ }
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (!winner) return;
    const id = window.setTimeout(() => setExpired(true), Math.max(0, Number(winner.bid.expiresAt) * 1_000 - Date.now()));
    return () => window.clearTimeout(id);
  }, [winner]);

  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    let attempts = 0;
    let timer: number;
    async function readStatus(approval: PendingApproval) {
      try {
        const response = await fetch(`/api/relay?hash=${approval.hash}&amount=${approval.expectedUSDC}`, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error('Receipt unavailable.');
        const status = await response.json() as FillStatus;
        if (controller.signal.aborted) return;
        setReceiptError(false);
        setResult(status);
        if (status.status !== 'pending') return;
      } catch {
        if (controller.signal.aborted) return;
        setReceiptError(true);
      }
      if (++attempts < 30) timer = window.setTimeout(() => { void readStatus(approval); }, 4_000);
      else setReceiptError(true);
    }
    timer = window.setTimeout(() => { void readStatus(pending); }, 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [pending, retry]);

  async function requestBids(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams({ amount: String(form.get('amount') ?? ''), cap: String(form.get('cap') ?? '') });
    setLoading(true);
    setRound(null);
    setError('');
    setShowCheck(false);
    setExpired(false);
    try {
      const response = await fetch(`/api/market/round?${params}`, { signal: AbortSignal.timeout(30_000), cache: 'no-store' });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error || 'The market could not open this round.');
      setRound(value as MarketRound);
    } catch (cause) {
      setError(cause instanceof Error && cause.name !== 'TimeoutError' ? cause.message : 'The quotes took too long. Open another round.');
    } finally { setLoading(false); }
  }

  function handleBroadcast(approval: PendingApproval) {
    setResult(null);
    setReceiptError(false);
    setPending(approval);
    try { sessionStorage.setItem(pendingKey, JSON.stringify(approval)); } catch { /* The active page still monitors the receipt. */ }
  }

  const links = [
    { label: 'Verified fill', hash: evidence.allowedTransaction, path: 'tx', icon: CheckCircle2, note: 'Exact USDC delivered and solver paid' },
    { label: 'Rejected fill', hash: evidence.rejectedTransaction, path: 'tx', icon: CircleAlert, note: 'Changed bid rejected without token movement' },
    { label: 'Rejected owner signature', hash: deployment.rejectedTransaction, path: 'tx', icon: ShieldCheck, note: 'Guard blocked an unauthorized signer' },
    { label: 'ENS agent registry', hash: evidence.ensRegistry, path: 'address', icon: Fingerprint, note: 'Two individually owned agent names' },
    { label: 'ENS agent records', hash: evidence.ensTransaction, path: 'tx', icon: Fingerprint, note: 'Address, strategy and public endpoints' },
    { label: 'Settlement contract', hash: evidence.contract, path: 'address', icon: ShieldCheck, note: 'Bounded settlement adapter' },
  ];

  return <>
    <div className="market-layout">
      <section className="market-request paper" aria-labelledby="request-title">
        <span className="mini-icon"><Gavel size={22} /></span>
        <h2 id="request-title">Funding request</h2>
        <p>Quotes and bid checks are public. The configured treasury owner approves settlement.</p>
        <form onSubmit={requestBids}>
          <label htmlFor="market-output">Exact amount to receive</label>
          <div className="market-field"><input id="market-output" name="amount" inputMode="decimal" type="text" defaultValue="1" required maxLength={9} /><span>USDC</span></div>
          <label htmlFor="market-cap">Maximum total spend</label>
          <div className="market-field"><input id="market-cap" name="cap" inputMode="decimal" type="text" defaultValue="0.00010" required maxLength={21} aria-describedby="market-cap-help" /><span>WETH</span></div>
          <small id="market-cap-help">Includes the swap and the agent’s fee.</small>
          <button className="button button-yellow" type="submit" disabled={loading || busy}>{loading ? 'Pricing the round…' : 'Open a bidding round'} <ArrowRight size={17} /></button>
        </form>
        {deployment.treasury && <a className="market-treasury text-action" href={`${EXPLORER}/address/${deployment.treasury}`} target="_blank" rel="noreferrer">Treasury <code>{shortAddress(deployment.treasury)}</code> <ArrowUpRight size={14} /></a>}
      </section>

      <div className="market-results">
        <section className="market-board" aria-labelledby="board-title" aria-busy={loading}>
          <div className="market-board-head"><h2 id="board-title">Solver bids</h2>{round && <span className="pill pill-blue">Block {round.block}</span>}</div>
          {error && <div className="market-message market-message-error" role="alert"><CircleAlert size={18} /> <p>{error}</p></div>}
          {loading && <div className="market-empty" role="status"><Clock size={25} /><p>Checking Uniswap pools and ENS records…</p></div>}
          {!loading && !error && !round && <div className="market-empty"><ReceiptText size={30} /><p>Open a round to compare live bids.</p></div>}
          {round && <>
            <p className="market-round-info" role="status">{round.amountOut} USDC requested · {round.budget} WETH cap</p>
            {round.unavailable.length > 0 && <div className="market-message" role="status"><CircleAlert size={17} /><p>{round.unavailable.join(' and ')} could not return a bid for this round.</p></div>}
            {round.offers.length === 0 ? <div className="market-empty"><ReceiptText size={28} /><p>No active pools could price this request. Try a smaller amount.</p></div> :
              <div className="market-bids">{round.offers.map((offer) => <BidCard key={offer.bid.nonce} offer={offer} winner={offer.bid.nonce === round.winner} />)}</div>}
            {round.identityCheck && <div className="market-check">
              <button className="button button-subtle" aria-expanded={showCheck} onClick={() => setShowCheck(!showCheck)}><Fingerprint size={16} /> {showCheck ? 'Hide identity check' : 'Check an unverified offer'}</button>
              {showCheck && <div className="market-message market-message-error" role="status"><ShieldCheck size={18} /><p><strong>Offer rejected.</strong> The signature does not match the claimed ENS identity. This offer stays out of the ranking.</p></div>}
            </div>}
            {!winner && round.offers.length > 0 && <div className="market-message" role="status"><CircleAlert size={18} /><p>No verified bid fits the spend cap. Update your request to open another round.</p></div>}
            {winner && <div className="market-approve paper" aria-live="polite">
              <div><ShieldCheck size={23} /><div><h3>{winner.agent.label} wins the round</h3><p>Deliver {round.amountOut} USDC for up to {wethText(winner.totalLimit)} WETH total.</p>
                {savingsBps > 0n && <p className="market-price-comparison">{Number(savingsBps) / 100}% lower maximum spend than the other verified bid.</p>}</div></div>
              {expired ? <p><strong>Bid expired.</strong> Open a new round to approve fresh terms.</p> :
                !waiting && <ApprovalActions key={winner.bid.nonce} offer={winner} deployment={deployment} onBroadcast={handleBroadcast} onBusyChange={setBusy} />}
            </div>}
          </>}
        </section>

        {pending && <section className="market-receipt paper" aria-labelledby="receipt-title" aria-live="polite">
          <h2 id="receipt-title">{result?.status === 'settled' && result.fill ? 'Fill settled' : waiting ? 'Confirming on Sepolia' : 'Fill did not settle'}</h2>
          {waiting && <p>The broadcaster sent your approval. The receipt will show whether the treasury received the exact amount.</p>}
          {result?.status === 'settled' && result.fill && <p>The treasury received <strong>{formatUnits(BigInt(pending.expectedUSDC), 6)} USDC</strong>. The swap used <strong>{wethText(result.fill.swapInput)} WETH</strong> and the agent earned <strong>{wethText(result.fill.solverFee)} WETH</strong>.</p>}
          {result && !waiting && (result.status !== 'settled' || !result.fill) && <p>The receipt did not confirm a Fill Market settlement. Review it and open a fresh round before trying again.</p>}
          <a className="text-action" href={`${EXPLORER}/tx/${pending.hash}`} target="_blank" rel="noreferrer">View transaction <ArrowUpRight size={14} /></a>
          {receiptError && <div className="market-message" role="status"><CircleAlert size={18} /><p>Receipt status is temporarily unavailable.</p><button className="button" onClick={() => setRetry(retry + 1)}>Check again</button></div>}
        </section>}
      </div>
    </div>

    <section className="market-proof" aria-labelledby="proof-title">
      <div><div className="eyebrow"><ReceiptText size={15} /> Sepolia receipts</div><h2 id="proof-title">Follow the evidence.</h2><p>Inspect a completed fill, a rejected bid, and the records used to verify each agent.</p></div>
      <ul>{links.map(({ label, hash, path, icon: Icon, note }) => hash && <li key={label}><a href={`${EXPLORER}/${path}/${hash}`} target="_blank" rel="noreferrer"><Icon size={19} /><span><strong>{label}</strong><small>{note}</small></span><ArrowUpRight size={16} /></a></li>)}</ul>
    </section>
  </>;
}
