import type { D1Database, D1Result } from '@cloudflare/workers-types';
import {
  accessiblePropertyClause,
  listAuthorizedLandlords,
  type AuthorizedLandlordRow,
} from '../../../property-access/repositories/index.js';
import type {
  LandlordPropertyListRow,
  LandlordPropertyDetailRow,
  LandlordPropertyIdentityRow,
  LandlordPropertyUpdateRow,
  LandlordAddressRow,
  LandlordPropertiesResult,
  LandlordPropertyDetailResult,
  CreateLandlordPropertyInput,
  CreateLandlordPropertyAliasInput,
  UpdateLandlordAddressInput,
  UpdateLandlordPropertyInput,
} from './properties-types.js';
import {
  groupRows,
  placeholders,
  insertedId,
  normalizePropertyPhoto,
} from './properties-helpers.js';

export async function createLandlordAddress(
  db: D1Database,
  address: string,
  city: string,
  province: string,
  latitude: number | null,
  longitude: number | null
): Promise<number> {
  const result = await db
    .prepare(
      `
        INSERT INTO addresses (address_line_1, city, province, latitude, longitude)
        VALUES (?, ?, ?, ?, ?)
      `
    )
    .bind(address, city, province, latitude, longitude)
    .run();

  return insertedId(result, 'Address');
}

export async function createLandlordProperty(
  db: D1Database,
  input: CreateLandlordPropertyInput
): Promise<number> {
  // A new listing is a **draft** awaiting review (`edit-listing-property-info`
  // D4/R14): the landlord publishes it deliberately from the edit page, and an
  // admin still has to approve it before boarders can see it.
  const result = await db
    .prepare(
      `
        INSERT INTO properties (
          landlord_id,
          title,
          property_type,
          description,
          address_id,
          price,
          deposit,
          advance,
          min_stay,
          house_rules,
          gender_preference,
          property_rules,
          status,
          listing_moderation_status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 'pending_review')
      `
    )
    .bind(
      input.landlordId,
      input.title,
      input.propertyType,
      input.description,
      input.addressId,
      input.price,
      input.deposit,
      input.advance,
      input.minStay,
      input.houseRules,
      input.genderPreference,
      input.propertyRules
    )
    .run();

  return insertedId(result, 'Property');
}

export async function createLandlordPropertyFromAlias(
  db: D1Database,
  input: CreateLandlordPropertyAliasInput
): Promise<number> {
  const result = await db
    .prepare(
      `
        INSERT INTO properties (
          landlord_id,
          title,
          description,
          address_id,
          price,
          status,
          listing_moderation_status
        )
        VALUES (?, ?, ?, ?, ?, ?, 'pending_review')
      `
    )
    .bind(
      input.landlordId,
      input.title,
      input.description,
      input.addressId,
      input.price,
      input.status
    )
    .run();

  return insertedId(result, 'Property');
}

export async function updateLandlordAddress(
  db: D1Database,
  input: UpdateLandlordAddressInput
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE addresses
        SET address_line_1 = ?,
            city = ?,
            province = ?,
            latitude = ?,
            longitude = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `
    )
    .bind(
      input.address,
      input.city,
      input.province,
      input.latitude,
      input.longitude,
      input.addressId
    )
    .run();
}

export async function updateLandlordProperty(
  db: D1Database,
  input: UpdateLandlordPropertyInput
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE properties
        SET title = ?,
            description = ?,
            price = ?,
            deposit = ?,
            advance = ?,
            min_stay = ?,
            property_rules = ?,
            property_type = ?,
            gender_preference = ?,
            status = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND deleted_at IS NULL
          AND ${accessiblePropertyClause()}
      `
    )
    .bind(
      input.title,
      input.description,
      input.price,
      input.deposit,
      input.advance,
      input.minStay,
      input.propertyRules,
      input.propertyType,
      input.genderPreference,
      input.status,
      input.propertyId,
      input.landlordId,
      input.landlordId
    )
    .run();
}

/**
 * A rejected listing asks for another review by being published again
 * (`edit-listing-property-info` D11/R8). The `rejected` guard lives in SQL, so
 * this can be called on every save without disturbing an approval that is already
 * in place — the one transition that resets moderation, and nothing else.
 */
export async function resetListingModerationForReview(
  db: D1Database,
  input: { propertyId: number; landlordId: number }
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE properties
        SET listing_moderation_status = 'pending_review',
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND deleted_at IS NULL
          AND listing_moderation_status = 'rejected'
          AND ${accessiblePropertyClause()}
      `
    )
    .bind(input.propertyId, input.landlordId, input.landlordId)
    .run();
}

export async function softDeleteLandlordProperty(
  db: D1Database,
  propertyId: number,
  landlordId: number
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE properties
        SET deleted_at = CURRENT_TIMESTAMP, status = 'deleted'
        WHERE id = ?
          AND landlord_id = ?
      `
    )
    .bind(propertyId, landlordId)
    .run();
}

export async function softDeleteLandlordPropertyRooms(
  db: D1Database,
  propertyId: number
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE rooms
        SET deleted_at = CURRENT_TIMESTAMP, status = 'deleted'
        WHERE property_id = ?
      `
    )
    .bind(propertyId)
    .run();
}

/**
 * Publish (`available`) or unpublish (`hidden`) a listing (issue #99). Touches only
 * the publication column: rooms, tenancies, applications and billing stay as they
 * are. Drafts are left to the create/edit flow, and publishing needs a live room
 * (R9). `landlordId` null means an admin acting on any property.
 * Returns the number of rows changed (0 = not allowed or not found).
 */
export async function setPropertyPublication(
  db: D1Database,
  input: { propertyId: number; status: 'available' | 'hidden'; landlordId: number | null }
): Promise<number> {
  const accessClause = input.landlordId === null ? '' : `AND ${accessiblePropertyClause()}`;
  const accessParams = input.landlordId === null ? [] : [input.landlordId, input.landlordId];
  const result = await db
    .prepare(
      `
        UPDATE properties
        SET status = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND deleted_at IS NULL
          AND status IN ('available', 'active', 'hidden', 'inactive')
          AND (
            ? = 'hidden'
            OR EXISTS (
              SELECT 1 FROM rooms r WHERE r.property_id = properties.id AND r.deleted_at IS NULL
            )
          )
          ${accessClause}
      `
    )
    .bind(input.status, input.propertyId, input.status, ...accessParams)
    .run();

  return result.meta.changes ?? 0;
}
