import { z } from 'zod';
import { HttpError } from '../auth.js';

export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new HttpError(400, `${first.path.join('.') || 'input'}: ${first.message}`, 'invalid');
  }
  return r.data;
}

export const id = z.coerce.number().int().positive();
export const idParam = z.object({ id });
export const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
export const timeStr = z.string().regex(/^\d{2}:\d{2}$/, 'expected HH:MM');
export const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'expected #RRGGBB');
export const shortText = z.string().trim().min(1).max(200);
export const longText = z.string().max(20000);
export const recurrence = z.object({
  freq: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
  interval: z.number().int().min(1).max(365).optional(),
  byweekday: z.array(z.number().int().min(0).max(6)).optional(),
  bymonthday: z.number().int().min(1).max(31).optional(),
});
export type Recurrence = z.infer<typeof recurrence>;
