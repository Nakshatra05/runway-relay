import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { Hex } from 'viem';
import { broadcastApproval, prepareApproval, prepareMarketApproval, RelayError, settlementStatus } from '@/lib/relay';
import { MarketError } from '@/lib/market';
import { signedOfferSchema } from '@/lib/market-types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const decimal = (precision: number) => z.string().max(29).regex(new RegExp(`^\\d+(?:\\.\\d{1,${precision}})?$`));
const intent = z.discriminatedUnion('action', [
  z.object({ action: z.literal('prepare'), amountOut: decimal(6), maxIn: decimal(18), target: decimal(6), expiresAt: z.number().int() }).strict(),
  z.object({ action: z.literal('prepareMarket'), offer: signedOfferSchema }).strict(),
  z.object({ action: z.literal('broadcast'), packet: z.string().max(7_000), signature: z.string().regex(/^0x[0-9a-f]{130}$/i) }).strict(),
]);

function responseError(error: unknown) {
  if (error instanceof RelayError || error instanceof MarketError) return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json({ error: 'Sepolia could not complete this request. Check the transaction before retrying.' }, { status: 503 });
}

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > 8_500) return NextResponse.json({ error: 'Request is too large.' }, { status: 413 });
  let input: unknown;
  try { input = JSON.parse(raw); }
  catch { return NextResponse.json({ error: 'Request must be valid JSON.' }, { status: 400 }); }
  const parsed = intent.safeParse(input);
  if (!parsed.success) return NextResponse.json({ error: 'Check the approval details and try again.' }, { status: 400 });
  try {
    const data = parsed.data;
    if (data.action === 'prepare') return NextResponse.json(await prepareApproval(data.amountOut, data.maxIn, data.target, data.expiresAt));
    if (data.action === 'prepareMarket') return NextResponse.json(await prepareMarketApproval(data.offer));
    return NextResponse.json(await broadcastApproval(data.packet, data.signature as Hex));
  } catch (error) { return responseError(error); }
}

export async function GET(request: NextRequest) {
  const hash = request.nextUrl.searchParams.get('hash') ?? '';
  const expected = request.nextUrl.searchParams.get('amount') ?? '';
  if (!/^0x[0-9a-f]{64}$/i.test(hash) || !/^\d{1,12}$/.test(expected) || BigInt(expected) <= 0n) {
    return NextResponse.json({ error: 'Transaction hash and positive output amount are required.' }, { status: 400 });
  }
  try { return NextResponse.json(await settlementStatus(hash as Hex, BigInt(expected))); }
  catch (error) { return responseError(error); }
}
