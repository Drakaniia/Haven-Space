import { errorResponse } from '../../../lib/http';
import type { JsonRecord } from '../../../lib/validation';
import { AmenityRuleError } from '../repositories/amenity-types';

import { isoDate, trimmed } from './shared';

export function handleAmenityError(error: unknown): Response {
  if (error instanceof AmenityRuleError) {
    return errorResponse(error.status, error.message, { code: error.code });
  }

  throw error;
}

export function optionalIsoDate(body: JsonRecord, field: string): string | null | undefined {
  const raw = trimmed(body, field);

  if (!raw) {
    return undefined;
  }

  const parsed = isoDate(raw);

  return parsed ?? null;
}
