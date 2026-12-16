import { and, eq, sql } from 'drizzle-orm';

import {
  applications,
  conversationParticipants,
  conversations,
  messages,
  type Database,
} from '../../../db';
import { accessiblePropertyCondition } from '../../property-access/repositories';
import { formatLongDate, insertedId } from './helpers';
import type { ConversationRow, PendingLeaveRequestRow } from './types';

export async function findLeaveConversation(
  db: Database,
  propertyId: number,
  boarderId: number,
  landlordId: number
): Promise<ConversationRow | null> {
  const result = await db.execute(sql`
    SELECT c.id
    FROM conversations c
    JOIN conversation_participants cp1 ON c.id = cp1.conversation_id
    JOIN conversation_participants cp2 ON c.id = cp2.conversation_id
    WHERE c.property_id = ${propertyId}
      AND c.type = 'direct'
      AND cp1.user_id = ${boarderId}
      AND cp2.user_id = ${landlordId}
      AND cp1.is_active = true
      AND cp2.is_active = true
    LIMIT 1
  `);

  return (result.rows[0] as unknown as ConversationRow | undefined) ?? null;
}

export async function touchConversation(db: Database, conversationId: number): Promise<void> {
  await db
    .update(conversations)
    .set({ updated_at: sql`CURRENT_TIMESTAMP` })
    .where(eq(conversations.id, conversationId));
}

export async function createLeaveConversation(
  db: Database,
  title: string,
  propertyId: number,
  boarderId: number,
  landlordId: number
): Promise<number> {
  const [created] = await db
    .insert(conversations)
    .values({
      title,
      type: 'direct',
      property_id: propertyId,
      created_by: boarderId,
      is_system_thread: false,
    })
    .returning({ id: conversations.id });
  const conversationId = insertedId(created, 'Conversation');

  await db.insert(conversationParticipants).values([
    { conversation_id: conversationId, user_id: boarderId, role: 'boarder', is_active: true },
    { conversation_id: conversationId, user_id: landlordId, role: 'landlord', is_active: true },
  ]);

  return conversationId;
}

export async function createLeaveMessage(
  db: Database,
  conversationId: number,
  boarderId: number,
  messageText: string
): Promise<number> {
  const [created] = await db
    .insert(messages)
    .values({
      conversation_id: conversationId,
      sender_id: boarderId,
      message_text: messageText,
      has_attachment: false,
      is_read: false,
    })
    .returning({ id: messages.id });

  return insertedId(created, 'Message');
}

export async function submitLeaveRequest(
  db: Database,
  applicationId: number,
  boarderId: number,
  reason: string,
  leaveDate: string
): Promise<void> {
  // Keep the application active (status stays confirmed, no soft delete) so the
  // boarder's tenancy remains visible in a "pending approval" state; the room
  // stays occupied until the landlord approves the request.
  await db
    .update(applications)
    .set({
      leave_request_status: 'pending',
      leave_request_date: sql`CURRENT_DATE::text`,
      leave_request_reason: reason,
      intended_leave_date: leaveDate,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(eq(applications.id, applicationId), eq(applications.boarder_id, boarderId)));
}

export async function findPendingLeaveRequest(
  db: Database,
  applicationId: number,
  landlordId: number
): Promise<PendingLeaveRequestRow | null> {
  const result = await db.execute(sql`
    SELECT
      app.id,
      app.boarder_id,
      app.room_id,
      app.intended_leave_date,
      p.id AS property_id,
      p.landlord_id,
      p.title AS property_title,
      lu.first_name AS landlord_first_name,
      lu.last_name AS landlord_last_name,
      u.first_name,
      u.last_name
    FROM applications app
    JOIN rooms r ON app.room_id = r.id
    JOIN properties p ON r.property_id = p.id
    JOIN users lu ON p.landlord_id = lu.id
    JOIN users u ON app.boarder_id = u.id
    WHERE app.id = ${applicationId}
      AND app.leave_request_status = 'pending'
      AND app.status = 'confirmed'
      AND app.deleted_at IS NULL
      AND ${accessiblePropertyCondition(landlordId, 'p')}
    LIMIT 1
  `);

  return (result.rows[0] as unknown as PendingLeaveRequestRow | undefined) ?? null;
}

export function buildLeaveMessage(
  boarderName: string,
  propertyName: string,
  reason: string,
  leaveDate: string,
  message: string
): { text: string; formattedDate: string } {
  const formattedDate = formatLongDate(leaveDate);
  const text = [
    'LEAVE REQUEST',
    '',
    `Boarder: ${boarderName}`,
    `Property: ${propertyName}`,
    `Reason: ${reason}`,
    `Intended Leave Date: ${formattedDate}`,
    '',
    'Message:',
    message,
    '',
    '---',
    'This is an automated leave request notification.',
  ].join('\n');

  return { text, formattedDate };
}
