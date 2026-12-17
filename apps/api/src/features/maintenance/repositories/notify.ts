import type { MaintenancePriority } from '@haven-space/contracts/maintenance';

import type { Database } from '../../../db';
import { insertNotification } from '../../payments/repositories/notify';
import { propertyManagerIds } from './writes';

interface RequestRef {
  id: number;
  reference: string;
  title: string;
  propertyId: number;
}

const landlordRoute = (id: number) => `/landlord/maintenance?request=${id}`;
const boarderRoute = (id: number) => `/boarder/maintenance?request=${id}`;

/** New request: managers get one row, urgent ones get an additional distinct alert. */
export async function notifyManagersOfNew(
  db: Database,
  req: RequestRef,
  actorId: number,
  boarderName: string,
  priority: MaintenancePriority
): Promise<void> {
  const managers = (await propertyManagerIds(db, req.propertyId)).filter(id => id !== actorId);
  const metadata = { request_id: req.id, route: landlordRoute(req.id) };

  for (const userId of managers) {
    await insertNotification(db, {
      userId,
      type: 'maintenance_new',
      title: `New maintenance request ${req.reference}`,
      message: `${boarderName} reported: ${req.title}`,
      metadata,
    });

    if (priority === 'urgent') {
      await insertNotification(db, {
        userId,
        type: 'maintenance_urgent',
        title: `Urgent maintenance request ${req.reference}`,
        message: `${boarderName} marked "${req.title}" as urgent.`,
        metadata,
      });
    }
  }
}

export async function notifyManagersOfComment(
  db: Database,
  req: RequestRef,
  actorId: number,
  authorName: string
): Promise<void> {
  const managers = (await propertyManagerIds(db, req.propertyId)).filter(id => id !== actorId);

  for (const userId of managers) {
    await insertNotification(db, {
      userId,
      type: 'maintenance_comment',
      title: `New comment on ${req.reference}`,
      message: `${authorName} commented on "${req.title}".`,
      metadata: { request_id: req.id, route: landlordRoute(req.id) },
    });
  }
}

export async function notifyBoarderOfComment(
  db: Database,
  req: RequestRef,
  boarderId: number | null,
  authorName: string
): Promise<void> {
  if (!boarderId) return;

  await insertNotification(db, {
    userId: boarderId,
    type: 'maintenance_comment',
    title: `New reply on ${req.reference}`,
    message: `${authorName} replied to "${req.title}".`,
    metadata: { request_id: req.id, route: boarderRoute(req.id) },
  });
}

const STATUS_LABEL: Record<string, string> = {
  acknowledged: 'acknowledged',
  in_progress: 'in progress',
  resolved: 'resolved',
  rejected: 'rejected',
};

export async function notifyBoarderOfStatus(
  db: Database,
  req: RequestRef,
  boarderId: number | null,
  status: string,
  note: string | null
): Promise<void> {
  if (!boarderId || !STATUS_LABEL[status]) return;

  await insertNotification(db, {
    userId: boarderId,
    type: 'maintenance_status',
    title: `Request ${req.reference} is ${STATUS_LABEL[status]}`,
    message:
      status === 'rejected' && note ? `"${req.title}" was rejected: ${note}` : `"${req.title}"`,
    metadata: { request_id: req.id, status, route: boarderRoute(req.id) },
  });
}
