export interface MessageUserRow {
  id: number;
  role: string;
  account_status: string;
  first_name: string;
  last_name: string;
  avatar_url: string | null;
}

export interface InquiryPropertyRow {
  id: number;
  title: string;
  landlord_id: number;
}

export async function findMessageUser(
  db: D1Database,
  userId: number
): Promise<MessageUserRow | null> {
  const row = await db
    .prepare(
      `
        SELECT id, role, account_status, first_name, last_name, avatar_url
        FROM users
        WHERE id = ? AND deleted_at IS NULL
      `
    )
    .bind(userId)
    .first<MessageUserRow>();

  return row ?? null;
}

export async function findInquiryProperty(
  db: D1Database,
  propertyId: number
): Promise<InquiryPropertyRow | null> {
  const row = await db
    .prepare(
      `
        SELECT id, title, landlord_id FROM properties
        WHERE id = ? AND deleted_at IS NULL
      `
    )
    .bind(propertyId)
    .first<InquiryPropertyRow>();

  return row ?? null;
}

/**
 * Titles for the property chips a thread shows (R15): the thread's origin plus
 * every listing its messages reference, in one round trip.
 */
export async function listPropertyTitles(
  db: D1Database,
  propertyIds: number[]
): Promise<Array<{ id: number; title: string }>> {
  if (propertyIds.length === 0) {
    return [];
  }

  const rows = await db
    .prepare(
      `
        SELECT id, title FROM properties
        WHERE id IN (${propertyIds.map(() => '?').join(', ')})
      `
    )
    .bind(...propertyIds)
    .all<{ id: number; title: string }>();

  return rows.results ?? [];
}

/**
 * D25: a landlord may only open a thread with a boarder who is already tied to
 * them by an application (which is also how "their tenant" is modelled here).
 */
export async function landlordHasBoarderLink(
  db: D1Database,
  landlordId: number,
  boarderId: number
): Promise<boolean> {
  const row = await db
    .prepare(
      `
        SELECT id FROM applications
        WHERE landlord_id = ? AND boarder_id = ? AND deleted_at IS NULL
        LIMIT 1
      `
    )
    .bind(landlordId, boarderId)
    .first<{ id: number }>();

  return Boolean(row);
}
