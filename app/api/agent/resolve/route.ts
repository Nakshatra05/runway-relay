import { NextRequest, NextResponse } from 'next/server';
import { normalize } from 'viem/ens';
import { resolveAgent } from '@/lib/chain';
import { agentNameSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const parsed = agentNameSchema.safeParse(request.nextUrl.searchParams.get('name'));
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid .eth name.' }, { status: 400 });
  try {
    normalize(parsed.data);
  } catch {
    return NextResponse.json({ error: 'That name is invalid under the ENS normalization rules.' }, { status: 400 });
  }
  try {
    return NextResponse.json(await resolveAgent(parsed.data));
  } catch {
    return NextResponse.json({ error: 'ENS resolution is temporarily unavailable.' }, { status: 503 });
  }
}
