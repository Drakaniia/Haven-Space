import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';

import { passwordResetRequests, users, type Database } from '../../../db';

export interface PasswordUserRow {
  id: number;
  email: string;
  password_hash: string | null;
  google_id: string | null;
}

export interface PasswordResetRow {
  id: number;
  user_id: number;
  email: string;
  reset_code: string;
  expires_at: number;
  attempts: number;
  is_used: boolean;
}

export async function findPasswordUserById(
  db: Database,
  userId: number
): Promise<PasswordUserRow | null> {
  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      password_hash: users.password_hash,
      google_id: users.google_id,
    })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deleted_at)))
    .limit(1);

  return row ?? null;
}

export async function findPasswordUserByEmail(
  db: Database,
  email: string
): Promise<PasswordUserRow | null> {
  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      password_hash: users.password_hash,
      google_id: users.google_id,
    })
    .from(users)
    .where(and(sql`lower(${users.email}) = lower(${email})`, isNull(users.deleted_at)))
    .limit(1);

  return row ?? null;
}

export async function updatePasswordHash(
  db: Database,
  userId: number,
  passwordHash: string
): Promise<number> {
  const rows = await db
    .update(users)
    .set({
      password_hash: passwordHash,
      password_updated_at: sql`CURRENT_TIMESTAMP`,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(eq(users.id, userId), isNull(users.deleted_at)))
    .returning({ id: users.id });

  return rows.length;
}

export async function findActivePasswordResetRequest(
  db: Database,
  userId: number,
  now: number
): Promise<{ id: number } | null> {
  const [row] = await db
    .select({ id: passwordResetRequests.id })
    .from(passwordResetRequests)
    .where(
      and(
        eq(passwordResetRequests.user_id, userId),
        eq(passwordResetRequests.is_used, false),
        gt(passwordResetRequests.expires_at, now)
      )
    )
    .orderBy(desc(passwordResetRequests.created_at))
    .limit(1);

  return row ?? null;
}

export async function upsertPasswordResetRequest(
  db: Database,
  input: { userId: number; email: string; resetCode: string; expiresAt: number; now: number }
): Promise<number> {
  const existing = await findActivePasswordResetRequest(db, input.userId, input.now);

  if (existing) {
    await db
      .update(passwordResetRequests)
      .set({
        reset_code: input.resetCode,
        expires_at: input.expiresAt,
        attempts: 0,
        updated_at: input.now,
      })
      .where(eq(passwordResetRequests.id, existing.id));

    return Number(existing.id);
  }

  const [row] = await db
    .insert(passwordResetRequests)
    .values({
      user_id: input.userId,
      email: input.email,
      reset_code: input.resetCode,
      expires_at: input.expiresAt,
      attempts: 0,
      is_used: false,
      created_at: input.now,
    })
    .returning({ id: passwordResetRequests.id });

  return Number(row?.id);
}

const passwordResetColumns = {
  id: passwordResetRequests.id,
  user_id: passwordResetRequests.user_id,
  email: passwordResetRequests.email,
  reset_code: passwordResetRequests.reset_code,
  expires_at: passwordResetRequests.expires_at,
  attempts: passwordResetRequests.attempts,
  is_used: passwordResetRequests.is_used,
};

export async function findPasswordResetByCode(
  db: Database,
  email: string,
  code: string
): Promise<PasswordResetRow | null> {
  const [row] = await db
    .select(passwordResetColumns)
    .from(passwordResetRequests)
    .where(
      and(
        sql`lower(${passwordResetRequests.email}) = lower(${email})`,
        eq(passwordResetRequests.reset_code, code),
        eq(passwordResetRequests.is_used, false)
      )
    )
    .orderBy(desc(passwordResetRequests.created_at))
    .limit(1);

  return row ?? null;
}

export async function findPasswordResetByIdAndEmail(
  db: Database,
  requestId: number,
  email: string
): Promise<PasswordResetRow | null> {
  const [row] = await db
    .select(passwordResetColumns)
    .from(passwordResetRequests)
    .where(
      and(
        eq(passwordResetRequests.id, requestId),
        sql`lower(${passwordResetRequests.email}) = lower(${email})`,
        eq(passwordResetRequests.is_used, false)
      )
    )
    .limit(1);

  return row ?? null;
}

export async function incrementPasswordResetAttempts(
  db: Database,
  requestId: number
): Promise<void> {
  await db
    .update(passwordResetRequests)
    .set({
      attempts: sql`${passwordResetRequests.attempts} + 1`,
      updated_at: Math.floor(Date.now() / 1000),
    })
    .where(eq(passwordResetRequests.id, requestId));
}

export async function markPasswordResetUsed(
  db: Database,
  requestId: number,
  usedAt: number
): Promise<void> {
  await db
    .update(passwordResetRequests)
    .set({
      is_used: true,
      used_at: usedAt,
      updated_at: usedAt,
    })
    .where(eq(passwordResetRequests.id, requestId));
}
