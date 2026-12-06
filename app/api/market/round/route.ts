import { NextRequest, NextResponse } from 'next/server';
import { createMarketRound, MarketError } from '@/lib/market';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const amount = request.nextUrl.searchParams.get('amount') ?? '';
  const cap = request.nextUrl.searchParams.get('cap') ?? '';
  try {
    const round = await createMarketRound(amount, cap);
    return NextResponse.json(round, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof MarketError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: 'Sepolia could not price this funding request. Try again in a moment.' }, { status: 503 });
  }
}
