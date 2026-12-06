import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight, LayoutDashboard, Radio } from 'lucide-react';
import { Brand } from '@/components/brand';
import { FillMarket } from '@/components/fill-market';
import deployment from '@/deployments/sepolia.json';
import market from '@/deployments/fill-market.json';
import type { MarketEvidence } from '@/lib/market-types';
import type { Deployment } from '@/lib/treasury';
import './market.css';

export const metadata: Metadata = {
  title: 'Fill Market · Runway Relay',
  description: 'Compare signed bids from ENS-named agents and approve an exact USDC treasury fill on Ethereum Sepolia.',
};

export default function MarketPage() {
  return <>
    <header className="site-header"><div className="site-width market-header">
      <Brand />
      <div className="market-links">
        <span className="pill pill-blue"><Radio size={13} /> Ethereum Sepolia</span>
        <Link className="button button-ink" href="/app"><LayoutDashboard size={16} /> <span>Workspace</span><ArrowUpRight size={14} /></Link>
      </div>
    </div></header>
    <main id="main" className="site-width market-main">
      <section className="market-intro" aria-labelledby="market-title">
        <h1 id="market-title">Fill <em>Market</em></h1>
        <p>Set the USDC you need and the most WETH you’ll spend. Two named agents compete to fill it. The winning agent gets paid after your treasury receives the exact amount.</p>
      </section>
      <FillMarket deployment={deployment as Deployment} evidence={market as MarketEvidence} />
    </main>
  </>;
}
