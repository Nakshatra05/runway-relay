import { NextRequest, NextResponse } from 'next/server';
import { getAddress, isAddressEqual } from 'viem';
import { z } from 'zod';
import { deployment, evaluateTreasury } from '@/lib/chain';
import { explainAssessment } from '@/lib/agent-advisory';
import { addressSchema, settingsSchema } from '@/lib/validation';

const requestSchema = z.object({ account: addressSchema, settings: settingsSchema }).strict();

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > 1_024) return NextResponse.json({ error: 'Assessment input is too large.' }, { status: 413 });
  let input: unknown;
  try {
    input = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Request must be valid JSON.' }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return NextResponse.json({ error: 'Check the treasury address and policy values.' }, { status: 400 });

  try {
    const account = getAddress(parsed.data.account.toLowerCase());
    const result = await evaluateTreasury(account, parsed.data.settings);
    const advisory = deployment.treasury && isAddressEqual(account, deployment.treasury)
      ? await explainAssessment(result, result.snapshot, parsed.data.settings) : null;
    return NextResponse.json(advisory && result.proposal
      ? { ...result, proposal: { ...result.proposal, advisory } } : result);
  } catch {
    return NextResponse.json({ error: 'A fresh quote could not be obtained for this target. Try a smaller Sepolia amount or retry shortly.' }, { status: 503 });
  }
}
