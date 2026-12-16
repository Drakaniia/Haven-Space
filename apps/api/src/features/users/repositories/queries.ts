import { and, count, eq, isNull, sql } from 'drizzle-orm';

import { applications, users, type Database } from '../../../db';
import type { AuthUserRow, AuthenticatedUserRow, UserAccountRow } from './types';

export async function findAuthUserByEmail(
  db: Database,
  email: string
): Promise<AuthUserRow | null> {
  const [row] = await db
    .select({
      google_id: users.google_id,
      password_hash: users.password_hash,
    })
    .from(users)
    .where(and(sql`lower(${users.email}) = lower(${email})`, isNull(users.deleted_at)))
    .limit(1);

  return row ?? null;
}

const userAccountColumns = {
  id: users.id,
  first_name: users.first_name,
  last_name: users.last_name,
  email: users.email,
  password_hash: users.password_hash,
  google_id: users.google_id,
  role: users.role,
  is_verified: users.is_verified,
  email_verified: users.email_verified,
  account_status: users.account_status,
  boarder_status: users.boarder_status,
  phone_number: users.phone_number,
  avatar_url: users.avatar_url,
};

export async function findUserAccountByEmail(
  db: Database,
  email: string
): Promise<UserAccountRow | null> {
  const [row] = await db
    .select(userAccountColumns)
    .from(users)
    .where(and(sql`lower(${users.email}) = lower(${email})`, isNull(users.deleted_at)))
    .limit(1);

  return (row as UserAccountRow | undefined) ?? null;
}

export async function findUserAccountByGoogleId(
  db: Database,
  googleId: string
): Promise<UserAccountRow | null> {
  const [row] = await db
    .select(userAccountColumns)
    .from(users)
    .where(and(eq(users.google_id, googleId), isNull(users.deleted_at)))
    .limit(1);

  return (row as UserAccountRow | undefined) ?? null;
}

export async function findAuthenticatedUserById(
  db: Database,
  userId: number
): Promise<AuthenticatedUserRow | null> {
  const [row] = await db
    .select({
      id: users.id,
      role: users.role,
      is_verified: users.is_verified,
      email_verified: users.email_verified,
      account_status: users.account_status,
    })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deleted_at)))
    .limit(1);

  return (row as AuthenticatedUserRow | undefined) ?? null;
}

export async function findUserAccountById(
  db: Database,
  userId: number
): Promise<UserAccountRow | null> {
  const [row] = await db
    .select(userAccountColumns)
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deleted_at)))
    .limit(1);

  return (row as UserAccountRow | undefined) ?? null;
}

export async function determineBoarderStatus(db: Database, boarderId: number): Promise<string> {
  const [confirmed] = await db
    .select({ count: count() })
    .from(applications)
    .where(
      and(
        eq(applications.boarder_id, boarderId),
        eq(applications.status, 'confirmed'),
        isNull(applications.deleted_at)
      )
    );

  if (Number(confirmed?.count ?? 0) > 0) {
    return 'confirmed';
  }

  const [accepted] = await db
    .select({ count: count() })
    .from(applications)
    .where(
      and(
        eq(applications.boarder_id, boarderId),
        eq(applications.status, 'accepted'),
        isNull(applications.deleted_at)
      )
    );

  if (Number(accepted?.count ?? 0) > 0) {
    return 'accepted';
  }

  const [pending] = await db
    .select({ count: count() })
    .from(applications)
    .where(
      and(
        eq(applications.boarder_id, boarderId),
        eq(applications.status, 'pending'),
        isNull(applications.deleted_at)
      )
    );

  if (Number(pending?.count ?? 0) > 0) {
    return 'applied_pending';
  }

  const [any] = await db
    .select({ count: count() })
    .from(applications)
    .where(and(eq(applications.boarder_id, boarderId), isNull(applications.deleted_at)));

  return Number(any?.count ?? 0) > 0 ? 'rejected' : 'new';
}
