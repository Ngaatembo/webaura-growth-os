import { z } from 'zod';

// Form fields. The UI sends '' for "left blank", which is stored as NULL.
const blankToNull = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? null : value);

export const text = (max: number) => z.preprocess(blankToNull, z.string().trim().max(max).nullish());
export const required = (max: number) => z.string().trim().min(1).max(max);
export const money = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() !== '' ? Number(value) : blankToNull(value)),
  z.number().finite().min(0).max(1e12).nullish(),
);
export const date = z.preprocess(
  blankToNull,
  z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'must be a date')
    .transform((value) => new Date(value).toISOString())
    .nullish(),
);
export const url = z.preprocess(
  blankToNull,
  z
    .string()
    .trim()
    .max(2048)
    .url()
    .refine((value) => /^https?:\/\//i.test(value), 'must start with http:// or https://')
    .nullish(),
);
export const email = z.string().trim().toLowerCase().email().max(254);
export const optionalEmail = z.preprocess(blankToNull, email.nullish());
export const id = z.string().min(3).max(64);
export const optionalId = z.preprocess(blankToNull, id.nullish());
export const password = z.string().min(8).max(200);

// International format only. Guessing a country code would message a stranger.
export const phone = z.preprocess(
  (value) => (typeof value === 'string' ? value.replace(/[\s().-]/g, '') || null : value),
  z.string().regex(/^\+[1-9]\d{7,14}$/, 'must be in international format, for example +263771234567').nullish(),
);
export const jsonObject = z.record(z.unknown()).refine((value) => JSON.stringify(value).length <= 32_768, 'is too large');
