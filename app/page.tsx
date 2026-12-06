import Link from 'next/link';
import { ArrowDown, ArrowRight, ArrowUpRight, Clock3, Fingerprint, FlaskConical, Gauge, Gavel, GitBranch, Radio, ReceiptText, ShieldCheck, Wallet, Workflow } from 'lucide-react';
import { Brand } from '@/components/brand';
import { LandingWalkthrough } from '@/components/landing-walkthrough';
import deployment from '@/deployments/sepolia.json';
import market from '@/deployments/fill-market.json';
import { EXPLORER, shortAddress } from '@/lib/treasury';

const controls = [
  { icon: Gauge, title: 'Bounded spend', detail: 'A funding proposal must fit your WETH spend cap and available balance. The swap enforces the signed maximum input.' },
  { icon: Fingerprint, title: 'Separate roles', detail: 'The owner signs the exact transaction. The broadcaster pays gas and relays it through the treasury account.' },
  { icon: Clock3, title: 'Expiring approvals', detail: 'The approval binds the transaction to the treasury, an expiry, and a unique nonce. An expired quote calls for a fresh reserve check.' },
  { icon: ReceiptText, title: 'Receipt verification', detail: 'The workspace checks whether the reserve received the expected USDC. Pending, reverted, and settled transactions have distinct states.' },
];

const protocols = [
  { icon: Fingerprint, title: 'ENSv2', role: 'Agent identity', detail: 'The workspace resolves runwayrelay.eth on Sepolia and compares the address record with the expected broadcaster. The name also publishes a description and a discovery endpoint.', href: '/api/agent/profile', action: 'View agent profile' },
  { icon: Workflow, title: 'Uniswap v3', role: 'Quote and swap', detail: 'QuoterV2 prices an exact WETH-to-USDC top-up. SwapRouter02 settles the route with the reserve’s address as recipient and the owner’s signed WETH limit.', href: 'https://developers.uniswap.org/docs/protocols/v3/deployments/v3-ethereum-deployments', action: 'View protocol deployments' },
  { icon: ShieldCheck, title: 'Bloxchain', role: 'Treasury permissions', detail: 'A governed smart account recognizes separate signer and broadcaster roles. It checks the approval and applies its allowed-contract policy before executing the swap.', href: 'https://docs.bloxchain.app/get-started/sdk-first-governed-action', action: 'View protocol documentation' },
];

const questions = [
  { question: 'What does Runway Relay fund?', answer: 'It tops up the governed account’s USDC reserve toward the payroll target you set. Your team uses its existing payroll process to distribute funds to recipients.' },
  { question: 'When do I need a wallet?', answer: 'Anyone can open Practice mode or inspect the hosted Sepolia balance and a live quote. Live settlement requires the configured owner wallet on Sepolia.' },
  { question: 'What happens if a price moves after I review a quote?', answer: 'The signed WETH ceiling still applies. If the swap requires more WETH, it fails under that approval. Run another reserve check to review fresh terms.' },
  { question: 'What can the AI advisory see and do?', answer: 'The advisory uses the testnet reserve balance, funding target, and quote amounts to explain the shortfall and suggest a review priority. The owner wallet authorizes execution, and the reserve check stays available if the advisory is unavailable.' },
  { question: 'Where can I confirm a top-up?', answer: 'Open the transaction link in the workspace. The Sepolia explorer shows execution and transfer events, and Runway Relay marks the proposal settled after checking the expected USDC transfer.' },
];

const evidence = [
  { label: 'Governed account', id: deployment.treasury, path: 'address', note: 'Inspect the treasury contract' },
  { label: 'Authorized top-up', id: deployment.allowedTransaction, path: 'tx', note: 'Verify the USDC transfer' },
  { label: 'Rejected approval', id: deployment.rejectedTransaction, path: 'tx', note: 'Inspect the reverted transaction' },
];

export default function LandingPage() {
  return <div className="site">
    <header className="site-header"><div className="site-width header-inner">
      <Brand />
      <nav className="site-nav" aria-label="Site"><Link href="/market">Fill Market</Link><a href="#workflow">Workflow</a><a href="#controls">Controls</a><a href="#integrations">Integrations</a><a href="#questions">FAQ</a></nav>
      <Link href="/app" className="button button-ink header-cta">Open workspace <ArrowUpRight size={17} /></Link>
    </div></header>

    <main id="main">
      <section className="site-width hero">
        <div className="hero-copy">
          <div className="eyebrow"><Radio size={15} /> Onchain treasury operations</div>
          <h1>Make agents<br />earn the <span>fill.</span></h1>
          <p>Set an exact USDC funding amount and a WETH cap. ENS-named agents compete on live Uniswap liquidity. Your treasury owner signs the winning bid, and the agent earns its fee when the USDC arrives.</p>
          <div className="hero-actions">
            <Link href="/market" className="button button-yellow button-large">Open Fill Market <ArrowUpRight size={20} /></Link>
            <a href="#workflow" className="text-action">Walk through a top-up <ArrowDown size={16} /></a>
          </div>
          <div className="hero-context"><FlaskConical size={15} /> Practice workspace and live Ethereum Sepolia</div>
        </div>
        <div className="hero-panel" aria-label="Example of a funding request moving through an auction and owner approval">
          <span className="projected-orbit orbit-one" aria-hidden="true" /><span className="projected-orbit orbit-two" aria-hidden="true" />
          <div className="hero-panel-top"><span><span className="signal-dot" /> FILL MARKET</span><span>EXAMPLE ROUND</span></div>
          <div className="hero-card paper">
            <div className="hero-card-top"><span className="mini-icon"><Gavel size={22} /></span><div><strong>Funding request</strong><small>Exact output</small></div><span className="pill pill-yellow">Two live agents</span></div>
            <div className="hero-amount">1 <span>USDC</span></div>
            <div className="hero-meter" aria-hidden="true"><div /><div /><div /></div>
            <div className="hero-card-bottom"><span>Scout · Lower cost</span><span>Anchor · Depth</span></div>
          </div>
          <div className="route-strip"><span><i /> Bids compared</span><ArrowRight size={16} aria-hidden="true" /><span><ShieldCheck size={17} /> Owner approves</span></div>
          <div className="float-seal" aria-hidden="true"><ShieldCheck size={30} strokeWidth={2.5} /></div>
        </div>
      </section>

      <section className="stack-band" aria-label="Protocol integrations"><div className="site-width stack-inner">
        <span className="eyebrow">Connected protocols</span>
        <span><Fingerprint size={22} /> ENS <small>Identity</small></span>
        <span><Workflow size={22} /> Uniswap <small>Execution</small></span>
        <span><ShieldCheck size={22} /> Bloxchain <small>Governance</small></span>
      </div></section>

      <section className="site-width workflow-section landing-market" aria-labelledby="landing-market-title">
        <div className="section-head"><div><div className="eyebrow"><Gavel size={15} /> Fill Market</div><h2 id="landing-market-title">One request.<br />Two signed bids.</h2></div><p>When your reserve is short, request the exact missing USDC. Scout and Anchor sample different Uniswap pools, sign their best terms, and compete under the cap you set.</p></div>
        <div className="protocol-grid landing-market-steps">
          <article className="paper protocol-card"><div><span className="mini-icon"><Fingerprint size={22} /></span></div><h3>Identify the signer.</h3><p>Resolve each ENS name and recover its bid signer. A mismatched identity stays out of the ranking.</p></article>
          <article className="paper protocol-card"><div><span className="mini-icon"><Gauge size={22} /></span></div><h3>Compare all-in cost.</h3><p>Compare the same USDC output, including agent fees and swap headroom. The lowest verified maximum within your cap wins.</p></article>
          <article className="paper protocol-card"><div><span className="mini-icon"><ReceiptText size={22} /></span></div><h3>Pay after delivery.</h3><p>The governed treasury runs the winning swap. Settlement verifies the exact USDC delivered in the same transaction as the agent’s WETH fee.</p></article>
        </div>
        <div className="hero-actions">
          <Link href="/market" className="button button-yellow button-large">Compare live bids <ArrowUpRight size={17} /></Link>
          {market.allowedTransaction && <a className="text-action" href={`${EXPLORER}/tx/${market.allowedTransaction}`} target="_blank" rel="noreferrer">Inspect a completed fill <ArrowUpRight size={16} /></a>}
        </div>
      </section>

      <section className="site-width workflow-section" id="workflow" aria-labelledby="workflow-title">
        <div className="section-head"><div><div className="eyebrow">The workflow</div><h2 id="workflow-title">From shortfall<br />to settlement.</h2></div><p>Follow a reserve that needs 1,750 USDC, from the first balance check through a signed quote and a verified transfer.</p></div>
        <LandingWalkthrough />
      </section>

      <section className="controls-section" id="controls" aria-labelledby="controls-title">
        <div className="site-width controls-card"><div><div className="eyebrow"><ShieldCheck size={16} /> Approval policy</div><h2 id="controls-title">Your signature.<br />Your treasury.</h2><p>Runway Relay prepares a bounded proposal for review. The signed transaction fixes its terms, and the account enforces who can authorize and relay it.</p></div>
          <dl className="control-matrix">{controls.map(({ icon: Icon, title, detail }) => <div key={title}><dt><Icon size={19} /> {title}</dt><dd>{detail}</dd></div>)}</dl>
        </div>
      </section>

      <section className="site-width workspace-section" aria-labelledby="workspace-title">
        <div className="section-head"><div><div className="eyebrow">The workspace</div><h2 id="workspace-title">Start with the reserve.</h2></div><p>Set a payroll target and a maximum WETH spend. Run a reserve check, review any proposal, then follow its status in the activity log.</p></div>
        <div className="landing-mode-grid">
          <article className="paper landing-mode landing-mode-practice"><span className="mini-icon"><FlaskConical size={21} /></span><h3>Practice</h3><p>Start with a sample reserve. Run the check, approve or decline a sample top-up, and see how that decision changes the workspace. Practice activity stays in your browser.</p><Link href="/app" className="text-action">Try the practice workspace <ArrowRight size={16} /></Link></article>
          <article className="paper landing-mode landing-mode-sepolia"><span className="mini-icon"><Wallet size={21} /></span><h3>Ethereum Sepolia</h3><p>Switch to Sepolia in the workspace for real testnet balances and quotes. Public reads are open. A live top-up requires the configured owner wallet and a valid signature.</p><Link href="/app" className="text-action">Open workspace and choose Sepolia <ArrowRight size={16} /></Link></article>
        </div>
      </section>

      <section className="integration-section" id="integrations" aria-labelledby="integration-title"><div className="site-width">
        <div className="section-head"><div><div className="eyebrow">Connected protocols</div><h2 id="integration-title">Identity, liquidity,<br />and approval.</h2></div><p>Each part of the workflow leaves something you can inspect, from the agent’s ENS records to the USDC transfer on Sepolia.</p></div>
        <div className="protocol-grid">{protocols.map(({ icon: Icon, title, role, detail, href, action }) => <article className="paper protocol-card" key={title}>
          <div><span className="mini-icon"><Icon size={22} /></span><span className="eyebrow">{role}</span></div><h3>{title}</h3><p>{detail}</p><a className="text-action" href={href} target="_blank" rel="noreferrer">{action} <ArrowUpRight size={15} /></a>
        </article>)}</div>
        <div className="evidence-band"><div><div className="eyebrow"><Radio size={15} /> Ethereum Sepolia</div><h3>Inspect the on-chain evidence.</h3></div>
          <ul>{evidence.map(({ label, id, path, note }) => id && <li key={label}><a href={`${EXPLORER}/${path}/${id}`} target="_blank" rel="noreferrer"><span><strong>{label}</strong><small>{note}</small></span><span className="evidence-hash"><code>{shortAddress(id)}</code><ArrowUpRight size={17} /></span></a></li>)}</ul>
        </div>
      </div></section>

      <section className="site-width faq-section" id="questions" aria-labelledby="faq-title">
        <div><div className="eyebrow">Common questions</div><h2 id="faq-title">Using Runway Relay</h2></div>
        <div className="faq-list">{questions.map(({ question, answer }) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
      </section>

      <section className="site-width" aria-labelledby="cta-title"><div className="landing-cta">
        <div><h2 id="cta-title">Check your reserve.</h2><p>Start in Practice, or open the Sepolia workspace to review a live quote.</p></div>
        <Link href="/app" className="button button-ink button-large">Open workspace <ArrowUpRight size={20} /></Link>
      </div></section>

    </main>

    <footer className="site-footer"><div className="site-width footer-inner"><Brand />
      <nav aria-label="Footer"><Link href="/market">Fill Market</Link><a href="#workflow">Workflow</a><a href="#controls">Controls</a><a href="#integrations">Integrations</a><a href="#questions">FAQ</a></nav>
      <a href="https://github.com/Nakshatra05/runway-relay" target="_blank" rel="noreferrer" className="text-action"><GitBranch size={15} /> GitHub <ArrowUpRight size={15} /></a>
    </div></footer>
  </div>;
}
