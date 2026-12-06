import { NextResponse } from 'next/server';
import { deployment, resolveAgent } from '@/lib/chain';
import { CHAIN_ID } from '@/lib/treasury';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!deployment.agentName) return NextResponse.json({ error: 'No ENS agent identity is configured.' }, { status: 404 });
  try {
    const identity = await resolveAgent(deployment.agentName);
    const verified = Boolean(identity.address && identity.address.toLowerCase() === deployment.broadcaster?.toLowerCase());
    return NextResponse.json({ ...identity, verified, chainId: CHAIN_ID, treasury: deployment.treasury, capabilities: ['read-reserve', 'quote-exact-output'], approval: 'treasury-owner-eip712' });
  } catch {
    return NextResponse.json({ error: 'The agent identity is temporarily unavailable.' }, { status: 503 });
  }
}
