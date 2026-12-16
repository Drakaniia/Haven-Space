import { and, count, eq, isNull, sql } from 'drizzle-orm';

import { applications, boarderProfiles, landlordProfiles, type Database } from '../../../db';

export interface BoarderProfileRow {
  id: number;
  user_id: number;
  bio: string;
  occupation: string;
  move_in_date: string;
  onboarding_dismissed_at: string | null;
  onboarding_completed_at: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  search_preferences: unknown;
}

export interface LandlordProfile {
  id: number;
  user_id: number;
  boarding_house_name: string;
  boarding_house_description: string;
  property_type: string;
  total_rooms: number;
  available_rooms: number;
  welcome_message: string;
  house_rules_file_url: string | null;
  house_rules_file_name: string | null;
  house_rules_file_size: number | null;
  business_bio: string | null;
  stripe_connect_id: string | null;
  verification_status: string;
  created_at: string;
  updated_at: string;
}

const boarderProfileColumns = {
  id: boarderProfiles.id,
  user_id: boarderProfiles.user_id,
  bio: boarderProfiles.bio,
  occupation: boarderProfiles.occupation,
  move_in_date: boarderProfiles.move_in_date,
  onboarding_dismissed_at: boarderProfiles.onboarding_dismissed_at,
  onboarding_completed_at: boarderProfiles.onboarding_completed_at,
  emergency_contact_name: boarderProfiles.emergency_contact_name,
  emergency_contact_phone: boarderProfiles.emergency_contact_phone,
  search_preferences: boarderProfiles.search_preferences,
};

export async function ensureLandlordProfile(db: Database, userId: number): Promise<void> {
  await db
    .insert(landlordProfiles)
    .values({ user_id: userId })
    .onConflictDoNothing({ target: landlordProfiles.user_id });
}

export async function ensureBoarderProfile(
  db: Database,
  userId: number
): Promise<BoarderProfileRow> {
  const [existing] = await db
    .select(boarderProfileColumns)
    .from(boarderProfiles)
    .where(eq(boarderProfiles.user_id, userId))
    .limit(1);

  if (existing) {
    return existing;
  }

  await db
    .insert(boarderProfiles)
    .values({ user_id: userId })
    .onConflictDoNothing({ target: boarderProfiles.user_id });

  const [created] = await db
    .select(boarderProfileColumns)
    .from(boarderProfiles)
    .where(eq(boarderProfiles.user_id, userId))
    .limit(1);

  if (!created) {
    throw new Error('Failed to create boarder profile');
  }

  return created;
}

export async function hasAcceptedApplication(db: Database, userId: number): Promise<boolean> {
  const [row] = await db
    .select({ count: count() })
    .from(applications)
    .where(
      and(
        eq(applications.boarder_id, userId),
        eq(applications.status, 'accepted'),
        isNull(applications.deleted_at)
      )
    );

  return Number(row?.count ?? 0) > 0;
}

export async function updateBoarderOnboardingAction(
  db: Database,
  userId: number,
  action: string
): Promise<void> {
  if (action === 'dismiss') {
    await db
      .update(boarderProfiles)
      .set({
        onboarding_dismissed_at: sql`CURRENT_TIMESTAMP`,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(eq(boarderProfiles.user_id, userId));
    return;
  }

  if (action === 'complete') {
    await db
      .update(boarderProfiles)
      .set({
        onboarding_completed_at: sql`CURRENT_TIMESTAMP`,
        updated_at: sql`CURRENT_TIMESTAMP`,
      })
      .where(eq(boarderProfiles.user_id, userId));
  }
}

export async function updateBoarderOnboardingData(
  db: Database,
  userId: number,
  step: string,
  data: Record<string, unknown>
): Promise<void> {
  if (step !== 'profile' && step !== 'preferences') return;

  const patch: Record<string, unknown> = {};
  if (data.bio !== undefined) patch.bio = data.bio;
  if (data.occupation !== undefined) patch.occupation = data.occupation;
  if (data.moveInDate !== undefined) patch.move_in_date = data.moveInDate;
  if (data.emergencyContactName !== undefined) {
    patch.emergency_contact_name = data.emergencyContactName;
  }
  if (data.emergencyContactPhone !== undefined) {
    patch.emergency_contact_phone = data.emergencyContactPhone;
  }
  if (data.searchPreferences !== undefined) {
    patch.search_preferences = data.searchPreferences;
  }

  if (Object.keys(patch).length === 0) return;

  await db
    .update(boarderProfiles)
    .set({
      ...patch,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(boarderProfiles.user_id, userId));
}

export async function updateLandlordOnboardingData(
  db: Database,
  userId: number,
  step: string,
  data: Record<string, unknown>
): Promise<void> {
  if (step !== 'profile' && step !== 'property' && step !== 'verification') return;

  const patch: Record<string, unknown> = {};
  if (data.businessName !== undefined) patch.boarding_house_name = data.businessName;
  if (data.description !== undefined) patch.boarding_house_description = data.description;
  if (data.bio !== undefined) patch.business_bio = data.bio;
  if (data.contactNumber !== undefined) patch.contact_number = data.contactNumber;
  if (data.city !== undefined) patch.city = data.city;
  if (data.stripeConnectId !== undefined) patch.stripe_connect_id = data.stripeConnectId;
  if (data.verificationStatus !== undefined) patch.verification_status = data.verificationStatus;
  if (data.totalRooms !== undefined) patch.total_rooms = data.totalRooms;
  if (data.availableRooms !== undefined) patch.available_rooms = data.availableRooms;

  if (Object.keys(patch).length === 0) return;

  await db
    .update(landlordProfiles)
    .set({
      ...patch,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(eq(landlordProfiles.user_id, userId));
}
