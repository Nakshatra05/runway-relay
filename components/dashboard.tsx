'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, CircleCheck, CircleDollarSign, Clock3, Fingerprint, Gauge, History, LayoutDashboard, ListChecks, Radio, ScanLine, Settings2, ShieldCheck, Wallet, X } from 'lucide-react';
import type { Hex } from 'viem';
import { Brand } from './brand';
import { ApprovalActions, type PendingApproval } from './live-approval';
import { assessPractice, EXPLORER, LIVE_SETTINGS, PRACTICE_BALANCE, PRACTICE_SETTINGS, shortAddress, tokenDisplay, usd, type AgentIdentity, type Assessment, type Deployment, type Proposal, type Settings, type TreasurySnapshot } from '@/lib/treasury';
import { settingsSchema } from '@/lib/validation';

const navigation = [
  { label: 'Overview', icon: LayoutDashboard },
  { label: 'Approvals', icon: ListChecks },
  { label: 'Activity', icon: History },
  { label: 'Settings', icon: Settings2 },
] as const;

type Tab = (typeof navigation)[number]['label'];
type Mode = 'practice' | 'sepolia';
type Event = { id: string; title: string; detail: string; moment: string; tone: 'green' | 'blue' | 'yellow' | 'red'; txHash?: Hex };

const initialEvents: Event[] = [
  { id: 'example-review', title: 'Payroll reserve below target', detail: 'The reserve is $1,750.00 below the funding target.', moment: 'Example activity', tone: 'yellow' },
  { id: 'example-policy', title: 'Approval policy is active', detail: 'Settlement requires an authorized signer.', moment: 'Example activity', tone: 'green' },
];

const emptyDeployment: Deployment = { treasury: null, owner: null, broadcaster: null, agentName: null, setupTransaction: null, allowedTransaction: null, rejectedTransaction: null };
const storageKey = 'runway-relay:workspace:v1';
const pendingKey = 'runway-relay:pending:v1';

async function readApi<T>(url: string, input?: unknown): Promise<T> {
  const result = await fetch(url, input ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) } : undefined);
  const data = await result.json();
  if (!result.ok) throw new Error(data.error || 'The request could not be completed.');
  return data as T;
}

function newEvent(title: string, detail: string, tone: Event['tone'], txHash?: Hex): Event {
  return { id: crypto.randomUUID(), title, detail, tone, moment: new Date().toISOString(), txHash };
}

function safeHttps(value: string | null) {
  try {
    const url = new URL(value ?? '');
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function ActivityList({ events }: { events: Event[] }) {
  if (!events.length) return <div className="panel-empty"><History size={22} /><p>Run a reserve check to record your first activity.</p></div>;
  return <ul className="activity-list">{events.map((event) => <li key={event.id}>
    <span className={`activity-icon bg-${event.tone}`}>{event.tone === 'green' ? <CircleCheck size={17} /> : event.tone === 'red' ? <X size={17} /> : <Activity size={17} />}</span>
    <span><strong>{event.title}</strong><small>{event.detail}</small>{event.txHash && <a className="explorer-link" href={`${EXPLORER}/tx/${event.txHash}`} target="_blank" rel="noreferrer">View transaction <ArrowUpRight size={13} /></a>}</span>
    <small className="activity-time">{event.moment === 'Example activity' ? event.moment : new Date(event.moment).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
  </li>)}</ul>;
}

function Metric({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: string; note: string; tone?: string }) {
  return <article className={`paper metric ${tone ?? ''}`}><div><span>{label}</span>{icon}</div><strong className="metric-value">{value}</strong><small>{note}</small></article>;
}

function ProposalCard({ proposal, deployment, reviewing, onReview, onReject, onApprove, onBroadcast }: {
  proposal: Proposal;
  deployment: Deployment;
  reviewing: boolean;
  onReview: () => void;
  onReject: () => void;
  onApprove: (txHash?: Hex) => void;
  onBroadcast: (approval: PendingApproval) => void;
}) {
  const settled = proposal.status === 'settled';
  const pending = proposal.status === 'review';
  return <article className="paper proposal-card">
    <div className="panel-title"><div><span className="eyebrow">{proposal.id}</span><h3>Payroll reserve top-up</h3></div><span className={`pill pill-${settled ? 'green' : pending ? 'yellow' : 'red'}`}>{settled ? 'Settled' : pending ? 'Needs signature' : proposal.status === 'failed' ? 'Failed' : 'Declined'}</span></div>
    <p>Convert WETH to USDC to bring the payroll reserve to its funding target.</p>
    <dl className="proposal-details">
      <div><dt>Exact output</dt><dd>{tokenDisplay(proposal.amountOut, 6)} USDC</dd></div>
      <div><dt>Maximum input</dt><dd>{tokenDisplay(proposal.maxIn, 8)} WETH</dd></div>
      <div><dt>Reserve after</dt><dd>{usd(proposal.projected)}</dd></div>
      <div><dt>Route</dt><dd>{proposal.network === 'sepolia' ? 'Uniswap v3' : 'Practice route'}</dd></div>
    </dl>
    {proposal.advisory && <p className="advisory-note"><strong>Agent review · {proposal.advisory.reviewPriority}</strong> {proposal.advisory.rationale}</p>}
    {proposal.txHash && <a className="explorer-link" href={`${EXPLORER}/tx/${proposal.txHash}`} target="_blank" rel="noreferrer">View transaction <ArrowUpRight size={15} /></a>}
    {pending && !reviewing && <button className="button button-yellow" onClick={onReview}>Review proposal <ArrowRight size={16} /></button>}
    {pending && reviewing && <div className="review-actions">
      {proposal.network === 'practice'
        ? <button className="button button-yellow" onClick={() => onApprove()}><ShieldCheck size={16} /> Approve in practice</button>
        : <ApprovalActions proposal={proposal} deployment={deployment} onBroadcast={onBroadcast} />}
      <button className="button button-subtle" onClick={onReject}>Decline</button>
    </div>}
  </article>;
}

export function Dashboard() {
  const [mode, setMode] = useState<Mode>('practice');
  const [tab, setTab] = useState<Tab>('Overview');
  const [settings, setSettings] = useState<Settings>(PRACTICE_SETTINGS);
  const [practiceSettings, setPracticeSettings] = useState(PRACTICE_SETTINGS);
  const [liveSettings, setLiveSettings] = useState(LIVE_SETTINGS);
  const [practiceBalance, setPracticeBalance] = useState(PRACTICE_BALANCE);
  const [practiceEvents, setPracticeEvents] = useState(initialEvents);
  const [liveEvents, setLiveEvents] = useState<Event[]>([]);
  const [deployment, setDeployment] = useState<Deployment>(emptyDeployment);
  const [snapshot, setSnapshot] = useState<TreasurySnapshot | null>(null);
  const [accountInput, setAccountInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [identity, setIdentity] = useState<AgentIdentity | null>(null);
  const [resolving, setResolving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [pending, setPending] = useState<PendingApproval | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const restore = setTimeout(() => {
      try {
        const value = localStorage.getItem(storageKey);
        if (value) {
          const saved = JSON.parse(value);
          const policy = settingsSchema.safeParse(saved.settings);
          if (policy.success) { setPracticeSettings(policy.data); setSettings(policy.data); }
          if (typeof saved.balance === 'string' && /^\d+(\.\d{1,6})?$/.test(saved.balance)) setPracticeBalance(saved.balance);
          if (Array.isArray(saved.events)) setPracticeEvents(saved.events.slice(0, 20));
        }
        const savedTransaction = JSON.parse(sessionStorage.getItem(pendingKey) ?? 'null') as PendingApproval | null;
        if (savedTransaction && /^0x[0-9a-f]{64}$/i.test(savedTransaction.hash) && /^\d{1,12}$/.test(savedTransaction.expectedUSDC)) setPending(savedTransaction);
      } catch { /* A corrupt or unavailable browser store should leave the workspace usable. */ }
      setLoaded(true);
    }, 0);
    return () => clearTimeout(restore);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try { localStorage.setItem(storageKey, JSON.stringify({ settings: practiceSettings, balance: practiceBalance, events: practiceEvents })); } catch { /* Storage is optional. */ }
  }, [loaded, practiceSettings, practiceBalance, practiceEvents]);

  useEffect(() => {
    if (!pending) return;
    let mounted = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await readApi<{ status: 'pending' | 'settled' | 'reverted' | 'failed' }>(`/api/relay?hash=${pending.hash}&amount=${pending.expectedUSDC}`);
        if (!mounted) return;
        if (result.status !== 'pending') {
          const settled = result.status === 'settled';
          const detail = settled ? 'Transaction confirmed and funding verified on Sepolia.' : result.status === 'reverted' ? 'The transaction reverted on Sepolia.' : 'The transaction confirmed without the expected USDC transfer.';
          setNotice({ text: detail, error: !settled });
          setLiveEvents((previous) => [newEvent(settled ? 'Top-up settled on Sepolia' : 'Top-up failed', detail, settled ? 'green' : 'red', pending.hash), ...previous].slice(0, 20));
          setProposal((current) => current?.network === 'sepolia' && current.txHash === pending.hash ? { ...current, status: settled ? 'settled' : 'failed' } : current);
          setPending(null);
          try { sessionStorage.removeItem(pendingKey); } catch { /* Storage is optional. */ }
          if (settled) void readApi<{ snapshot: TreasurySnapshot }>('/api/treasury').then(({ snapshot: fresh }) => setSnapshot((current) => current?.account === fresh.account ? fresh : current)).catch(() => undefined);
          return;
        }
      } catch { /* Keep the explorer link visible while the provider recovers. */ }
      if (mounted) timer = setTimeout(poll, 3_500);
    };
    void poll();
    return () => { mounted = false; clearTimeout(timer); };
  }, [pending]);

  const practice = mode === 'practice';
  const events = practice ? practiceEvents : liveEvents;
  const reserve = practice ? practiceBalance : snapshot?.usdc;
  const activeSettings = practice ? practiceSettings : liveSettings;
  const gap = reserve === undefined ? null : Math.max(0, Number(activeSettings.target) - Number(reserve));
  const progress = reserve === undefined ? null : Math.min(100, Number(reserve) / Number(activeSettings.target) * 100);
  const endpoint = safeHttps(identity?.endpoint ?? null);
  const knownBroadcaster = Boolean(identity?.address && identity.address.toLowerCase() === deployment.broadcaster?.toLowerCase());

  function record(event: Event) {
    const setEvents = practice ? setPracticeEvents : setLiveEvents;
    setEvents((previous) => [event, ...previous].slice(0, 20));
  }

  async function loadAccount(address?: string) {
    setLoading(true);
    setNotice(null);
    try {
      const result = await readApi<{ deployment: Deployment; snapshot: TreasurySnapshot | null }>(address ? `/api/treasury?account=${encodeURIComponent(address)}` : '/api/treasury');
      setDeployment(result.deployment);
      setSnapshot(result.snapshot);
      setAccountInput(result.snapshot?.account ?? '');
      setNameInput(result.deployment.agentName ?? '');
      setProposal(null);
      if (result.deployment.agentName) {
        try {
          setIdentity(await readApi<AgentIdentity>(`/api/agent/resolve?name=${encodeURIComponent(result.deployment.agentName)}`));
        } catch { setIdentity(null); }
      }
    } catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setLoading(false); }
  }

  function selectMode(next: Mode) {
    if (next === mode || loading) return;
    setMode(next);
    setTab('Overview');
    setProposal(null);
    setNotice(null);
    setSettings(next === 'practice' ? practiceSettings : liveSettings);
    if (next === 'sepolia') void loadAccount(snapshot?.account);
  }

  async function runCheck() {
    if (loading || (!practice && !snapshot)) return;
    setLoading(true);
    setNotice(null);
    try {
      const assessment = practice
        ? assessPractice(practiceSettings, practiceBalance, Date.now())
        : await readApi<Assessment & { snapshot: TreasurySnapshot }>('/api/agent/assess', { account: snapshot?.account, settings: liveSettings });
      if ('snapshot' in assessment) setSnapshot(assessment.snapshot as TreasurySnapshot);
      setProposal(assessment.proposal ?? null);
      setNotice({ text: assessment.message });
      record(newEvent(assessment.outcome === 'ready' ? 'Funding proposal created' : 'Reserve check completed', assessment.message, assessment.outcome === 'ready' ? 'yellow' : 'blue'));
    } catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setLoading(false); }
  }

  function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validated = settingsSchema.safeParse(settings);
    if (!validated.success) {
      const issue = validated.error.issues[0];
      const label = { target: 'Payroll target', cap: 'Maximum WETH spend', slippage: 'Slippage' }[String(issue.path[0]) as keyof Settings] ?? 'Policy';
      setNotice({ text: `${label}. ${issue.message}`, error: true });
      return;
    }
    (practice ? setPracticeSettings : setLiveSettings)(validated.data);
    setProposal(null);
    setNotice({ text: 'Workspace policy saved. Run a fresh check to create a proposal under these limits.' });
    record(newEvent('Workspace policy updated', 'New target and execution limits apply to the next reserve check.', 'blue'));
  }

  async function findAgent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setResolving(true);
    setIdentity(null);
    try { setIdentity(await readApi<AgentIdentity>(`/api/agent/resolve?name=${encodeURIComponent(nameInput.trim())}`)); }
    catch (error) { setNotice({ text: (error as Error).message, error: true }); }
    finally { setResolving(false); }
  }

  function finishProposal(txHash?: Hex) {
    if (!proposal || proposal.status !== 'review') return;
    if (practice) setPracticeBalance(proposal.projected);
    setProposal({ ...proposal, status: 'settled', txHash });
    record(newEvent(practice ? 'Practice settlement completed' : 'Top-up settled on Sepolia', `${tokenDisplay(proposal.amountOut)} USDC added to the payroll reserve.`, 'green', txHash));
    setNotice({ text: practice ? 'Practice reserve funded. No transaction was submitted.' : 'Transaction confirmed and funding verified on Sepolia.' });
    if (snapshot && !practice) {
      void readApi<{ snapshot: TreasurySnapshot }>(`/api/treasury?account=${snapshot.account}`).then((result) => setSnapshot(result.snapshot)).catch(() => setNotice({ text: 'Settlement confirmed. Refresh the account balance to see the update.' }));
    }
  }

  function trackApproval(approval: PendingApproval) {
    setPending(approval);
    setProposal((current) => current?.network === 'sepolia' ? { ...current, txHash: approval.hash } : current);
    try { sessionStorage.setItem(pendingKey, JSON.stringify(approval)); } catch { /* Storage is optional. */ }
  }

  function declineProposal() {
    if (!proposal) return;
    setProposal({ ...proposal, status: 'declined' });
    record(newEvent('Funding proposal declined', 'The workspace closed the unsigned proposal.', 'red'));
    setNotice({ text: 'Proposal declined.' });
  }

  function resetPractice() {
    setPracticeSettings(PRACTICE_SETTINGS);
    setSettings(PRACTICE_SETTINGS);
    setPracticeBalance(PRACTICE_BALANCE);
    setPracticeEvents(initialEvents);
    setProposal(null);
    setNotice({ text: 'Practice workspace reset.' });
  }

  return <div className="workspace">
    <aside className="workspace-side">
      <Brand />
      <div className="side-menu"><span className="eyebrow">Workspace</span><nav aria-label="Workspace">{navigation.map(({ label, icon: Icon }) => <button key={label} className={tab === label ? 'nav-active' : ''} aria-current={tab === label ? 'page' : undefined} onClick={() => { setTab(label); setNotice(null); }}><Icon size={18} /><span>{label}</span>{label === 'Approvals' && proposal?.status === 'review' && <b>1</b>}</button>)}</nav></div>
      <div className="side-footer"><div><ShieldCheck size={17} /> Human approval enabled</div><Link href="/">Product site <ArrowUpRight size={15} /></Link></div>
    </aside>

    <main className="workspace-main" id="main">
      <header className="workspace-top"><div className="crumb"><span>Treasury</span><span>/</span><strong>{tab}</strong></div><div className="mode-switch" aria-label="Workspace environment"><button aria-pressed={practice} onClick={() => selectMode('practice')}>Practice</button><button aria-pressed={!practice} onClick={() => selectMode('sepolia')}>Sepolia</button></div></header>

      <div className="workspace-body">
        <div className="workspace-heading"><div><div className="eyebrow"><Radio size={14} /> {practice ? 'Practice workspace' : 'Ethereum Sepolia'}</div><h1>{tab === 'Overview' ? 'Treasury overview' : tab}</h1><p>{tab === 'Overview' ? 'Track the reserve and review how it gets funded.' : tab === 'Approvals' ? 'Review the exact terms before funds move.' : tab === 'Activity' ? 'Reserve checks, approvals, and transaction receipts.' : 'Set the funding policy and connect a treasury.'}</p></div>
          {tab === 'Overview' && <button className="button button-yellow" onClick={runCheck} disabled={loading || (!practice && (!snapshot || Boolean(pending)))}><ScanLine size={18} />{loading ? 'Checking…' : 'Run reserve check'}</button>}
        </div>

        {notice && <div className={`notice ${notice.error ? 'notice-error' : ''}`} role={notice.error ? 'alert' : 'status'}><span>{notice.error ? <X size={17} /> : <CircleCheck size={17} />}{notice.text}</span><button className="plain-icon" aria-label="Dismiss message" onClick={() => setNotice(null)}><X size={17} /></button></div>}
        {pending && <div className="review-status" role="status"><span><Clock3 size={16} /> Sepolia transaction pending</span><a className="explorer-link" href={`${EXPLORER}/tx/${pending.hash}`} target="_blank" rel="noreferrer">View transaction <ArrowUpRight size={15} /></a></div>}

        {tab === 'Overview' && <>
          <div className="metric-grid">
            <Metric icon={<CircleDollarSign size={21} />} label="Payroll reserve" value={reserve === undefined ? '—' : usd(reserve)} note={practice ? 'Sample USDC balance' : 'USDC on Ethereum Sepolia'} tone="metric-yellow" />
            <Metric icon={<Gauge size={21} />} label="Payroll target" value={usd(activeSettings.target)} note="Configured funding threshold" />
            <Metric icon={<ArrowDownRight size={21} />} label="Funding gap" value={gap === null ? '—' : usd(gap)} note={gap === 0 ? 'Reserve fully funded' : 'Amount needed to reach target'} tone="metric-blue" />
          </div>

          <div className="overview-grid">
            <section className="paper workspace-panel"><div className="panel-title"><div><h2>Funding progress</h2><p>Payroll reserve against target</p></div><span className={`pill pill-${gap === null ? 'neutral' : gap > 0 ? 'yellow' : 'green'}`}>{gap === null ? 'Waiting for account' : gap > 0 ? 'Below target' : 'Funded'}</span></div>
              <div className="progress-readout"><strong>{progress === null ? '—' : `${progress.toFixed(1)}%`}</strong><small>funded</small></div>
              <div className="funding-track" role="progressbar" aria-label="Payroll reserve funded" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress ?? 0}><span style={{ width: `${progress ?? 0}%` }} /></div>
              <div className="progress-foot"><span>{reserve === undefined ? 'No account connected' : `${usd(reserve)} available`}</span><span>{usd(activeSettings.target)} target</span></div>
              {snapshot && !practice && <p className="balance-line"><Wallet size={15} /> {tokenDisplay(snapshot.weth)} WETH · block {snapshot.block}</p>}
            </section>

            <section className="paper workspace-panel agent-panel"><div className="panel-title"><span className="mini-icon"><Fingerprint size={22} /></span><span className={`pill pill-${practice || knownBroadcaster ? 'green' : 'neutral'}`}>{practice ? 'Practice agent' : knownBroadcaster ? 'Broadcaster verified' : 'Identity lookup'}</span></div><h2>Reserve agent</h2><p>Checks your reserve and prepares a capped funding proposal for review.</p><div className="agent-meta"><span>{practice ? 'Practice profile' : identity?.name ?? 'ENS discovery'}</span><button className="text-action" onClick={() => setTab('Settings')}>Agent settings <ArrowUpRight size={15} /></button></div></section>
          </div>

          {proposal && !(pending && proposal.network === 'sepolia') && <ProposalCard proposal={proposal} deployment={deployment} reviewing={false} onReview={() => setTab('Approvals')} onReject={declineProposal} onApprove={finishProposal} onBroadcast={trackApproval} />}
          <section className="paper workspace-panel"><div className="panel-title"><div><h2>Recent activity</h2><p>{practice ? 'Practice events stay in this browser.' : 'Transaction links open in the Sepolia explorer.'}</p></div><button className="text-action" onClick={() => setTab('Activity')}>View activity <ArrowRight size={16} /></button></div><ActivityList events={events.slice(0, 3)} /></section>
        </>}

        {tab === 'Approvals' && !(pending && !practice) && (proposal
          ? <ProposalCard proposal={proposal} deployment={snapshot?.account.toLowerCase() === deployment.treasury?.toLowerCase() ? deployment : emptyDeployment} reviewing onReview={() => setTab('Approvals')} onReject={declineProposal} onApprove={finishProposal} onBroadcast={trackApproval} />
          : <section className="paper workspace-panel panel-empty"><ListChecks size={30} /><h2>No proposals to review</h2><p>A reserve check creates a proposal when the reserve needs funding and the quote fits your limits.</p><button className="button" onClick={() => setTab('Overview')}>Back to overview <ArrowRight size={16} /></button></section>)}

        {tab === 'Activity' && <section className="paper workspace-panel"><div className="panel-title"><div><h2>Activity log</h2><p>{practice ? 'Practice activity is saved in this browser.' : 'This session’s checks and verified onchain evidence.'}</p></div><span className="pill pill-neutral">{events.length} recorded</span></div><ActivityList events={events} /></section>}

        {tab === 'Settings' && <div className="settings-grid">
          <section className="paper workspace-panel"><div className="panel-title"><div><h2>Funding policy</h2><p>These limits apply when a proposal is created.</p></div><Settings2 size={20} /></div><form onSubmit={saveSettings} className="workspace-form">
            <label htmlFor="target">Payroll target (USDC)</label><input id="target" inputMode="decimal" value={settings.target} onChange={(event) => setSettings({ ...settings, target: event.target.value })} required />
            <label htmlFor="cap">Maximum spend (WETH)</label><input id="cap" inputMode="decimal" value={settings.cap} onChange={(event) => setSettings({ ...settings, cap: event.target.value })} required />
            <label htmlFor="slippage">Slippage allowance (%)</label><input id="slippage" inputMode="decimal" value={settings.slippage} onChange={(event) => setSettings({ ...settings, slippage: event.target.value })} required />
            <button className="button button-yellow" type="submit">Save funding policy</button>
          </form></section>
          <section className="paper workspace-panel"><div className="panel-title"><div><h2>{practice ? 'Practice workspace' : 'Treasury account'}</h2><p>{practice ? 'Explore the funding workflow using sample balances.' : 'Read USDC and WETH balances directly from Ethereum Sepolia.'}</p></div><Wallet size={20} /></div>
            {practice ? <button className="button" onClick={resetPractice}>Reset practice data</button> : <form className="workspace-form" onSubmit={(event) => { event.preventDefault(); void loadAccount(accountInput.trim()); }}><label htmlFor="account">Sepolia treasury address</label><input id="account" value={accountInput} onChange={(event) => setAccountInput(event.target.value)} placeholder="0x…" required /><button className="button" disabled={loading}>Load account <ArrowRight size={16} /></button>{snapshot && <a className="explorer-link" href={`${EXPLORER}/address/${snapshot.account}`} target="_blank" rel="noreferrer">{shortAddress(snapshot.account)} <ArrowUpRight size={15} /></a>}</form>}
          </section>
          <section className="paper workspace-panel"><div className="panel-title"><div><h2>Agent identity</h2><p>Resolve an agent’s name and its published contact records on Sepolia.</p></div><Fingerprint size={20} /></div><form className="workspace-form" onSubmit={findAgent}><label htmlFor="agent-name">ENS name</label><input id="agent-name" value={nameInput} onChange={(event) => setNameInput(event.target.value)} placeholder="agent.eth" autoCapitalize="none" autoCorrect="off" required /><button className="button" disabled={resolving}>{resolving ? 'Resolving…' : 'Resolve name'} <ArrowRight size={16} /></button></form>
            {identity && <div className="identity-result" aria-live="polite"><strong>{identity.name}</strong><p>{identity.address ? `Resolved signer ${shortAddress(identity.address)}` : 'No address record resolves on Sepolia.'}</p>{identity.context && <p>{identity.context.slice(0, 300)}</p>}{endpoint && <a href={endpoint} target="_blank" rel="noreferrer" className="explorer-link">Open published endpoint <ArrowUpRight size={15} /></a>}</div>}
          </section>
          {!practice && deployment.treasury && <section className="paper workspace-panel"><div className="panel-title"><div><h2>Governance evidence</h2><p>Verified actions for the configured governed account.</p></div><ShieldCheck size={20} /></div><div className="evidence-links">{([['Account deployment', deployment.setupTransaction], ['Allowed settlement', deployment.allowedTransaction], ['Rejected authorization', deployment.rejectedTransaction]] as const).map(([label, hash]) => hash && <a key={hash} className="explorer-link" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">{label} <ArrowUpRight size={15} /></a>)}</div></section>}
        </div>}
        <footer className="workspace-footer"><span><Clock3 size={14} /> {practice ? 'Practice mode · sample balances and local activity' : 'Sepolia · test assets only'}</span><Link href="/">Runway Relay <ArrowUpRight size={13} /></Link></footer>
      </div>
    </main>
  </div>;
}
