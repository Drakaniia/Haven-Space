import { getApiBaseUrl } from '../../shared/api/config';
import { ApiRequestError, apiFetch, jsonOptions } from '../../shared/api/http';

/** Utility bills (issue #100): split a property bill per tenant, on top of payments. */

const base = () => getApiBaseUrl();

export const UTILITY_CATEGORIES = [
  'electricity',
  'water',
  'internet',
  'garbage',
  'maintenance',
  'other',
] as const;
export type UtilityCategory = (typeof UTILITY_CATEGORIES)[number];
export type ShareStatus = 'paid' | 'pending_verification' | 'overdue' | 'unpaid' | 'cancelled';

export interface UtilityBill {
  id: number;
  property_id: number;
  property_title?: string;
  category: UtilityCategory;
  title: string;
  description: string | null;
  total: number;
  total_cents: number;
  period_start: string;
  period_end: string;
  due_date: string;
  room_ids: number[];
  allocation_method: 'equal' | 'manual';
  collection_mode: 'app' | 'manual';
  image_url: string | null;
  status: 'draft' | 'published' | 'cancelled';
  cancel_reason: string | null;
  published_at: string | null;
  cancelled_at: string | null;
  created_at: string;
}

export interface BillSummary {
  total: number;
  collected: number;
  outstanding: number;
  included_count: number;
  excluded_count: number;
  paid_count: number;
  unpaid_count: number;
  pending_verification_count: number;
  overdue_count: number;
}

export interface ShareCharge {
  id: number;
  boarder_id: number;
  amount: number;
  status: string;
  due_date: string;
  paid_date: string | null;
  payment_method: string | null;
}

export interface BillTenant {
  boarder_id: number;
  boarder_name: string;
  room_id: number;
  room_number: string;
  included: number;
  exclusion_reason: string | null;
  amount: number;
  amount_cents: number;
  collected: number;
  status: ShareStatus;
  paid_cents: number;
  outstanding_cents: number;
  refund_due_cents: number;
  open_charge_id: number | null;
  charges: ShareCharge[];
}

export interface BillEvent {
  id: number;
  action: string;
  details: unknown;
  created_at: string;
  actor_name: string;
}

export interface BillDetail {
  bill: UtilityBill;
  tenants: BillTenant[];
  summary: BillSummary;
  events: BillEvent[];
}

export interface EligibleTenant {
  application_id: number;
  boarder_id: number;
  boarder_name: string;
  room_id: number;
  room_number: string;
  move_in: string;
  move_out: string | null;
  mid_period: boolean;
}

export interface TenantInput {
  boarder_id: number;
  included: boolean;
  exclusion_reason?: string | null;
  amount?: number;
  collected?: boolean;
}

export interface BillDraftInput {
  category: UtilityCategory;
  title: string;
  description?: string;
  total: number;
  period_start: string;
  period_end: string;
  due_date: string;
  room_ids: number[];
  allocation_method: 'equal' | 'manual';
  collection_mode: 'app' | 'manual';
  image_url?: string | null;
  tenants: TenantInput[];
}

export interface ShareChange {
  boarder_id: number;
  before: number;
  after: number;
  included_before: boolean;
  included_after: boolean;
  paid: number;
  refund_due: number;
  action: 'none' | 'new_share' | 'update_share' | 'extra_charge' | 'remove_share' | 'refund';
  blocked: boolean;
}

export type BillChangeInput = Partial<
  Pick<BillDraftInput, 'title' | 'description' | 'image_url' | 'category' | 'due_date' | 'total' | 'allocation_method' | 'tenants'>
>;

export interface BoarderBill extends UtilityBill {
  share: {
    amount: number;
    status: ShareStatus;
    paid: number;
    outstanding: number;
    refund_due: number;
    open_charge_id: number | null;
    charges: ShareCharge[];
  } | null;
  included_count: number;
}

type Ok<T> = { success: true; data: T };

export const listLandlordBills = (token: string, propertyId?: number | null) =>
  apiFetch<Ok<{ bills: Array<UtilityBill & { summary: BillSummary }> }>>(
    base(),
    `/api/landlord/utility-bills${propertyId ? `?propertyId=${propertyId}` : ''}`,
    jsonOptions(token)
  );

export const listEligibleTenants = (
  token: string,
  propertyId: number,
  query: { periodStart: string; periodEnd: string; roomIds: number[] }
) =>
  apiFetch<Ok<{ tenants: EligibleTenant[] }>>(
    base(),
    `/api/landlord/properties/${propertyId}/utility-bill-tenants?periodStart=${query.periodStart}&periodEnd=${query.periodEnd}&roomIds=${query.roomIds.join(',')}`,
    jsonOptions(token)
  );

export const getLandlordBill = (token: string, billId: number) =>
  apiFetch<Ok<BillDetail>>(base(), `/api/landlord/utility-bills/${billId}`, jsonOptions(token));

export const createBillDraft = (token: string, propertyId: number, input: BillDraftInput) =>
  apiFetch<Ok<BillDetail>>(
    base(),
    `/api/landlord/properties/${propertyId}/utility-bills`,
    jsonOptions(token, { method: 'POST', body: JSON.stringify(input) })
  );

export const updateBillDraft = (token: string, billId: number, input: BillDraftInput) =>
  apiFetch<Ok<BillDetail>>(
    base(),
    `/api/landlord/utility-bills/${billId}`,
    jsonOptions(token, { method: 'PATCH', body: JSON.stringify(input) })
  );

export const previewBillChange = (token: string, billId: number, input: BillChangeInput) =>
  apiFetch<Ok<{ changes: ShareChange[] }>>(
    base(),
    `/api/landlord/utility-bills/${billId}`,
    jsonOptions(token, { method: 'PATCH', body: JSON.stringify({ ...input, dry_run: true }) })
  );

export const applyBillChange = (token: string, billId: number, input: BillChangeInput) =>
  apiFetch<Ok<BillDetail>>(
    base(),
    `/api/landlord/utility-bills/${billId}`,
    jsonOptions(token, { method: 'PATCH', body: JSON.stringify(input) })
  );

export const deleteBillDraft = (token: string, billId: number) =>
  apiFetch<{ success: true }>(base(), `/api/landlord/utility-bills/${billId}`, jsonOptions(token, { method: 'DELETE' }));

export const publishBill = (token: string, billId: number, collectedOn?: string) =>
  apiFetch<Ok<BillDetail>>(
    base(),
    `/api/landlord/utility-bills/${billId}/publish`,
    jsonOptions(token, { method: 'POST', body: JSON.stringify({ collected_on: collectedOn }) })
  );

export const cancelBill = (token: string, billId: number, reason: string) =>
  apiFetch<Ok<BillDetail>>(
    base(),
    `/api/landlord/utility-bills/${billId}/cancel`,
    jsonOptions(token, { method: 'POST', body: JSON.stringify({ reason }) })
  );

export const markShareRefunded = (token: string, billId: number, boarderId: number) =>
  apiFetch<Ok<BillDetail>>(
    base(),
    `/api/landlord/utility-bills/${billId}/tenants/${boarderId}/refunded`,
    jsonOptions(token, { method: 'POST' })
  );

export async function uploadBillImage(token: string, propertyId: number, file: File): Promise<string> {
  const form = new FormData();
  form.append('proof', file);
  // Plain fetch: apiFetch forces a JSON Content-Type, which breaks multipart.
  const response = await fetch(`${base()}/api/landlord/properties/${propertyId}/utility-bill-image`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    credentials: 'include',
    body: form,
  });
  const body = (await response.json().catch(() => ({}))) as { error?: string; data?: { image_url?: string } };
  if (!response.ok || !body.data?.image_url) {
    throw new ApiRequestError(response.status, body.error ?? 'Failed to upload the bill image', body);
  }
  return body.data.image_url;
}

export const listBoarderBills = (token: string) =>
  apiFetch<Ok<{ bills: BoarderBill[] }>>(base(), '/api/boarder/utility-bills', jsonOptions(token));

export const SHARE_STATUS_LABEL: Record<ShareStatus, string> = {
  paid: 'Paid',
  pending_verification: 'Pending verification',
  overdue: 'Overdue',
  unpaid: 'Unpaid',
  cancelled: 'Cancelled',
};

export const peso = (value: number) =>
  `₱${value.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
