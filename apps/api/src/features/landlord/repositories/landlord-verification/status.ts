import { sql } from 'drizzle-orm';

import { landlordProfiles, type Database } from '../../../../db';
import type { VerificationStatus } from './types';

/**
 * Writes the bundle status onto `landlord_profiles`, creating the profile row when a
 * landlord never completed onboarding. `approved`/`rejected` stamp the reviewer;
 * `pending`/`submitted` clear it.
 */
export async function setVerificationStatus(
  db: Database,
  userId: number,
  input: { status: VerificationStatus; note?: string | null; reviewedBy?: number | null }
): Promise<void> {
  const reviewed = input.status === 'approved' || input.status === 'rejected';

  if (reviewed) {
    await db
      .insert(landlordProfiles)
      .values({
        user_id: userId,
        verification_status: input.status,
        verification_note: input.note ?? null,
        verification_reviewed_at: sql`NOW()`,
        verification_reviewed_by: input.reviewedBy ?? null,
      })
      .onConflictDoUpdate({
        target: landlordProfiles.user_id,
        set: {
          verification_status: input.status,
          verification_note: input.note ?? null,
          verification_reviewed_at: sql`NOW()`,
          verification_reviewed_by: input.reviewedBy ?? null,
          updated_at: sql`NOW()`,
        },
      });

    return;
  }

  await db
    .insert(landlordProfiles)
    .values({
      user_id: userId,
      verification_status: input.status,
      verification_note: input.note ?? null,
      verification_reviewed_at: null,
      verification_reviewed_by: null,
    })
    .onConflictDoUpdate({
      target: landlordProfiles.user_id,
      set: {
        verification_status: input.status,
        verification_note: input.note ?? null,
        verification_reviewed_at: null,
        verification_reviewed_by: null,
        updated_at: sql`NOW()`,
      },
    });
}

/**
 * Stores an admin note without touching the bundle status — used by "request
 * documents", which nudges the landlord without discarding a prior rejection.
 */
export async function setVerificationNote(
  db: Database,
  userId: number,
  note: string | null
): Promise<void> {
  await db
    .insert(landlordProfiles)
    .values({
      user_id: userId,
      verification_status: 'pending',
      verification_note: note,
    })
    .onConflictDoUpdate({
      target: landlordProfiles.user_id,
      set: {
        verification_note: note,
        updated_at: sql`NOW()`,
      },
    });
}
