import { getApiBaseUrl } from '../../shared/api/config';
import type {
  PaymentHistoryResponse,
  PaymentTrackerResponse,
} from '@haven-space/contracts/payments';
import { apiFetch, jsonOptions } from '../../shared/api/http';

const base = () => getApiBaseUrl();

export interface TrackerQuery {
  propertyId?: number | null;
  roomId?: number | null;
  month?: string | null;
  status?: string | null;
  dueFrom?: string | null;
  dueTo?: string | null;
  overdue?: boolean;
  needsReview?: boolean;
  search?: string | null;
}

function trackerQueryString(query: TrackerQuery): string {
  const params = new URLSearchParams();

  if (query.propertyId) params.set('propertyId', String(query.propertyId));
  if (query.roomId) params.set('roomId', String(query.roomId));
  if (query.month) params.set('month', query.month);
  if (query.status) params.set('status', query.status);
  if (query.dueFrom) params.set('dueFrom', query.dueFrom);
  if (query.dueTo) params.set('dueTo', query.dueTo);
  if (query.overdue) params.set('overdue', '1');
  if (query.needsReview) params.set('needsReview', '1');
  if (query.search) params.set('q', query.search);

  const queryString = params.toString();

  return queryString ? `?${queryString}` : '';
}

/** The monthly per-boarder tracker (spec `payments-tracker-redesign` §5.1). */
export function getPaymentTracker(
  token: string,
  query: TrackerQuery = {}
): Promise<PaymentTrackerResponse> {
  return apiFetch<PaymentTrackerResponse>(
    base(),
    `/api/landlord/payments/tracker${trackerQueryString(query)}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
}

/** One boarder's full charge history, for the tracker row's expansion (D16). */
export function getPaymentHistory(
  token: string,
  applicationId: number
): Promise<PaymentHistoryResponse> {
  return apiFetch<PaymentHistoryResponse>(
    base(),
    `/api/landlord/tenancies/${applicationId}/payment-history`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
}

/** R5 — the landlord's manual next due date edit. */
export function updateNextDueDate(
  token: string,
  applicationId: number,
  input: { next_due_date: string; confirm_past?: boolean }
): Promise<{ success: true; message: string; data: { next_due_date: string; shifted: boolean } }> {
  return apiFetch(
    base(),
    `/api/landlord/tenancies/${applicationId}/next-due-date`,
    jsonOptions(token, { method: 'PATCH', body: JSON.stringify(input) })
  );
}

/** D14 — the landlord's manual reminder, once per cycle. */
export function sendPaymentReminder(
  token: string,
  chargeId: number
): Promise<{ success: true; message: string }> {
  return apiFetch(
    base(),
    `/api/landlord/charges/${chargeId}/remind`,
    jsonOptions(token, { method: 'POST' })
  );
}
