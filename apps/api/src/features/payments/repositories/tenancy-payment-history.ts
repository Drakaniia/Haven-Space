import { accessiblePropertyClause } from '../../property-access/repositories/helpers';
import { DEFAULT_GRACE_DAYS, manilaToday, roundMoney, toDateOnly } from './helpers';
import { listSubmissionsForCharges } from './ledger';
import { formatCharge, type ChargeDto, type ChargeRow } from './types';
import { boarderName, numeric, type TenancyRow } from './tracker-derive';

export interface TenancyPaymentHistory {
  tenancy: {
    application_id: number;
    boarder_id: number;
    boarder_name: string;
    room_number: string;
    property_title: string;
    move_in_date: string;
    next_due_date: string | null;
    monthly_rent: number;
  };
  charges: ChargeDto[];
}

/** Full charge history for one tenancy, newest first (the row's expansion, D16). */
export async function listTenancyPaymentHistory(
  db: D1Database,
  landlordId: number,
  applicationId: number,
  today: string = manilaToday()
): Promise<TenancyPaymentHistory | null> {
  const tenancy = await db
    .prepare(
      `
        SELECT
          app.id AS application_id,
          app.boarder_id,
          app.next_due_date,
          COALESCE(app.confirmed_at, app.created_at) AS move_in_date,
          COALESCE(r.room_number, r.title) AS room_number,
          r.price AS room_price,
          pr.title AS property_title,
          u.first_name AS boarder_first_name,
          u.last_name AS boarder_last_name
        FROM applications app
        JOIN rooms r ON app.room_id = r.id
        JOIN properties pr ON r.property_id = pr.id
        JOIN users u ON app.boarder_id = u.id
        WHERE app.id = ?
          AND app.deleted_at IS NULL
          AND pr.deleted_at IS NULL
          AND ${accessiblePropertyClause('pr')}
      `
    )
    .bind(applicationId, landlordId, landlordId)
    .first<TenancyRow>();

  if (!tenancy) {
    return null;
  }

  const rows = await db
    .prepare(
      `
        SELECT
          pay.*,
          pr.title AS property_title,
          COALESCE(pr.late_fee_grace_days, ${DEFAULT_GRACE_DAYS}) AS grace_days,
          COALESCE(pr.late_fee_amount, 0) AS late_fee_amount,
          COALESCE(r.room_number, r.title) AS room_title
        FROM payments pay
        JOIN properties pr ON pay.property_id = pr.id
        LEFT JOIN rooms r ON pay.room_id = r.id
        WHERE pay.application_id = ?
          AND pr.deleted_at IS NULL
          AND ${accessiblePropertyClause('pr')}
        ORDER BY pay.due_date DESC, pay.id DESC
      `
    )
    .bind(applicationId, landlordId, landlordId)
    .all<ChargeRow>();

  const raw = rows.results ?? [];
  const submissions = await listSubmissionsForCharges(
    db,
    raw.map(charge => Number(charge.id))
  );

  return {
    tenancy: {
      application_id: Number(tenancy.application_id),
      boarder_id: Number(tenancy.boarder_id),
      boarder_name: boarderName(tenancy),
      room_number: tenancy.room_number ?? '',
      property_title: tenancy.property_title ?? '',
      move_in_date: toDateOnly(tenancy.move_in_date),
      next_due_date: tenancy.next_due_date ? toDateOnly(tenancy.next_due_date) : null,
      monthly_rent: roundMoney(numeric(tenancy.room_price)),
    },
    charges: raw.map(charge =>
      formatCharge(charge, today, submissions.get(Number(charge.id)) ?? [])
    ),
  };
}
