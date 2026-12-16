import { and, eq, isNull, sql } from 'drizzle-orm';

import { landlordProfiles, users, type Database } from '../../../db';

export interface UserProfileRow {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  phone_number: string | null;
  avatar_url: string | null;
  role: 'boarder' | 'landlord' | 'admin';
  is_verified: boolean;
  email_verified: boolean;
  account_status: string;
  boarder_status: string | null;
  city: string | null;
  province: string | null;
  /** True when the account has a real password hash (Google signups store ''). */
  has_password: boolean;
  /** True when the account is linked to a Google identity. */
  google_connected: boolean;
  password_updated_at: string | null;
  created_at: string;
  updated_at: string;
}

export async function findUserProfileById(
  db: Database,
  userId: number
): Promise<UserProfileRow | null> {
  const [row] = await db
    .select({
      id: users.id,
      first_name: users.first_name,
      last_name: users.last_name,
      email: users.email,
      phone_number: users.phone_number,
      avatar_url: users.avatar_url,
      role: users.role,
      is_verified: users.is_verified,
      email_verified: users.email_verified,
      account_status: users.account_status,
      boarder_status: users.boarder_status,
      has_password: sql<boolean>`${users.password_hash} <> ''`,
      google_connected: sql<boolean>`${users.google_id} IS NOT NULL`,
      password_updated_at: users.password_updated_at,
      city: landlordProfiles.city,
      province: landlordProfiles.province,
      created_at: users.created_at,
      updated_at: users.updated_at,
    })
    .from(users)
    .leftJoin(landlordProfiles, eq(landlordProfiles.user_id, users.id))
    .where(and(eq(users.id, userId), isNull(users.deleted_at)))
    .limit(1);

  return (row as UserProfileRow | undefined) ?? null;
}

export async function updateUserProfile(
  db: Database,
  userId: number,
  role: UserProfileRow['role'],
  input: {
    firstName: string;
    lastName: string;
    phoneNumber: string | null;
    city: string | null;
    province: string | null;
  }
): Promise<void> {
  await db
    .update(users)
    .set({
      first_name: input.firstName,
      last_name: input.lastName,
      phone_number: input.phoneNumber,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(eq(users.id, userId), isNull(users.deleted_at)));

  // City/province live on the landlord profile (only relevant for landlords).
  if (role === 'landlord') {
    await db
      .insert(landlordProfiles)
      .values({
        user_id: userId,
        city: input.city,
        province: input.province,
      })
      .onConflictDoUpdate({
        target: landlordProfiles.user_id,
        set: {
          city: input.city,
          province: input.province,
          updated_at: sql`CURRENT_TIMESTAMP`,
        },
      });
  }
}

export async function updateUserAvatarUrl(
  db: Database,
  userId: number,
  avatarUrl: string
): Promise<void> {
  await db
    .update(users)
    .set({
      avatar_url: avatarUrl,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(eq(users.id, userId), isNull(users.deleted_at)));
}
