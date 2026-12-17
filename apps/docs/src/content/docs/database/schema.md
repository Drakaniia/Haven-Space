---
title: D1 Schema & Migrations
description: Cloudflare D1 database tables and migration chain (0001–0028) in apps/api/migrations.
---

Haven Space uses **Cloudflare D1** (`database_name: "haven-space"`). All schema changes live in `apps/api/migrations/` as sequentially numbered SQL files (`0001` through `0028`).

## Migration Rules

`scripts/tools/check-migrations.mjs` enforces:

1. Filenames match `NNNN_lower_snake_case.sql`.
2. Numbering starts at `0001` and is strictly contiguous with no gaps or duplicates.
3. No migration file is empty.

Run the migration check locally (applied to a throwaway `.wrangler/ci-migrations` directory):

```bash
pnpm cf:api:migrate:check
```

Apply migrations to your local dev D1 or remote production D1:

```bash
pnpm --filter @haven-space/api migrate:local
pnpm --filter @haven-space/api migrate:remote
```

## Schema Overview by Domain

### Users, Profiles & Auth

| Migration                                  | Tables / Changes                                                                               |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `0001_users_auth.sql`                      | `users` (`id`, `email` UNIQUE, `google_id` UNIQUE, `role` CHECK `boarder\|landlord\|admin`)    |
| `0004_landlord_profiles.sql`               | `landlord_profiles` (UNIQUE `user_id`)                                                         |
| `0007_user_boarder_status.sql`             | Adds `users.boarder_status`                                                                    |
| `0010_account_basics.sql`                  | Adds `users.phone_number`, `avatar_url`; creates `boarder_profiles`, `password_reset_requests` |
| `0013_landlord_profile_city_province.sql`  | Adds `city`, `province` to `landlord_profiles`                                                 |
| `0016_onboarding_fields.sql`               | Onboarding fields on `boarder_profiles` & `landlord_profiles` (`verification_status`)          |
| `0018_landlord_verification_documents.sql` | `landlord_verification_documents` + review columns on `landlord_profiles`                      |
| `0023_settings_preferences.sql`            | Adds `users.password_updated_at`; creates `notification_preferences`                           |

### Properties, Rooms & Access

| Migration                                | Tables / Changes                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------- |
| `0002_public_listings.sql`               | `addresses`, `properties`                                                        |
| `0003_public_room_listings.sql`          | `rooms`, `amenities`, `property_photos`, `room_photos`                           |
| `0005_saved_listings.sql`                | `saved_listings` (UNIQUE `(boarder_id, property_id)`)                            |
| `0014_property_access.sql`               | `property_invitations`, `property_access`                                        |
| `0015_seed_sample_listings.sql`          | Idempotent seed of 3 demo landlords, 6 addresses, 6 properties, rooms, amenities |
| `0019_room_occupancy_and_room_types.sql` | Adds `rooms.occupied` (`DEFAULT 0`), normalizes `'single'` to `'private'`        |
| `0028_room_advance_and_floor.sql`        | Adds `rooms.advance_payment`, `rooms.floor_number`                               |

### Applications, Tenancy & Announcements

| Migration                         | Tables / Changes                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `0006_applications.sql`           | `applications` (`boarder_id`, `landlord_id`, `room_id`)                                                       |
| `0011_tenancy_leave_requests.sql` | Leave request columns on `applications`; `conversations`, `conversation_participants`, `messages`, `payments` |
| `0012_announcements.sql`          | `announcements`, `announcement_properties`                                                                    |
| `0024_leave_approval_audit.sql`   | Adds `approved_at`, `approved_by`, `approved_by_name` to `applications`                                       |

### Messaging, Notifications & Roommate Finder

| Migration                  | Tables / Changes                                                                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0009_notifications.sql`   | `notifications`                                                                                                                                                                 |
| `0020_messages.sql`        | `message_threads`, `thread_messages` (max 2000 chars), `message_attachments`, `message_blocks`, `message_reports`                                                               |
| `0027_roommate_finder.sql` | `roommate_profiles`, `roommate_requests`, `roommate_blocks`, `roommate_reports`, `roommate_room_proposals`; adds `applications.roommate_proposal_id` and `message_threads.kind` |

### Payments, Paid Amenities & Utility Bills

| Migration                   | Tables / Changes                                                                                                                                                  |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0021_payments.sql`         | Extends `payments` (`application_id`, `charge_type`, `generation_key` UNIQUE, `deposit_resolution*`), `properties` billing columns; creates `payment_submissions` |
| `0022_payments_tracker.sql` | Adds `applications.next_due_date`, `properties.late_fee_enabled/type/percent`, `payment_method_label`, `payments.overdue_notified_at`                             |
| `0025_paid_amenities.sql`   | `paid_amenities`, `tenancy_amenities`, `amenity_usage_logs`; links `payments`                                                                                     |
| `0026_utility_bills.sql`    | `utility_bills`, `utility_bill_tenants`, `utility_bill_events`; links `payments.utility_bill_id`                                                                  |

### Admin & Settings

| Migration                    | Tables / Changes                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- |
| `0008_platform_settings.sql` | `platform_settings` (seeded defaults for maintenance, terms/privacy versions, fee %, admin notifications) |
| `0017_admin_audit_log.sql`   | `admin_audit_log`                                                                                         |

### Maintenance

| Migration                       | Tables                                                                                                                                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `0002_maintenance_requests.sql` | `maintenance_requests` (generated `reference` `MR-000123`, name snapshots), `maintenance_comments`, `maintenance_photos` (private R2 URLs), `maintenance_status_events`. Independent of billing. |
