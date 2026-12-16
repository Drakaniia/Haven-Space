export interface ApplicationListRow {
  id: number;
  boarder_id: number;
  landlord_id: number;
  room_id: number;
  message: string | null;
  status: string;
  payment_method: string | null;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  room_title: string | null;
  room_price: number;
  property_title: string;
  property_address: string;
  property_id: number;
  first_name: string;
  last_name: string;
  email?: string | null;
  landlord_email?: string | null;
  /** Set on joint applications (issue #101); siblings share it. */
  roommate_proposal_id: number | null;
  roommate_name: string | null;
}

export interface ApplicationDetailRow {
  id: number;
  boarder_id: number;
  landlord_id: number;
  room_id: number;
  message: string | null;
  status: string;
  roommate_proposal_id: number | null;
  roommate_name: string | null;
  payment_method: string | null;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  room_title: string | null;
  room_price: number;
  property_title: string;
  property_address: string;
  property_description: string | null;
  latitude: number | null;
  longitude: number | null;
  property_id: number;
  boarder_first_name: string;
  boarder_last_name: string;
  boarder_email: string | null;
  boarder_avatar: string | null;
  landlord_first_name: string;
  landlord_last_name: string;
  landlord_email: string | null;
  landlord_avatar: string | null;
}

export interface ApplicationRoomRow {
  id: number;
  property_id: number;
  landlord_id: number;
  status: string;
  capacity: number | null;
  occupied: number | null;
  /** 1 when the property is published by its landlord and approved by an admin. */
  is_public: number;
}

export interface ExistingApplicationRow {
  id: number;
  status: string;
  deleted_at: string | null;
}

import { accessiblePropertyClause } from '../../property-access/repositories';

function propertyAddressExpression(): string {
  return `a.address_line_1 || ', ' || a.city || ', ' || a.province`;
}

/** The other roommate on a joint application, by name (issue #101). */
const roommateNameColumn = `
  (
    SELECT ru.first_name || ' ' || ru.last_name
    FROM applications sib
    JOIN users ru ON ru.id = sib.boarder_id
    WHERE app.roommate_proposal_id IS NOT NULL
      AND sib.roommate_proposal_id = app.roommate_proposal_id
      AND sib.id <> app.id
      AND sib.deleted_at IS NULL
    LIMIT 1
  ) AS roommate_name
`;

export async function listBoarderApplications(
  db: D1Database,
  boarderId: number
): Promise<ApplicationListRow[]> {
  const result = await db
    .prepare(
      `
        SELECT
          app.*,
          r.title as room_title,
          r.price as room_price,
          p.title as property_title,
          ${propertyAddressExpression()} as property_address,
          p.id as property_id,
          u.first_name,
          u.last_name,
          u.email as landlord_email,
          ${roommateNameColumn}
        FROM applications app
        JOIN rooms r ON app.room_id = r.id
        JOIN properties p ON r.property_id = p.id
        JOIN addresses a ON p.address_id = a.id
        JOIN users u ON p.landlord_id = u.id
        WHERE app.boarder_id = ?
          AND app.deleted_at IS NULL
        ORDER BY app.created_at DESC
      `
    )
    .bind(boarderId)
    .all<ApplicationListRow>();

  return result.results ?? [];
}

export async function listLandlordApplications(
  db: D1Database,
  landlordId: number
): Promise<ApplicationListRow[]> {
  const result = await db
    .prepare(
      `
        SELECT
          app.*,
          r.title as room_title,
          r.price as room_price,
          p.title as property_title,
          ${propertyAddressExpression()} as property_address,
          p.id as property_id,
          u.first_name,
          u.last_name,
          u.email,
          ${roommateNameColumn}
        FROM applications app
        JOIN rooms r ON app.room_id = r.id
        JOIN properties p ON r.property_id = p.id
        JOIN addresses a ON p.address_id = a.id
        JOIN users u ON app.boarder_id = u.id
        WHERE app.deleted_at IS NULL
          AND ${accessiblePropertyClause('p')}
        ORDER BY app.created_at DESC
      `
    )
    .bind(landlordId, landlordId)
    .all<ApplicationListRow>();

  return result.results ?? [];
}

export async function findApplicationById(
  db: D1Database,
  applicationId: number
): Promise<ApplicationDetailRow | null> {
  return await db
    .prepare(
      `
        SELECT
          app.*,
          r.title as room_title,
          r.price as room_price,
          p.title as property_title,
          ${propertyAddressExpression()} as property_address,
          p.description as property_description,
          a.latitude,
          a.longitude,
          r.property_id,
          ub.first_name as boarder_first_name,
          ub.last_name as boarder_last_name,
          ub.email as boarder_email,
          NULL as boarder_avatar,
          ul.first_name as landlord_first_name,
          ul.last_name as landlord_last_name,
          ul.email as landlord_email,
          NULL as landlord_avatar,
          ${roommateNameColumn}
        FROM applications app
        JOIN rooms r ON app.room_id = r.id
        JOIN properties p ON r.property_id = p.id
        JOIN addresses a ON p.address_id = a.id
        JOIN users ub ON app.boarder_id = ub.id
        JOIN users ul ON app.landlord_id = ul.id
        WHERE app.id = ?
          AND app.deleted_at IS NULL
        LIMIT 1
      `
    )
    .bind(applicationId)
    .first<ApplicationDetailRow>();
}

export async function findApplicationRoom(
  db: D1Database,
  roomId: number
): Promise<ApplicationRoomRow | null> {
  return await db
    .prepare(
      `
        SELECT r.id, r.property_id, p.landlord_id, r.status, r.capacity, r.occupied,
               CASE
                 WHEN p.listing_moderation_status = 'published'
                  AND p.status IN ('available', 'active')
                 THEN 1 ELSE 0
               END AS is_public
        FROM rooms r
        JOIN properties p ON p.id = r.property_id
        WHERE r.id = ?
          AND r.deleted_at IS NULL
          AND p.deleted_at IS NULL
        LIMIT 1
      `
    )
    .bind(roomId)
    .first<ApplicationRoomRow>();
}

export async function findExistingApplicationForRoom(
  db: D1Database,
  boarderId: number,
  roomId: number
): Promise<ExistingApplicationRow | null> {
  return await db
    .prepare(
      `
        SELECT id, status, deleted_at
        FROM applications
        WHERE boarder_id = ?
          AND room_id = ?
        ORDER BY deleted_at IS NOT NULL ASC, id DESC
        LIMIT 1
      `
    )
    .bind(boarderId, roomId)
    .first<ExistingApplicationRow>();
}

/** Live applications sharing a roommate proposal — a joint application's members. */
export async function listLinkedApplications(
  db: D1Database,
  proposalId: number
): Promise<{ id: number; boarder_id: number; status: string }[]> {
  const result = await db
    .prepare(
      `
        SELECT id, boarder_id, status FROM applications
        WHERE roommate_proposal_id = ? AND deleted_at IS NULL
        ORDER BY id
      `
    )
    .bind(proposalId)
    .all<{ id: number; boarder_id: number; status: string }>();

  return result.results ?? [];
}
