'use client';

import { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { Hex } from 'viem';
import type { SignedOffer } from '@/lib/market-types';
import { type Deployment, type Proposal } from '@/lib/treasury';

type BrowserWallet = { request: (request: { method: string; params?: unknown[] }) => Promise<unknown> };
export type PendingApproval = { hash: Hex; expectedUSDC: string };
type ApprovalPhase = 'idle' | 'connecting' | 'signing' | 'submitting';

async function relay<T>(path: string, payload?: unknown): Promise<T> {
  const response = await fetch(`/api/relay${path}`, payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : undefined);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'The broadcaster could not complete the request.');
  return body as T;
}

type ApprovalProps = {
  deployment: Deployment;
  onBroadcast: (approval: PendingApproval) => void;
  onBusyChange: (busy: boolean) => void;
} & ({ proposal: Proposal; offer?: never } | { offer: SignedOffer; proposal?: never });

export function ApprovalActions({ proposal, offer, deployment, onBroadcast, onBusyChange }: ApprovalProps) {
  const [phase, setPhase] = useState<ApprovalPhase>('idle');
  const [message, setMessage] = useState('');
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function approve() {
    setMessage('');
    const provider = (window as Window & { ethereum?: BrowserWallet }).ethereum;
    if (!provider) { setMessage('Open the workspace in an Ethereum wallet browser to sign.'); return; }
    const expiry = proposal?.expiresAt ?? Number(offer?.bid.expiresAt) * 1_000;
    if (expiry <= Date.now()) { setMessage(offer ? 'This bid expired. Open a fresh round.' : 'This quote expired. Run another reserve check.'); return; }

    onBusyChange(true);
    setPhase('connecting');
    try {
      const accounts = await provider.request({ method: 'eth_requestAccounts' }) as string[];
      if (!accounts[0] || accounts[0].toLowerCase() !== deployment.owner?.toLowerCase()) throw new Error('Connect the configured treasury owner wallet to approve this proposal.');
      const chain = await provider.request({ method: 'eth_chainId' });
      if (String(chain).toLowerCase() !== '0xaa36a7') {
        await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0xaa36a7' }] });
      }
      const payload = offer
        ? { action: 'prepareMarket', offer: { bid: offer.bid, signature: offer.signature } }
        : { action: 'prepare', amountOut: proposal.amountOut, maxIn: proposal.maxIn, target: proposal.target, expiresAt: proposal.expiresAt };
      const result = await relay<{ owner: string; packet: string; typedData: string }>('', payload);
      if (result.owner.toLowerCase() !== accounts[0].toLowerCase()) throw new Error('This approval belongs to a different wallet.');
      if (!mounted.current) return;
      setPhase('signing');
      const signature = await provider.request({ method: 'eth_signTypedData_v4', params: [accounts[0], result.typedData] });
      if (typeof signature !== 'string') throw new Error('The wallet returned no signature.');
      if (!mounted.current) return;
      setPhase('submitting');
      const accepted = await relay<PendingApproval>('', { action: 'broadcast', signature, packet: result.packet });
      onBroadcast(accepted);
    } catch (error) {
      setPhase('idle');
      const rejected = typeof error === 'object' && error !== null && 'code' in error && error.code === 4001;
      setMessage(rejected ? 'The wallet request was declined. No transaction was submitted.' : (error instanceof Error ? error.message : 'Could not complete this approval.'));
    } finally {
      onBusyChange(false);
    }
  }

  if (!deployment.treasury || !deployment.owner) return <p>Quotes are available for this account. Signing requires the configured governed treasury.</p>;

  const inFlight = phase !== 'idle';
  const actionLabel = { idle: 'Connect wallet and sign', connecting: 'Connecting wallet…', signing: 'Awaiting signature…', submitting: 'Broadcasting…' }[phase];
  return <div className="approval-actions">
    <button className="button button-yellow" onClick={approve} disabled={inFlight}><ShieldCheck size={16} /> {actionLabel}</button>
    {message && <div className="review-status notice-error" role="status">{message}</div>}
  </div>;
}
