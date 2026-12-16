import { and, desc, eq, isNull, sql, type SQL } from 'drizzle-orm';

import type { AdminLandlordDocumentRow, AdminLandlordRow } from '@haven-space/contracts/admin';

import { addresses, landlordProfiles, properties, users, type Database } from '../../../db';
import {
  getVerificationProfile,
  isVerificationComplete,
  listVerificationDocuments,
  missingVerificationDocumentTypes,
  type VerificationDocumentRecord,
  type VerificationStatus,
} from '../../landlord/repositories/landlord-verification';

export interface LandlordLocationRow {
  address_line_1: string;
  city: string;
  province: string;
  latitude: number | null;
  longitude: number | null;
}

export interface AdminLandlordDetailRow extends AdminLandlordRow {
  property_locations: LandlordLocationRow[];
  verification_status: VerificationStatus;
  verification_note: string | null;
  documents_complete: boolean;
  missing_documents: string[];
  documents: AdminLandlordDocumentRow[];
}

function toAdminDocument(document: VerificationDocumentRecord): AdminLandlordDocumentRow {
  return {
    document_type: document.document_type,
    file_name: document.file_name,
    file_size: document.file_size,
    file_type: document.file_type,
    file_url: document.file_url,
    uploaded_at: document.uploaded_at,
  };
}

function clampLimit(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '', 10);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 50;
  }

  return Math.min(parsed, 100);
}

function offsetValue(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '', 10);

  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export async function listAdminLandlords(
  db: Database,
  status: string,
  limitParam: string | undefined,
  offsetParam: string | undefined
): Promise<AdminLandlordRow[]> {
  const limit = clampLimit(limitParam);
  const offset = offsetValue(offsetParam);
  const conditions: SQL[] = [eq(users.role, 'landlord'), isNull(users.deleted_at)];

  if (status === 'pending') {
    conditions.push(eq(users.is_verified, false));
  } else if (status === 'verified') {
    conditions.push(eq(users.is_verified, true));
  }

  const rows = await db
    .select({
      id: users.id,
      first_name: users.first_name,
      last_name: users.last_name,
      email: users.email,
      is_verified: users.is_verified,
      created_at: users.created_at,
      boarding_house_name: landlordProfiles.boarding_house_name,
    })
    .from(users)
    .leftJoin(landlordProfiles, eq(users.id, landlordProfiles.user_id))
    .where(and(...conditions))
    .orderBy(desc(users.created_at))
    .limit(limit)
    .offset(offset);

  return rows.map(row => ({
    ...row,
    is_verified: row.is_verified ? 1 : 0,
    boarding_house_name: row.boarding_house_name ?? null,
  }));
}

export async function getAdminLandlordDetail(
  db: Database,
  landlordId: number
): Promise<AdminLandlordDetailRow | null> {
  const [landlord] = await db
    .select({
      id: users.id,
      first_name: users.first_name,
      last_name: users.last_name,
      email: users.email,
      is_verified: users.is_verified,
      created_at: users.created_at,
      boarding_house_name: landlordProfiles.boarding_house_name,
    })
    .from(users)
    .leftJoin(landlordProfiles, eq(users.id, landlordProfiles.user_id))
    .where(and(eq(users.id, landlordId), eq(users.role, 'landlord'), isNull(users.deleted_at)))
    .limit(1);

  if (!landlord) {
    return null;
  }

  const locations = await db
    .select({
      address_line_1: addresses.address_line_1,
      city: addresses.city,
      province: addresses.province,
      latitude: addresses.latitude,
      longitude: addresses.longitude,
    })
    .from(addresses)
    .innerJoin(properties, eq(properties.address_id, addresses.id))
    .where(and(eq(properties.landlord_id, landlordId), isNull(properties.deleted_at)));

  // One extra round trip for the verification bundle: the admin review modal is a
  // single fetch, and the approve gate is computed server-side so the client cannot
  // disagree with what the decision endpoint enforces.
  const documents = await listVerificationDocuments(db, landlordId);
  const profile = await getVerificationProfile(db, landlordId);

  return {
    ...landlord,
    is_verified: landlord.is_verified ? 1 : 0,
    boarding_house_name: landlord.boarding_house_name ?? null,
    property_locations: locations,
    verification_status: profile.verification_status,
    verification_note: profile.note,
    documents_complete: isVerificationComplete(documents),
    missing_documents: missingVerificationDocumentTypes(documents),
    documents: documents.map(toAdminDocument),
  };
}

export async function updateLandlordVerification(
  db: Database,
  landlordId: number,
  action: 'approve' | 'reject'
): Promise<number> {
  const updated = await db
    .update(users)
    .set(
      action === 'approve'
        ? {
            is_verified: true,
            email_verified: true,
            account_status: 'active',
            updated_at: sql`CURRENT_TIMESTAMP`,
          }
        : {
            is_verified: false,
            updated_at: sql`CURRENT_TIMESTAMP`,
          }
    )
    .where(and(eq(users.id, landlordId), eq(users.role, 'landlord'), isNull(users.deleted_at)))
    .returning({ id: users.id });

  return updated.length;
}
