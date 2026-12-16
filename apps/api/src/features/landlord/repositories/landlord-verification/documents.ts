import { and, eq, isNull, sql } from 'drizzle-orm';

import { landlordProfiles, landlordVerificationDocuments, type Database } from '../../../../db';
import { setVerificationStatus } from './status';
import {
  pdfCapableViewDocumentTypes,
  verificationDocumentHints,
  verificationDocumentLabels,
  verificationDocumentTypes,
  type LandlordVerificationState,
  type VerificationDocumentRecord,
  type VerificationDocumentSlot,
  type VerificationDocumentType,
  type VerificationStatus,
} from './types';

interface VerificationDocumentRow {
  document_type: string;
  file_url: string;
  file_key: string | null;
  file_name: string;
  file_size: number | null;
  file_type: string | null;
  uploaded_at: string;
}

function toRecord(row: VerificationDocumentRow): VerificationDocumentRecord {
  return {
    document_type: row.document_type as VerificationDocumentType,
    file_url: row.file_url,
    file_key: row.file_key,
    file_name: row.file_name,
    file_size: row.file_size === null ? null : Number(row.file_size),
    file_type: row.file_type,
    uploaded_at: row.uploaded_at,
  };
}

function normalizeStatus(value: string | null | undefined): VerificationStatus {
  return value === 'submitted' || value === 'approved' || value === 'rejected' ? value : 'pending';
}

/** All four slots in a fixed order, with missing ones rendered as placeholders. */
export function buildVerificationSlots(
  documents: VerificationDocumentRecord[]
): VerificationDocumentSlot[] {
  const byType = new Map(documents.map(document => [document.document_type, document]));

  return verificationDocumentTypes.map(type => {
    const document = byType.get(type);

    return {
      document_type: type,
      label: verificationDocumentLabels[type],
      hint: verificationDocumentHints[type],
      accepts_pdf: pdfCapableViewDocumentTypes.includes(type),
      submitted: Boolean(document),
      file_name: document?.file_name ?? null,
      file_size: document?.file_size ?? null,
      file_type: document?.file_type ?? null,
      file_url: document?.file_url ?? null,
      uploaded_at: document?.uploaded_at ?? null,
    };
  });
}

export function missingVerificationDocumentTypes(
  documents: VerificationDocumentRecord[]
): VerificationDocumentType[] {
  const present = new Set(documents.map(document => document.document_type));

  return verificationDocumentTypes.filter(type => !present.has(type));
}

export function isVerificationComplete(documents: VerificationDocumentRecord[]): boolean {
  return missingVerificationDocumentTypes(documents).length === 0;
}

export async function listVerificationDocuments(
  db: Database,
  userId: number
): Promise<VerificationDocumentRecord[]> {
  const rows = await db
    .select({
      document_type: landlordVerificationDocuments.document_type,
      file_url: landlordVerificationDocuments.file_url,
      file_key: landlordVerificationDocuments.file_key,
      file_name: landlordVerificationDocuments.file_name,
      file_size: landlordVerificationDocuments.file_size,
      file_type: landlordVerificationDocuments.file_type,
      uploaded_at: landlordVerificationDocuments.uploaded_at,
    })
    .from(landlordVerificationDocuments)
    .where(
      and(
        eq(landlordVerificationDocuments.user_id, userId),
        isNull(landlordVerificationDocuments.deleted_at)
      )
    );

  return rows.map(toRecord);
}

export async function findVerificationDocument(
  db: Database,
  userId: number,
  documentType: VerificationDocumentType
): Promise<VerificationDocumentRecord | null> {
  const [row] = await db
    .select({
      document_type: landlordVerificationDocuments.document_type,
      file_url: landlordVerificationDocuments.file_url,
      file_key: landlordVerificationDocuments.file_key,
      file_name: landlordVerificationDocuments.file_name,
      file_size: landlordVerificationDocuments.file_size,
      file_type: landlordVerificationDocuments.file_type,
      uploaded_at: landlordVerificationDocuments.uploaded_at,
    })
    .from(landlordVerificationDocuments)
    .where(
      and(
        eq(landlordVerificationDocuments.user_id, userId),
        eq(landlordVerificationDocuments.document_type, documentType),
        isNull(landlordVerificationDocuments.deleted_at)
      )
    )
    .limit(1);

  return row ? toRecord(row) : null;
}

export async function getVerificationProfile(
  db: Database,
  userId: number
): Promise<{
  verification_status: VerificationStatus;
  note: string | null;
  reviewed_at: string | null;
}> {
  const [row] = await db
    .select({
      verification_status: landlordProfiles.verification_status,
      verification_note: landlordProfiles.verification_note,
      verification_reviewed_at: landlordProfiles.verification_reviewed_at,
    })
    .from(landlordProfiles)
    .where(eq(landlordProfiles.user_id, userId))
    .limit(1);

  return {
    verification_status: normalizeStatus(row?.verification_status),
    note: row?.verification_note ?? null,
    reviewed_at: row?.verification_reviewed_at ?? null,
  };
}

/** The full landlord-facing view: bundle status plus every slot in fixed order. */
export async function getLandlordVerificationState(
  db: Database,
  userId: number
): Promise<LandlordVerificationState> {
  const documents = await listVerificationDocuments(db, userId);
  const profile = await getVerificationProfile(db, userId);

  return {
    verification_status: profile.verification_status,
    note: profile.note,
    reviewed_at: profile.reviewed_at,
    documents_complete: isVerificationComplete(documents),
    missing_documents: missingVerificationDocumentTypes(documents),
    slots: buildVerificationSlots(documents),
  };
}

/**
 * Records a freshly uploaded file for one slot: soft-deletes the previous live row
 * and resets the bundle to `pending`, because a changed submission must be reviewed
 * again. Callers pass the previous row (when there was one) so they can delete the
 * orphaned UploadThing file.
 */
export async function upsertVerificationDocument(
  db: Database,
  input: {
    userId: number;
    documentType: VerificationDocumentType;
    fileUrl: string;
    fileKey: string | null;
    fileName: string;
    fileSize: number | null;
    fileType: string | null;
  }
): Promise<void> {
  await db
    .update(landlordVerificationDocuments)
    .set({
      deleted_at: sql`NOW()`,
      updated_at: sql`NOW()`,
    })
    .where(
      and(
        eq(landlordVerificationDocuments.user_id, input.userId),
        eq(landlordVerificationDocuments.document_type, input.documentType),
        isNull(landlordVerificationDocuments.deleted_at)
      )
    );

  await db.insert(landlordVerificationDocuments).values({
    user_id: input.userId,
    document_type: input.documentType,
    file_url: input.fileUrl,
    file_key: input.fileKey,
    file_name: input.fileName,
    file_size: input.fileSize,
    file_type: input.fileType,
  });

  await setVerificationStatus(db, input.userId, { status: 'pending' });
}

export async function removeVerificationDocument(
  db: Database,
  userId: number,
  documentType: VerificationDocumentType
): Promise<void> {
  await db
    .update(landlordVerificationDocuments)
    .set({
      deleted_at: sql`NOW()`,
      updated_at: sql`NOW()`,
    })
    .where(
      and(
        eq(landlordVerificationDocuments.user_id, userId),
        eq(landlordVerificationDocuments.document_type, documentType),
        isNull(landlordVerificationDocuments.deleted_at)
      )
    );

  await setVerificationStatus(db, userId, { status: 'pending' });
}
