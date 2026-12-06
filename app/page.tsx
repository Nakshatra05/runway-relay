import Link from 'next/link';
import { ArrowDown, ArrowRight, ArrowUpRight, CircleCheck, Fingerprint, Radio, ScanLine, ShieldCheck, Workflow } from 'lucide-react';
import { Brand } from '@/components/brand';

const steps = [
  { icon: ScanLine, title: 'Spot the gap.', detail: 'Compare your stablecoin reserve against a payroll target. See the shortfall before payday.' },
  { icon: Fingerprint, title: 'Review the move.', detail: 'Inspect the route, maximum input, and expected output. An authorized signer approves the exact transaction.' },
  { icon: Workflow, title: 'Settle onchain.', detail: 'A governed account checks the approval. The workspace shows the receipt and updated balance.' },
];

export default function LandingPage() {
  return <div className="site">
    <header className="site-header"><div className="site-width header-inner">
      <Brand />
      <nav className="site-nav" aria-label="Site"><a href="#workflow">How it works</a><a href="#controls">Controls</a></nav>
      <Link href="/app" className="button button-ink header-cta">Open workspace <ArrowUpRight size={17} /></Link>
    </div></header>

    <main id="main">
      <section className="site-width hero">
        <div className="hero-copy">
          <div className="eyebrow"><Radio size={15} /> Onchain treasury operations</div>
          <h1>Keep payroll<br />on <span>course.</span></h1>
          <p>Give your treasury an agent that spots reserve shortfalls and prepares the top-up. You decide what moves.</p>
          <div className="hero-actions">
            <Link href="/app" className="button button-yellow button-large">Open workspace <ArrowUpRight size={20} /></Link>
            <a href="#workflow" className="text-action">See how it works <ArrowDown size={16} /></a>
          </div>
        </div>
        <div className="hero-panel" aria-label="Example of a funding proposal moving through policy review and settlement">
          <span className="projected-orbit orbit-one" aria-hidden="true" /><span className="projected-orbit orbit-two" aria-hidden="true" />
          <div className="hero-panel-top"><span><span className="signal-dot" /> RESERVE MONITOR</span><span>EXAMPLE WORKSPACE</span></div>
          <div className="hero-card paper">
            <div className="hero-card-top"><span className="mini-icon"><Workflow size={22} /></span><div><strong>Payroll reserve</strong><small>Funding target</small></div><span className="pill pill-yellow">Needs review</span></div>
            <div className="hero-amount">$8,250<span>.00</span></div>
            <div className="hero-meter" aria-hidden="true"><div /><div /><div /></div>
            <div className="hero-card-bottom"><span>82.5% funded</span><span>$10,000 target</span></div>
          </div>
          <div className="route-strip"><span><i /> Proposal ready</span><ArrowRight size={16} aria-hidden="true" /><span><ShieldCheck size={17} /> Approval required</span></div>
          <div className="float-seal" aria-hidden="true"><ShieldCheck size={30} strokeWidth={2.5} /></div>
        </div>
      </section>

      <section className="stack-band" aria-label="Protocol integrations"><div className="site-width stack-inner">
        <span className="eyebrow">Connected protocols</span>
        <span><Fingerprint size={22} /> ENS <small>Identity</small></span>
        <span><Workflow size={22} /> Uniswap <small>Execution</small></span>
        <span><ShieldCheck size={22} /> Bloxchain <small>Governance</small></span>
      </div></section>

      <section className="site-width workflow-section" id="workflow">
        <div className="section-head"><div><div className="eyebrow">The workflow</div><h2>From shortfall<br />to settlement.</h2></div><p>One place to see what your treasury needs, what the agent proposes, and who authorized it.</p></div>
        <div className="step-grid">{steps.map(({ icon: Icon, title, detail }) => <article className="paper step-card" key={title}><span className="mini-icon"><Icon size={23} /></span><h3>{title}</h3><p>{detail}</p></article>)}</div>
      </section>

      <section className="site-width controls-section" id="controls">
        <div className="controls-card"><div><div className="eyebrow"><ShieldCheck size={16} /> Approval policy</div><h2>Your signature.<br />Your treasury.</h2><p>The agent prepares the transaction. A separate signer authorizes it, and the account checks who can act and which contract can receive the call.</p><Link href="/app" className="button button-yellow button-large">Open workspace <ArrowUpRight size={20} /></Link></div>
        <ul className="policy-list"><li><CircleCheck size={22} /> Live quotes and explicit limits</li><li><CircleCheck size={22} /> Separate signer and broadcaster</li><li><CircleCheck size={22} /> Explorer-linked settlement records</li></ul></div>
      </section>
    </main>

    <footer className="site-footer"><div className="site-width footer-inner"><Brand /><p>Treasury operations with human approval.</p><Link href="/app" className="text-action">Workspace <ArrowUpRight size={16} /></Link></div></footer>
  </div>;
}
