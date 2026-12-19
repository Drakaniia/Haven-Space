import type { DepositArrangement } from '@haven-space/contracts/deposits';
import type { JsonRecord } from '../../../lib/validation';
import { HttpError } from '../../../lib/http';
const str = (body: JsonRecord, key: string) =>
  typeof body[key] === 'string' ? (body[key] as string).trim() : '';
function cents(value: unknown) {
  if (value == null) return 0;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 2147483647)
    throw new HttpError(400, 'Invalid deposit or advance amount');
  return value;
}
export function parsePolicy(body: JsonRecord) {
  return {
    arrangement: str(body, 'arrangement') as DepositArrangement,
    security_deposit_cents: cents(body.security_deposit_cents),
    advance_rent_cents: cents(body.advance_rent_cents),
    description: str(body, 'description'),
    rental_period_months:
      typeof body.rental_period_months === 'number' && body.rental_period_months > 0
        ? Math.floor(body.rental_period_months)
        : null,
    deposit_refundable: body.deposit_refundable !== false,
    refund_conditions: str(body, 'refund_conditions'),
    permitted_deductions: Array.isArray(body.permitted_deductions)
      ? body.permitted_deductions.filter((d): d is string => typeof d === 'string')
      : [],
    allow_deposit_application: body.allow_deposit_application === true,
    additional_terms: str(body, 'additional_terms'),
  };
}
