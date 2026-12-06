import { NextRequest, NextResponse } from 'next/server';
import { getAddress } from 'viem';
import { deployment, readTreasury } from '@/lib/chain';
import { addressSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const supplied = request.nextUrl.searchParams.get('account');
  const value = supplied || deployment.treasury;
  if (!value) return NextResponse.json({ deployment, snapshot: null });
  const parsed = addressSchema.safeParse(value);
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid Ethereum address.' }, { status: 400 });

  try {
    return NextResponse.json({ deployment, snapshot: await readTreasury(getAddress(parsed.data.toLowerCase())) });
  } catch {
    return NextResponse.json({ error: 'Sepolia balance data is temporarily unavailable.' }, { status: 503 });
  }
}
