import { sql, type SQL } from 'drizzle-orm';

import type { Database } from '../../db';
import type { AuthenticatedUser } from '../../lib/auth';

type FileAccessCheck = (
  db: Database,
  user: AuthenticatedUser,
  file: { ownerId: number; key: string }
) => Promise<boolean>;

/**
 * Extra readers per upload purpose, on top of the owner and admins. Each feature adds
 * its rule here (e.g. the landlord who must see a payment proof).
 */
const purposeAccess: Record<string, FileAccessCheck> = {};

export function registerFileAccess(purpose: string, check: FileAccessCheck): void {
  purposeAccess[purpose] = check;
}

export async function canReadPrivateFile(
  db: Database,
  user: AuthenticatedUser,
  file: { purpose: string; ownerId: number },
  key: string
): Promise<boolean> {
  if (user.role === 'admin' || user.user_id === file.ownerId) {
    return true;
  }

  const check = purposeAccess[file.purpose];

  return check ? await check(db, user, { ownerId: file.ownerId, key }) : false;
}

const URL_SUFFIX = (key: string) => `%/files/private/${key}`;

async function exists(db: Database, query: SQL): Promise<boolean> {
  const result = await db.execute(query);

  return (result.rows?.length ?? 0) > 0;
}

/** Owner of a property or a landlord with active access to it (multi-landlord support). */
function managesProperty(userId: number, propertyColumn: SQL): SQL {
  return sql`(
    EXISTS (SELECT 1 FROM properties pr WHERE pr.id = ${propertyColumn} AND pr.landlord_id = ${userId})
    OR EXISTS (
      SELECT 1 FROM property_access pa
      WHERE pa.property_id = ${propertyColumn} AND pa.landlord_id = ${userId} AND pa.removed_at IS NULL
    )
  )`;
}

// A message image is readable by both sides of the thread it was sent in.
registerFileAccess('message', (db, user, file) =>
  exists(
    db,
    sql`
      SELECT 1 FROM message_attachments ma
      JOIN thread_messages tm ON tm.id = ma.message_id
      JOIN message_threads t ON t.id = tm.thread_id
      WHERE ma.file_url LIKE ${URL_SUFFIX(file.key)}
        AND (t.landlord_id = ${user.user_id} OR t.boarder_id = ${user.user_id})
      LIMIT 1`
  )
);

// A receipt is readable by the boarder and the landlords of the payment it backs.
registerFileAccess('payment-proof', async (db, user, file) => {
  const proofOwner = sql`(p.boarder_id = ${user.user_id} OR p.landlord_id = ${
    user.user_id
  } OR ${managesProperty(user.user_id, sql`p.property_id`)})`;

  return (
    (await exists(
      db,
      sql`
        SELECT 1 FROM payment_submissions ps
        JOIN payments p ON p.id = ps.payment_id
        WHERE ps.proof_url LIKE ${URL_SUFFIX(file.key)} AND ${proofOwner}
        LIMIT 1`
    )) ||
    (await exists(
      db,
      sql`
        SELECT 1 FROM utility_bills ub
        WHERE ub.image_url LIKE ${URL_SUFFIX(file.key)}
          AND (${managesProperty(user.user_id, sql`ub.property_id`)}
            OR EXISTS (
              SELECT 1 FROM utility_bill_tenants ubt
              WHERE ubt.bill_id = ub.id AND ubt.boarder_id = ${user.user_id}
            ))
        LIMIT 1`
    ))
  );
});

// Verification documents stay with the owner and admins (the default rule).

// A maintenance photo is readable by the request's boarder and its property's managers.
registerFileAccess('maintenance', (db, user, file) =>
  exists(
    db,
    sql`
      SELECT 1 FROM maintenance_photos mp
      JOIN maintenance_requests mr ON mr.id = mp.request_id
      WHERE mp.file_url LIKE ${URL_SUFFIX(file.key)}
        AND (mr.boarder_id = ${user.user_id} OR ${managesProperty(
      user.user_id,
      sql`mr.property_id`
    )})
      LIMIT 1`
  )
);
