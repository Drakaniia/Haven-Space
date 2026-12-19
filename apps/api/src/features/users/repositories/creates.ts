import { and, eq, isNull, ne, sql } from 'drizzle-orm';

import { landlordProfiles, users, type Database } from '../../../db';
import type {
  CreateGoogleUserInput,
  CreateLandlordProfileInput,
  CreateUserInput,
  GoogleIdentityInput,
  UserAccountRow,
} from './types';

function requireInsertedId(row: { id: number } | undefined, label: string): number {
  const id = Number(row?.id);

  if (!Number.isFinite(id) || id <= 0) {
    throw new Error(`${label} insert did not return an ID`);
  }

  return id;
}

export async function createUserAccount(db: Database, input: CreateUserInput): Promise<number> {
  const [row] = await db
    .insert(users)
    .values({
      first_name: input.firstName,
      last_name: input.lastName,
      email: input.email,
      password_hash: input.passwordHash,
      role: input.role,
      is_verified: Boolean(input.isVerified),
      email_verified: Boolean(input.emailVerified),
      account_status: input.accountStatus,
      boarder_status: input.boarderStatus,
      phone_number: input.phoneNumber ?? null,
    })
    .returning({ id: users.id });

  return requireInsertedId(row, 'User');
}

export async function createGoogleUserAccount(
  db: Database,
  input: CreateGoogleUserInput
): Promise<UserAccountRow> {
  const [row] = await db
    .insert(users)
    .values({
      first_name: input.firstName,
      last_name: input.lastName,
      email: input.email,
      password_hash: '',
      google_id: input.googleId,
      google_picture: input.googlePicture,
      role: input.role,
      is_verified: Boolean(input.isVerified),
      email_verified: Boolean(input.emailVerified),
      account_status: input.accountStatus,
      boarder_status: input.boarderStatus,
      avatar_url: input.googlePicture,
      phone_number: input.phoneNumber,
    })
    .returning();

  requireInsertedId(row, 'Google user');
  return { ...row!, role: input.role };
}

export async function updateGoogleIdentity(
  db: Database,
  userId: number,
  input: GoogleIdentityInput
): Promise<number> {
  const rows = await db
    .update(users)
    .set({
      google_id: input.googleId,
      google_picture: input.googlePicture,
      avatar_url: sql`COALESCE(${users.avatar_url}, ${input.googlePicture})`,
      email_verified: true,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(eq(users.id, userId), isNull(users.deleted_at)))
    .returning({ id: users.id });

  return rows.length;
}

/**
 * Promote a bootstrap admin (see `lib/bootstrap-admin`). Any password set before
 * the promotion is cleared: password sign-ups are never email-verified, so it may
 * belong to whoever registered the address first. The admin signs in with Google,
 * or sets a new password through the forgot-password flow. No-op for admins.
 */
export async function promoteToAdmin(db: Database, userId: number): Promise<number> {
  const rows = await db
    .update(users)
    .set({
      role: 'admin',
      is_verified: true,
      email_verified: true,
      boarder_status: null,
      password_hash: '',
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(eq(users.id, userId), ne(users.role, 'admin'), isNull(users.deleted_at)))
    .returning({ id: users.id });

  return rows.length;
}

export async function createLandlordProfile(
  db: Database,
  input: CreateLandlordProfileInput
): Promise<number> {
  const [row] = await db
    .insert(landlordProfiles)
    .values({
      user_id: input.userId,
      boarding_house_name: input.boardingHouseName,
      boarding_house_description: input.boardingHouseDescription,
      city: input.city,
      province: input.province,
      property_type: 'Single unit',
      total_rooms: 1,
      available_rooms: 1,
    })
    .returning({ id: landlordProfiles.id });

  return requireInsertedId(row, 'Landlord profile');
}
