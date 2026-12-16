import type { AmenityBillingModel } from '@haven-space/contracts/payments';
import { effectiveStatus, roundMoney } from './helpers';

export interface PaidAmenityDto {
  id: number;
  property_id: number;
  name: string;
  description: string | null;
  icon: string;
  billing_model: AmenityBillingModel;
  price: number;
  unit_label: string;
  is_metered: boolean;
  is_included: boolean;
  max_slots: number | null;
  active_slots: number;
  allow_boarder_request: boolean;
  is_active: boolean;
  created_at: string;
}

export interface TenancyAmenityDto {
  id: number;
  paid_amenity_id: number;
  amenity_name: string;
  amenity_icon: string;
  unit_label: string;
  application_id: number;
  property_id: number;
  boarder_id: number;
  boarder_name: string;
  room_id: number;
  room_title: string;
  status: string;
  quantity: number;
  unit_price_snapshot: number;
  billing_model_snapshot: AmenityBillingModel;
  next_bill_date: string | null;
  last_billed_date: string | null;
  notes: string | null;
  rejection_reason: string | null;
  created_at: string;
}

export interface AmenityUsageLogDto {
  id: number;
  paid_amenity_id: number;
  amenity_name: string;
  unit_label: string;
  is_metered: boolean;
  application_id: number;
  property_id: number;
  boarder_id: number;
  boarder_name: string;
  room_title: string;
  payment_id: number | null;
  payment_status: string | null;
  status: string;
  quantity: number;
  unit_price_snapshot: number;
  previous_reading: number | null;
  current_reading: number | null;
  total_amount: number;
  usage_date: string;
  notes: string | null;
  rejection_reason: string | null;
  created_at: string;
}

export interface AmenityBoarderSummary {
  application_id: number;
  boarder_id: number;
  boarder_name: string;
  room_id: number;
  room_title: string;
}

export interface CreatePaidAmenityInput {
  name: string;
  description?: string | null;
  icon?: string;
  billing_model: AmenityBillingModel;
  price: number;
  unit_label?: string;
  is_metered?: boolean;
  is_included?: boolean;
  max_slots?: number | null;
  allow_boarder_request?: boolean;
}

export class AmenityRuleError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface CatalogRow {
  id: number;
  property_id: number;
  name: string;
  description: string | null;
  icon: string;
  billing_model: string;
  price: number | string;
  unit_label: string;
  is_metered: boolean | number;
  is_included: boolean | number;
  max_slots: number | null;
  allow_boarder_request: boolean | number;
  is_active: boolean | number;
  active_slots: number | string;
  created_at: string;
}

export interface TenancyAmenityRow {
  id: number;
  paid_amenity_id: number;
  amenity_name: string;
  amenity_icon: string;
  unit_label: string;
  application_id: number;
  property_id: number;
  boarder_id: number;
  boarder_name: string;
  room_id: number;
  room_title: string;
  status: string;
  quantity: number;
  unit_price_snapshot: number | string;
  billing_model_snapshot: string;
  next_bill_date: string | null;
  last_billed_date: string | null;
  notes: string | null;
  rejection_reason: string | null;
  created_at: string;
}

export interface UsageLogRow {
  id: number;
  paid_amenity_id: number;
  amenity_name: string;
  unit_label: string;
  is_metered: boolean | number;
  application_id: number;
  property_id: number;
  boarder_id: number;
  boarder_name: string;
  room_title: string;
  payment_id: number | null;
  payment_stored_status: string | null;
  payment_due_date: string | null;
  grace_days: number | null;
  status: string;
  quantity: number | string;
  unit_price_snapshot: number | string;
  previous_reading: number | string | null;
  current_reading: number | string | null;
  total_amount: number | string;
  usage_date: string;
  notes: string | null;
  rejection_reason: string | null;
  created_at: string;
}

export interface ActiveTenancyRow {
  application_id: number;
  boarder_id: number;
  landlord_id: number;
  property_id: number;
  property_title: string;
  room_id: number;
  room_title: string;
  boarder_name: string;
  next_due_date: string | null;
  created_at: string;
}

export function formatCatalog(row: CatalogRow): PaidAmenityDto {
  return {
    id: Number(row.id),
    property_id: Number(row.property_id),
    name: row.name,
    description: row.description ?? null,
    icon: row.icon || 'sparkles',
    billing_model: row.billing_model as AmenityBillingModel,
    price: roundMoney(Number(row.price ?? 0)),
    unit_label: row.unit_label || 'unit',
    is_metered: Number(row.is_metered ?? 0) === 1,
    is_included: Number(row.is_included ?? 0) === 1,
    max_slots: row.max_slots !== null && row.max_slots !== undefined ? Number(row.max_slots) : null,
    active_slots: Number(row.active_slots ?? 0),
    allow_boarder_request: Number(row.allow_boarder_request ?? 1) === 1,
    is_active: Number(row.is_active ?? 1) === 1,
    created_at: row.created_at,
  };
}

export function formatSubscription(row: TenancyAmenityRow): TenancyAmenityDto {
  return {
    id: Number(row.id),
    paid_amenity_id: Number(row.paid_amenity_id),
    amenity_name: row.amenity_name,
    amenity_icon: row.amenity_icon || 'sparkles',
    unit_label: row.unit_label || 'unit',
    application_id: Number(row.application_id),
    property_id: Number(row.property_id),
    boarder_id: Number(row.boarder_id),
    boarder_name: row.boarder_name || 'Boarder',
    room_id: Number(row.room_id),
    room_title: row.room_title || 'Room',
    status: row.status,
    quantity: Number(row.quantity ?? 1),
    unit_price_snapshot: roundMoney(Number(row.unit_price_snapshot ?? 0)),
    billing_model_snapshot: row.billing_model_snapshot as AmenityBillingModel,
    next_bill_date: row.next_bill_date ?? null,
    last_billed_date: row.last_billed_date ?? null,
    notes: row.notes ?? null,
    rejection_reason: row.rejection_reason ?? null,
    created_at: row.created_at,
  };
}

export function formatUsageLog(row: UsageLogRow, today: string): AmenityUsageLogDto {
  const paymentStatus = row.payment_stored_status
    ? effectiveStatus(
        row.payment_stored_status,
        row.payment_due_date ?? today,
        Number(row.grace_days ?? 3),
        today
      )
    : null;

  return {
    id: Number(row.id),
    paid_amenity_id: Number(row.paid_amenity_id),
    amenity_name: row.amenity_name,
    unit_label: row.unit_label || 'unit',
    is_metered: Number(row.is_metered ?? 0) === 1,
    application_id: Number(row.application_id),
    property_id: Number(row.property_id),
    boarder_id: Number(row.boarder_id),
    boarder_name: row.boarder_name || 'Boarder',
    room_title: row.room_title || 'Room',
    payment_id: row.payment_id ? Number(row.payment_id) : null,
    payment_status: paymentStatus,
    status: row.status,
    quantity: roundMoney(Number(row.quantity ?? 0)),
    unit_price_snapshot: roundMoney(Number(row.unit_price_snapshot ?? 0)),
    previous_reading:
      row.previous_reading !== null && row.previous_reading !== undefined
        ? roundMoney(Number(row.previous_reading))
        : null,
    current_reading:
      row.current_reading !== null && row.current_reading !== undefined
        ? roundMoney(Number(row.current_reading))
        : null,
    total_amount: roundMoney(Number(row.total_amount ?? 0)),
    usage_date: row.usage_date,
    notes: row.notes ?? null,
    rejection_reason: row.rejection_reason ?? null,
    created_at: row.created_at,
  };
}
