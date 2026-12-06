import Link from 'next/link';

export function Brand({ dark = false }: { dark?: boolean }) {
  return <Link href="/" className={`brand${dark ? ' brand-dark' : ''}`} aria-label="Runway Relay home">
    <span className="brand-mark" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
        <path d="M3 17h4.5l8-10H21m-5-4 5 4-4 5M3 8h3l7 9h8" stroke="currentColor" strokeWidth="2.15" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
    <span>runway<span className="brand-accent"> relay</span></span>
  </Link>;
}
