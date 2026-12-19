import { and, eq, isNull, lte, sql } from 'drizzle-orm';

import {
  DEPOSIT_ARRANGEMENTS,
  type DepositArrangement,
  type DepositLimits,
  type DepositPolicy,
} from '@haven-space/contracts/deposits';

import { depositPolicies, rooms, type Database } from '../../../db';
import { getAdminSettings } from '../../admin/repositories/admin-settings';
import { DepositError, limitViolations, normalizeArrangement } from './balance';

export async function getDepositLimits(db: Database): Promise<DepositLimits> {
  const s = await getAdminSettings(db);
  const num = (key: string, fallback: number) => {
    const value = Number(s[key]);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };

  return {
    enforced: s.ra9653_enforced === '1',
    rent_cap_cents: Math.round(num('ra9653_rent_cap_pesos', 10000) * 100),
    max_advance_months: num('ra9653_max_advance_months', 1),
    max_deposit_months: num('ra9653_max_deposit_months', 2),
  };
}

const emptyPolicy = (propertyId: number): DepositPolicy => ({
  property_id: propertyId,
  arrangement: 'none',
  security_deposit_cents: 0,
  advance_rent_cents: 0,
  description: '',
  rental_period_months: null,
  deposit_refundable: true,
  refund_conditions: '',
  permitted_deductions: [],
  allow_deposit_application: false,
  additional_terms: '',
  version: 0,
});

export async function getDepositPolicy(db: Database, propertyId: number): Promise<DepositPolicy> {
  const [row] = await db
    .select()
    .from(depositPolicies)
    .where(eq(depositPolicies.property_id, propertyId))
    .limit(1);

  if (!row) return emptyPolicy(propertyId);
  return {
    property_id: row.property_id,
    arrangement: row.arrangement as DepositArrangement,
    security_deposit_cents: row.security_deposit_cents,
    advance_rent_cents: row.advance_rent_cents,
    description: row.description,
    rental_period_months: row.rental_period_months,
    deposit_refundable: row.deposit_refundable,
    refund_conditions: row.refund_conditions,
    permitted_deductions: row.permitted_deductions,
    allow_deposit_application: row.allow_deposit_application,
    additional_terms: row.additional_terms,
    version: row.version,
  };
}

/** Cheapest live room at or under the rent cap, in centavos; null when RA 9653 covers no room. */
async function minCoveredRentCents(
  db: Database,
  propertyId: number,
  capCents: number
): Promise<number | null> {
  const [row] = await db
    .select({ min: sql<number | null>`MIN(${rooms.price})` })
    .from(rooms)
    .where(
      and(
        eq(rooms.property_id, propertyId),
        isNull(rooms.deleted_at),
        lte(rooms.price, capCents / 100)
      )
    );

  return row?.min == null ? null : Math.round(Number(row.min) * 100);
}

export type DepositPolicyInput = Omit<DepositPolicy, 'property_id' | 'version'>;

/** Upserts the property policy and bumps `version`; existing tenancies keep their snapshot. */
export async function saveDepositPolicy(
  db: Database,
  propertyId: number,
  input: DepositPolicyInput,
  userId: number
): Promise<DepositPolicy> {
  if (!(DEPOSIT_ARRANGEMENTS as readonly string[]).includes(input.arrangement)) {
    throw new DepositError(400, 'Pick a valid deposit arrangement');
  }
  const amounts = normalizeArrangement(input);
  if (amounts.arrangement === 'none') {
    amounts.security_deposit_cents = 0;
    amounts.advance_rent_cents = 0;
  }
  const limits = await getDepositLimits(db);
  const coveredRent = await minCoveredRentCents(db, propertyId, limits.rent_cap_cents);
  if (
    !input.deposit_refundable &&
    amounts.security_deposit_cents > 0 &&
    limits.enforced &&
    coveredRent !== null
  ) {
    throw new DepositError(
      422,
      'Covered security deposits must be refundable after permitted deductions'
    );
  }
  const problems = limitViolations(amounts, limits, coveredRent);
  if (problems.length > 0) throw new DepositError(422, problems.join('. '), 'ra9653_limit');

  const values = {
    ...input,
    ...amounts,
    permitted_deductions: input.permitted_deductions.map(d => d.trim()).filter(Boolean),
    updated_by: userId,
  };

  await db
    .insert(depositPolicies)
    .values({ property_id: propertyId, ...values })
    .onConflictDoUpdate({
      target: depositPolicies.property_id,
      set: { ...values, version: sql`${depositPolicies.version} + 1`, updated_at: sql`now()` },
    });

  return getDepositPolicy(db, propertyId);
}
