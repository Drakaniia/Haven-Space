import { notifications, type Database } from '../../../db';

/**
 * Payment notification inserts.
 *
 * Notification rows are written inline at each call site elsewhere in the
 * codebase; the payments feature has seven senders, so they share one helper
 * instead of copy-pasting the INSERT seven times.
 */
export interface PaymentNotificationInput {
  userId: number;
  type: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
}

export async function insertNotification(
  db: Database,
  input: PaymentNotificationInput
): Promise<void> {
  await db.insert(notifications).values({
    user_id: input.userId,
    type: input.type,
    title: input.title,
    message: input.message,
    metadata: input.metadata ?? {},
  });
}
