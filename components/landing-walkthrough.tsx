'use client';

import { useState } from 'react';
import { ArrowRight, CircleCheck, ScanLine, ShieldCheck, Wallet } from 'lucide-react';

const stages = [
  {
    title: 'Check the reserve', heading: 'See the payroll shortfall.', icon: ScanLine,
    description: 'Run a check against the USDC funding target. Runway Relay reads the reserve and available WETH, then compares the shortfall with the funding policy.',
    state: 'Below target', tone: 'yellow', value: '$1,750.00', label: 'Funding gap',
    rows: [['USDC in reserve', '$8,250.00'], ['Payroll target', '$10,000.00'], ['Next action', 'Prepare a quote']],
  },
  {
    title: 'Review the top-up', heading: 'Know the terms before signing.', icon: ShieldCheck,
    description: 'Review the exact USDC output and the most WETH the swap can spend. The owner signs the proposed transaction in their wallet within the approval window.',
    state: 'Needs signature', tone: 'blue', value: '1,750 USDC', label: 'Exact output',
    rows: [['Route', 'WETH → USDC'], ['Maximum input', '0.5098 WETH'], ['Authorized by', 'Treasury owner']],
  },
  {
    title: 'Confirm settlement', heading: 'Verify that funds arrived.', icon: CircleCheck,
    description: 'The broadcaster sends the signed transaction through the governed account. Runway Relay checks for the expected USDC transfer in the receipt before marking the top-up settled.',
    state: 'Settled', tone: 'green', value: '$10,000.00', label: 'Updated reserve',
    rows: [['Funding gap', '$0.00'], ['USDC received', '1,750 USDC'], ['Evidence', 'Transaction receipt']],
  },
] as const;

export function LandingWalkthrough() {
  const [selected, setSelected] = useState(0);
  const stage = stages[selected];

  return <div className="walkthrough paper">
    <div className="walkthrough-steps" role="group" aria-label="Walkthrough stage">
      {stages.map(({ title, icon: Icon }, index) => <button
        key={title}
        type="button"
        aria-pressed={selected === index}
        aria-controls="walkthrough-detail"
        onClick={() => setSelected(index)}
      ><Icon size={19} /><span>{title}</span><ArrowRight className="walkthrough-arrow" size={17} aria-hidden="true" /></button>)}
    </div>

    <div className="walkthrough-detail" id="walkthrough-detail" aria-live="polite">
      <div className="walkthrough-copy"><h3>{stage.heading}</h3><p>{stage.description}</p></div>
      <div className="walkthrough-example">
        <div className="walkthrough-example-top"><span><Wallet size={17} /> <span>Practice example</span></span><span className={`pill pill-${stage.tone}`}>{stage.state}</span></div>
        <div className="walkthrough-value"><span>{stage.label}</span><strong>{stage.value}</strong></div>
        <dl>{stage.rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </div>
    </div>
  </div>;
}
