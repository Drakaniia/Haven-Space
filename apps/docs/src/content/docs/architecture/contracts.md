---
title: Shared Contracts
description: Subpath-exported TypeScript wire contracts in packages/contracts.
---

`@haven-space/contracts` (`packages/contracts/`) defines the shared API wire types and enum value lists consumed by both `apps/web` and `apps/api`.

## Subpath Imports

There is **no root barrel** (`index.ts`). Always import per domain:

```ts
import type { PaymentCharge, PaymentStatus } from '@haven-space/contracts/payments';
import type { AuthUser, LoginResponse } from '@haven-space/contracts/auth';
```

Available subpaths in `packages/contracts/package.json`:

| Subpath          | Source File           | Key Exports                                                                                                                                                                                        |
| ---------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `./activity`     | `src/activity.ts`     | `ACTIVITY_EVENT_TYPES`, `ActivityEventType`, `ActivityEvent`, `ActivityPayload`, `ActivityResponse`                                                                                                |
| `./admin`        | `src/admin.ts`        | `AdminSummary`, `AdminUserRow`, `AdminAuditLogEntry`, `AdminPropertyRow`, `AdminApplicationRow`, `AdminSettings`, `AdminLandlordRow`, `AdminPropertyAccessRow`, `LandlordVerificationData`         |
| `./applications` | `src/applications.ts` | `ApplicationSummary`, `ApplicationsResponse`, `CreateApplicationInput`, `TenancyResponse`, `LeaveRequestInput`, `OnboardingStatusResponse`                                                         |
| `./auth`         | `src/auth.ts`         | `AuthUser`, `NotificationPreferences`, `LoginResponse`, `RegisterInput`, `RegisterResponse`, `ApiErrorBody`, `SavedListingsResponse`, `SimilarProperty`, `PopularLocation`                         |
| `./calendar`     | `src/calendar.ts`     | `CALENDAR_EVENT_TYPES`, `CALENDAR_FAMILIES`, `CalendarEvent`, `CalendarSummary`, `CalendarPayload`, `CalendarResponse`                                                                             |
| `./landlord`     | `src/landlord.ts`     | `Announcement`, `LandlordProperty`, `LandlordPropertyDetail`, `LandlordRoom`, `LandlordBoarder`, `LandlordInvitation`, `NotificationItem`                                                          |
| `./listings`     | `src/listings.ts`     | `RoomSummary`, `PublicProperty`, `PublicListingsResponse`, `RoomDetail`, `ListingDetail`, `PublicListingsFilters`                                                                                  |
| `./messages`     | `src/messages.ts`     | `MessageAttachment`, `MessageThread`, `ThreadMessage`, `MessageThreadResponse`, `SendMessageResponse`, `MessageUnreadCountResponse`                                                                |
| `./payments`     | `src/payments.ts`     | `PAYMENT_STATUSES`, `PaymentChargeType`, `PaymentCharge`, `PaymentSubmission`, `PaymentLedgerSummary`, `TrackerRow`, `PropertyBillingSettings`, `PaidAmenity`, `TenancyAmenity`, `AmenityUsageLog` |

## Conventions

- All wire fields use `snake_case` to match D1 database columns and Hono JSON payloads.
- Add or modify API types in `packages/contracts/src/<domain>.ts` rather than duplicating interfaces inside `apps/web` or `apps/api`.
- Typecheck the package directly with:

```bash
pnpm --filter @haven-space/contracts typecheck
```
