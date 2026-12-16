import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';

import { applications, properties, rooms, users, type Database } from '../../../db';
import {
  paymentSummariesForApplications,
  type BoarderPaymentSnapshot,
} from '../../payments/repositories';
import { accessiblePropertyCondition, requireInsertedId } from '../../property-access/repositories';

export interface LandlordBoarderRow {
  application_id: number;
  id: number;
  first_name: string;
  last_name: string;
  email: string | null;
  phone_number: string | null;
  avatar_url: string | null;
  room_id: number | null;
  room_title: string | null;
  rent: number | null;
  deposit: number | null;
  move_in_date: string | null;
  application_message: string | null;
  leave_request_status: string | null;
  leave_request_date: string | null;
  intended_leave_date: string | null;
  leave_request_reason: string | null;
  approved_at: string | null;
  approved_by_name: string | null;
}

export interface LandlordBoarderListItem {
  id: number;
  application_id: number;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  room_id: number | null;
  room_title: string | null;
  rent: number;
  deposit: number;
  move_in_date: string | null;
  application_message: string | null;
  status: string;
  leave_request_status: string;
  leave_request_date: string | null;
  intended_leave_date: string | null;
  leave_request_reason: string | null;
  payment_status: string;
  payment_due_day: number;
  last_payment_date: string | null;
  /** Open charges on this application; a non-zero amount blocks leave approval. */
  outstanding_amount: number;
  approved_at: string | null;
  approved_by_name: string | null;
}

export interface BoarderUserIdentityRow {
  id: number;
}

export interface BoarderApplicationIdentityRow {
  id: number;
  room_id: number;
}

export interface CreateManualBoarderInput {
  firstName: string;
  lastName: string;
  email: string;
}

export interface CreateBoarderApplicationInput {
  boarderId: number;
  landlordId: number;
  roomId: number;
  moveInDate: string;
}

export interface UpdateBoarderInput {
  firstName: string;
  lastName: string;
  email: string;
}

function numeric(value: number | string | null | undefined): number {
  const parsed = Number(value ?? 0);

  return Number.isFinite(parsed) ? parsed : 0;
}

function boarderStatus(row: LandlordBoarderRow): string {
  if (row.leave_request_status === 'pending') {
    return 'leaving';
  }

  if (row.leave_request_status === 'approved') {
    return 'leaving_approved';
  }

  return 'active';
}

/**
 * `payment` comes from the real ledger (spec `payments-feature` F5). Without a
 * snapshot — a tenancy that never generated charges — the row reports `none`
 * rather than claiming the rent is paid.
 */
export function formatLandlordBoarder(
  row: LandlordBoarderRow,
  payment?: BoarderPaymentSnapshot
): LandlordBoarderListItem {
  return {
    id: Number(row.id),
    application_id: Number(row.application_id),
    first_name: row.first_name,
    last_name: row.last_name,
    email: row.email ?? null,
    phone: row.phone_number ?? null,
    avatar_url: row.avatar_url ?? null,
    room_id: row.room_id === null || row.room_id === undefined ? null : Number(row.room_id),
    room_title: row.room_title ?? null,
    rent: numeric(row.rent),
    deposit: numeric(row.deposit),
    move_in_date: row.move_in_date ?? null,
    application_message: row.application_message ?? null,
    status: boarderStatus(row),
    leave_request_status: row.leave_request_status ?? 'none',
    leave_request_date: row.leave_request_date ?? null,
    intended_leave_date: row.intended_leave_date ?? null,
    leave_request_reason: row.leave_request_reason ?? null,
    payment_status: payment?.payment_status ?? 'none',
    payment_due_day: payment?.payment_due_day ?? 0,
    last_payment_date: payment?.last_payment_date ?? null,
    outstanding_amount: payment?.outstanding_total ?? 0,
    approved_at: row.approved_at ?? null,
    approved_by_name: row.approved_by_name ?? null,
  };
}

export async function listLandlordBoarders(
  db: Database,
  propertyId: number,
  _landlordId: number
): Promise<LandlordBoarderListItem[]> {
  const rows = await db
    .select({
      application_id: applications.id,
      id: users.id,
      first_name: users.first_name,
      last_name: users.last_name,
      email: users.email,
      phone_number: users.phone_number,
      avatar_url: users.avatar_url,
      room_id: applications.room_id,
      room_title: sql<string | null>`COALESCE(${rooms.room_number}, ${rooms.title})`,
      rent: rooms.price,
      deposit: rooms.deposit,
      move_in_date: applications.created_at,
      application_message: applications.message,
      leave_request_status: applications.leave_request_status,
      leave_request_date: applications.leave_request_date,
      intended_leave_date: applications.intended_leave_date,
      leave_request_reason: applications.leave_request_reason,
      approved_at: applications.approved_at,
      approved_by_name: applications.approved_by_name,
    })
    .from(applications)
    .innerJoin(users, eq(applications.boarder_id, users.id))
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .where(
      and(
        eq(rooms.property_id, propertyId),
        inArray(applications.status, ['accepted', 'approved', 'confirmed']),
        isNull(applications.deleted_at),
        isNull(users.deleted_at),
        isNull(rooms.deleted_at)
      )
    )
    .orderBy(desc(applications.created_at));

  const summaries = await paymentSummariesForApplications(
    db,
    rows.map(row => Number(row.application_id))
  );

  return rows.map(row => formatLandlordBoarder(row, summaries.get(Number(row.application_id))));
}

export async function findBoarderUserByEmail(
  db: Database,
  email: string
): Promise<BoarderUserIdentityRow | null> {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(sql`lower(${users.email}) = lower(${email})`, isNull(users.deleted_at)))
    .limit(1);

  return row ?? null;
}

export async function createManualBoarderUser(
  db: Database,
  input: CreateManualBoarderInput
): Promise<number> {
  const [row] = await db
    .insert(users)
    .values({
      first_name: input.firstName,
      last_name: input.lastName,
      email: input.email,
      role: 'boarder',
      is_verified: false,
      email_verified: false,
      account_status: 'active',
      boarder_status: 'accepted',
    })
    .returning({ id: users.id });

  return requireInsertedId(row, 'Boarder user');
}

export async function createManualBoarderApplication(
  db: Database,
  input: CreateBoarderApplicationInput
): Promise<number> {
  const [row] = await db
    .insert(applications)
    .values({
      boarder_id: input.boarderId,
      landlord_id: input.landlordId,
      room_id: input.roomId,
      message: '',
      status: 'accepted',
      created_at: input.moveInDate,
    })
    .returning({ id: applications.id });

  return requireInsertedId(row, 'Boarder application');
}

export async function findLandlordBoarderApplication(
  db: Database,
  boarderId: number,
  _landlordId: number,
  propertyId: number
): Promise<BoarderApplicationIdentityRow | null> {
  const [row] = await db
    .select({
      id: applications.id,
      room_id: applications.room_id,
    })
    .from(applications)
    .innerJoin(rooms, eq(applications.room_id, rooms.id))
    .where(
      and(
        eq(applications.boarder_id, boarderId),
        inArray(applications.status, ['accepted', 'approved', 'confirmed']),
        isNull(applications.deleted_at),
        eq(rooms.property_id, propertyId)
      )
    )
    .limit(1);

  return row ?? null;
}

export async function updateBoarderUser(
  db: Database,
  boarderId: number,
  input: UpdateBoarderInput
): Promise<void> {
  await db
    .update(users)
    .set({
      first_name: input.firstName,
      last_name: input.lastName,
      email: input.email,
      updated_at: sql`NOW()`,
    })
    .where(and(eq(users.id, boarderId), isNull(users.deleted_at)));
}

export async function updateBoarderApplication(
  db: Database,
  applicationId: number,
  roomId: number,
  moveInDate: string
): Promise<void> {
  await db
    .update(applications)
    .set({
      room_id: roomId,
      created_at: moveInDate,
      updated_at: sql`NOW()`,
    })
    .where(eq(applications.id, applicationId));
}

export async function updateBoarderRoomPricing(
  db: Database,
  roomId: number,
  propertyId: number,
  rent: number,
  deposit: number
): Promise<void> {
  await db
    .update(rooms)
    .set({
      price: rent,
      deposit,
      updated_at: sql`NOW()`,
    })
    .where(and(eq(rooms.id, roomId), eq(rooms.property_id, propertyId)));
}

export async function softDeleteLandlordBoarderApplications(
  db: Database,
  boarderId: number,
  landlordId: number
): Promise<number> {
  // The delete route has no property id, so scope the removal to applications
  // whose room belongs to a property the caller owns or shares.
  const updated = await db
    .update(applications)
    .set({
      deleted_at: sql`NOW()`,
      updated_at: sql`NOW()`,
    })
    .where(
      and(
        eq(applications.boarder_id, boarderId),
        inArray(applications.status, ['accepted', 'approved', 'confirmed']),
        isNull(applications.deleted_at),
        sql`${applications.room_id} IN (
          SELECT r.id
          FROM rooms r
          JOIN properties p ON r.property_id = p.id
          WHERE ${accessiblePropertyCondition(landlordId, 'p')}
        )`
      )
    )
    .returning({ id: applications.id });

  return updated.length;
}
