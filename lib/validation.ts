import { z } from 'zod';
import { isAddress } from 'viem';

const decimal = (digits: number, min: number, max: number) => z.string()
  .max(36)
  .regex(new RegExp(`^\\d+(?:\\.\\d{1,${digits}})?$`), 'Enter a decimal number.')
  .refine((value) => Number(value) >= min && Number(value) <= max, `Enter a value between ${min} and ${max}.`);

export const settingsSchema = z.object({
  target: decimal(6, 0.01, 1_000_000),
  cap: decimal(18, 0.000001, 100),
  slippage: decimal(2, 0.01, 2),
}).strict();

export const addressSchema = z.string().refine((value) => isAddress(value, { strict: false }), 'Enter a valid Ethereum address.');
export const agentNameSchema = z.string().trim().min(5).max(125)
  .refine((name) => name.toLowerCase().endsWith('.eth'), 'Enter a .eth name.');
