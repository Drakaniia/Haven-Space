import { and, eq, inArray, isNull, sql } from 'drizzle-orm';

import { addresses, properties, rooms, type Database } from '../../../../db';
import { accessiblePropertyCondition } from '../../../property-access/repositories/index.js';
import type {
  CreateLandlordPropertyInput,
  CreateLandlordPropertyAliasInput,
  UpdateLandlordAddressInput,
  UpdateLandlordPropertyInput,
} from './properties-types.js';
import { requireInsertedId } from './properties-helpers.js';

function normalizeHouseRules(value: unknown): unknown {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }

  return value ?? [];
}

export async function createLandlordAddress(
  db: Database,
  address: string,
  city: string,
  province: string,
  latitude: number | null,
  longitude: number | null
): Promise<number> {
  const [row] = await db
    .insert(addresses)
    .values({
      address_line_1: address,
      city,
      province,
      latitude,
      longitude,
    })
    .returning({ id: addresses.id });

  return requireInsertedId(row, 'Address');
}

export async function createLandlordProperty(
  db: Database,
  input: CreateLandlordPropertyInput
): Promise<number> {
  // A new listing is a **draft** awaiting review (`edit-listing-property-info`
  // D4/R14): the landlord publishes it deliberately from the edit page, and an
  // admin still has to approve it before boarders can see it.
  const [row] = await db
    .insert(properties)
    .values({
      landlord_id: input.landlordId,
      title: input.title,
      property_type: input.propertyType,
      description: input.description,
      address_id: input.addressId,
      price: input.price,
      deposit: input.deposit,
      advance: input.advance,
      min_stay: input.minStay,
      house_rules: normalizeHouseRules(input.houseRules),
      gender_preference: input.genderPreference,
      property_rules: input.propertyRules ?? '',
      status: 'draft',
      listing_moderation_status: 'pending_review',
    })
    .returning({ id: properties.id });

  return requireInsertedId(row, 'Property');
}

export async function createLandlordPropertyFromAlias(
  db: Database,
  input: CreateLandlordPropertyAliasInput
): Promise<number> {
  const [row] = await db
    .insert(properties)
    .values({
      landlord_id: input.landlordId,
      title: input.title,
      description: input.description,
      address_id: input.addressId,
      price: input.price,
      status: input.status,
      listing_moderation_status: 'pending_review',
    })
    .returning({ id: properties.id });

  return requireInsertedId(row, 'Property');
}

export async function updateLandlordAddress(
  db: Database,
  input: UpdateLandlordAddressInput
): Promise<void> {
  await db
    .update(addresses)
    .set({
      address_line_1: input.address,
      city: input.city,
      province: input.province,
      latitude: input.latitude,
      longitude: input.longitude,
      updated_at: sql`NOW()`,
    })
    .where(eq(addresses.id, input.addressId));
}

export async function updateLandlordProperty(
  db: Database,
  input: UpdateLandlordPropertyInput
): Promise<void> {
  await db
    .update(properties)
    .set({
      title: input.title,
      description: input.description,
      price: input.price,
      deposit: input.deposit,
      advance: input.advance,
      min_stay: input.minStay,
      property_rules: input.propertyRules,
      property_type: input.propertyType,
      gender_preference: input.genderPreference,
      status: input.status,
      updated_at: sql`NOW()`,
    })
    .where(
      and(
        eq(properties.id, input.propertyId),
        isNull(properties.deleted_at),
        accessiblePropertyCondition(input.landlordId)
      )
    );
}

/**
 * A rejected listing asks for another review by being published again
 * (`edit-listing-property-info` D11/R8). The `rejected` guard lives in SQL, so
 * this can be called on every save without disturbing an approval that is already
 * in place — the one transition that resets moderation, and nothing else.
 */
export async function resetListingModerationForReview(
  db: Database,
  input: { propertyId: number; landlordId: number }
): Promise<void> {
  await db
    .update(properties)
    .set({
      listing_moderation_status: 'pending_review',
      updated_at: sql`NOW()`,
    })
    .where(
      and(
        eq(properties.id, input.propertyId),
        isNull(properties.deleted_at),
        eq(properties.listing_moderation_status, 'rejected'),
        accessiblePropertyCondition(input.landlordId)
      )
    );
}

export async function softDeleteLandlordProperty(
  db: Database,
  propertyId: number,
  landlordId: number
): Promise<void> {
  await db
    .update(properties)
    .set({
      deleted_at: sql`NOW()`,
      status: 'deleted',
    })
    .where(and(eq(properties.id, propertyId), eq(properties.landlord_id, landlordId)));
}

export async function softDeleteLandlordPropertyRooms(
  db: Database,
  propertyId: number
): Promise<void> {
  await db
    .update(rooms)
    .set({
      deleted_at: sql`NOW()`,
      status: 'deleted',
    })
    .where(eq(rooms.property_id, propertyId));
}

/**
 * Publish (`available`) or unpublish (`hidden`) a listing (issue #99). Touches only
 * the publication column: rooms, tenancies, applications and billing stay as they
 * are. Drafts are left to the create/edit flow, and publishing needs a live room
 * (R9). `landlordId` null means an admin acting on any property.
 * Returns the number of rows changed (0 = not allowed or not found).
 */
export async function setPropertyPublication(
  db: Database,
  input: { propertyId: number; status: 'available' | 'hidden'; landlordId: number | null }
): Promise<number> {
  const conditions = [
    eq(properties.id, input.propertyId),
    isNull(properties.deleted_at),
    inArray(properties.status, ['available', 'active', 'hidden', 'inactive']),
  ];

  if (input.status !== 'hidden') {
    conditions.push(
      sql`EXISTS (SELECT 1 FROM rooms r WHERE r.property_id = ${properties.id} AND r.deleted_at IS NULL)`
    );
  }

  if (input.landlordId !== null) {
    conditions.push(accessiblePropertyCondition(input.landlordId));
  }

  const updated = await db
    .update(properties)
    .set({
      status: input.status,
      updated_at: sql`NOW()`,
    })
    .where(and(...conditions))
    .returning({ id: properties.id });

  return updated.length;
}
