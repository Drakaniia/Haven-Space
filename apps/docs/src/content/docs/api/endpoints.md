---
title: Endpoints
description: Complete REST API endpoint reference for apps/api grouped by domain.
---

All route modules are mounted at `/` in `apps/api/src/index.ts`.

## System

| Method | Path                 | Auth   | Description                                           |
| ------ | -------------------- | ------ | ----------------------------------------------------- |
| `GET`  | `/api/test`, `/test` | Public | Returns `{ status, message, timestamp, method, uri }` |
| `GET`  | `/api/health`        | Public | Returns `{ status, service, runtime, environment }`   |

## Auth & Account

Auth routes are mounted at both `/auth/*` and `/api/auth/*`:

| Method          | Path                                   | Auth          | Description                                                       |
| --------------- | -------------------------------------- | ------------- | ----------------------------------------------------------------- |
| `POST`          | `/auth/check-email`                    | Public        | Check if email exists and whether it is a Google account          |
| `POST`          | `/auth/register`                       | Public        | Register `boarder` or `landlord`, sets auth cookies               |
| `POST`          | `/auth/login`                          | Public        | Email/password login, sets auth cookies                           |
| `GET`           | `/auth/me`                             | Auth          | Current authenticated user                                        |
| `POST`          | `/auth/refresh-token`                  | Cookie        | Refresh `access_token` using `refresh_token` cookie               |
| `POST`          | `/auth/logout`                         | Public        | Clear auth cookies                                                |
| `GET`           | `/auth/google/authorize`               | Public        | Redirect to Google OAuth                                          |
| `GET`           | `/auth/google/callback`                | Public        | Handle OAuth callback                                             |
| `POST`          | `/auth/google/complete`                | Pending token | Complete Google registration with role & profile                  |
| `POST`          | `/auth/change-password`                | Auth          | Update password (`current_password`, `new_password`)              |
| `POST`          | `/auth/forgot-password`                | Public        | Request password reset code                                       |
| `POST`          | `/auth/verify-reset-code`              | Public        | Verify reset code (`email`, `code`)                               |
| `POST`          | `/auth/resend-reset-code`              | Public        | Resend reset code                                                 |
| `POST`          | `/auth/reset-password`                 | Public        | Reset password with `request_id`                                  |
| `GET`           | `/api/users/profile`                   | Auth          | Get user profile                                                  |
| `PUT` / `PATCH` | `/api/users/profile`                   | Auth          | Update name, phone, city, province                                |
| `POST`          | `/api/users/avatar`                    | Auth          | Upload avatar (`multipart/form-data`, `avatar` <= 2MB)            |
| `GET` / `PUT`   | `/api/users/notification-preferences`  | Auth          | Read or update `application_updates`, `messages`, `announcements` |
| `GET`           | `/api/boarder/onboarding-status`       | Boarder       | Onboarding checklist & status                                     |
| `POST`          | `/api/boarder/update-onboarding`       | Boarder       | Update onboarding action (`dismiss` / `complete`)                 |
| `POST`          | `/api/boarder/update-onboarding-data`  | Boarder       | Save boarder onboarding step data                                 |
| `POST`          | `/api/landlord/update-onboarding-data` | Landlord      | Save landlord onboarding step data                                |

## Public Listings

| Method | Path                           | Auth   | Description                                                                               |
| ------ | ------------------------------ | ------ | ----------------------------------------------------------------------------------------- |
| `GET`  | `/api/rooms/public`            | Public | Search/filter listings (`search`, `price_min`, `price_max`, `sort_by`, `limit`, `offset`) |
| `GET`  | `/api/rooms/detail`            | Public | Property & room detail (`?id=`)                                                           |
| `GET`  | `/api/rooms/similar`           | Public | Similar properties (`?id=&limit=`)                                                        |
| `GET`  | `/api/rooms/popular-locations` | Public | Popular locations (`?limit=`)                                                             |
| `GET`  | `/api/properties/all`          | Public | All public properties for map view                                                        |

## Boarder: Saved Listings, Applications & Tenancy

| Method                    | Path                                     | Auth    | Description                                                   |
| ------------------------- | ---------------------------------------- | ------- | ------------------------------------------------------------- |
| `GET` / `POST` / `DELETE` | `/api/boarder/saved-listings`            | Boarder | Check, list, save, or unsave listings                         |
| `GET` / `POST`            | `/api/boarder/applications`              | Boarder | List or submit room application (`room_id`, `message`)        |
| `GET` / `DELETE`          | `/api/boarder/applications/:id`          | Boarder | View or withdraw application                                  |
| `POST`                    | `/api/boarder/applications/:id/confirm`  | Boarder | Confirm booking (`payment_method`), generate payment schedule |
| `GET`                     | `/api/boarder/accepted-applications`     | Boarder | List accepted applications                                    |
| `GET`                     | `/api/boarder/has-accepted-applications` | Boarder | Boolean check for accepted applications                       |
| `GET`                     | `/api/boarder/tenancy`                   | Boarder | Active tenancy details                                        |
| `POST`                    | `/api/boarder/leave-request`             | Boarder | Submit leave request (`reason`, `leave_date`, `message`)      |
| `POST`                    | `/api/boarder/leave-now`                 | Boarder | Immediate move-out (`application_id`)                         |

## Landlord

| Method                            | Path                                                             | Auth              | Description                                                            |
| --------------------------------- | ---------------------------------------------------------------- | ----------------- | ---------------------------------------------------------------------- |
| `GET`                             | `/api/landlord/dashboard-stats`                                  | Landlord          | Dashboard metrics (alias: `/api/landlord/dashboard/stats`)             |
| `GET`                             | `/api/landlord/calendar`                                         | Landlord          | Operations calendar (`from`, `to`, `propertyId`, `types`)              |
| `GET`                             | `/api/landlord/activity`                                         | Landlord          | Activity feed (`from`, `to`, `propertyId`, `types`, `limit`, `offset`) |
| `GET` / `POST` / `DELETE`         | `/api/landlord/properties`                                       | Landlord          | List/detail (`?id=`), create, or delete property                       |
| `POST`                            | `/api/landlord/properties/:propertyId/access/:landlordId/remove` | Landlord          | Remove delegated landlord access                                       |
| `POST`                            | `/api/landlord/listings`                                         | Verified Landlord | Create property listing + rooms                                        |
| `PUT`                             | `/api/landlord/listings/:id`                                     | Verified Landlord | Update listing                                                         |
| `PATCH`                           | `/api/landlord/listings/:id/publication`                         | Verified Landlord | Toggle `available` / `hidden`                                          |
| `POST`                            | `/api/landlord/upload-photos`                                    | Verified Landlord | Upload property photos                                                 |
| `POST`                            | `/api/landlord/listings/:id/photos`                              | Verified Landlord | Attach photos to listing                                               |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/landlord/rooms`                                            | Landlord          | CRUD rooms (`?propertyId=&id=`)                                        |
| `POST` / `PATCH` / `DELETE`       | `/api/landlord/rooms/:id/photos`                                 | Landlord          | Upload, set primary, or delete room photo                              |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/landlord/boarders`                                         | Landlord          | Manage boarders (`?propertyId=&id=`)                                   |
| `GET`                             | `/api/landlord/applications`                                     | Landlord          | List applications                                                      |
| `GET`                             | `/api/landlord/applications/:id`                                 | Landlord          | Application detail                                                     |
| `PATCH`                           | `/api/landlord/applications/:id/status`                          | Verified Landlord | Approve/reject application                                             |
| `POST`                            | `/api/landlord/approve-leave-request`                            | Landlord          | Approve boarder leave request                                          |
| `GET`                             | `/api/landlord/invitations`                                      | Landlord          | List property access invitations                                       |
| `POST`                            | `/api/landlord/invitations/:id/accept`                           | Verified Landlord | Accept invitation                                                      |
| `POST`                            | `/api/landlord/invitations/:id/reject`                           | Verified Landlord | Reject invitation                                                      |
| `GET`                             | `/api/landlord/verification`                                     | Landlord          | Verification status & document slots                                   |
| `POST`                            | `/api/landlord/verification/documents`                           | Landlord          | Upload verification document (`multipart`)                             |
| `DELETE`                          | `/api/landlord/verification/documents/:documentType`             | Landlord          | Delete verification document                                           |
| `POST`                            | `/api/landlord/verification/submit`                              | Landlord          | Submit verification for admin review                                   |

## Payments, Amenities & Utility Bills

### Boarder

| Method | Path                                                                   | Description                           |
| ------ | ---------------------------------------------------------------------- | ------------------------------------- |
| `GET`  | `/api/boarder/payments`                                                | List charges (`?month=`)              |
| `GET`  | `/api/boarder/payments/:chargeId`                                      | Charge detail + submissions           |
| `POST` | `/api/boarder/payments/:chargeId/submissions`                          | Submit payment record                 |
| `POST` | `/api/boarder/payments/:chargeId/proof`                                | Upload payment proof                  |
| `GET`  | `/api/boarder/payments/amenities`                                      | List available & subscribed amenities |
| `POST` | `/api/boarder/payments/amenities/:amenityId/request`                   | Request amenity subscription          |
| `POST` | `/api/boarder/payments/amenities/:amenityId/usage-request`             | Request pay-per-use amenity           |
| `POST` | `/api/boarder/payments/amenities/subscriptions/:subscriptionId/cancel` | Cancel amenity subscription           |
| `GET`  | `/api/boarder/utility-bills`                                           | List boarder utility bill shares      |

### Landlord

| Method                     | Path                                                                    | Description                              |
| -------------------------- | ----------------------------------------------------------------------- | ---------------------------------------- |
| `GET`                      | `/api/landlord/payments`                                                | Payment ledger                           |
| `GET`                      | `/api/landlord/payments/report`                                         | Collection & aging report                |
| `GET`                      | `/api/landlord/payments/export.csv`                                     | CSV export                               |
| `GET`                      | `/api/landlord/payments/tracker`                                        | Monthly tenant payment tracker           |
| `GET`                      | `/api/landlord/tenancies/:applicationId/payment-history`                | Tenancy payment history                  |
| `PATCH`                    | `/api/landlord/tenancies/:applicationId/next-due-date`                  | Update next due date                     |
| `POST`                     | `/api/landlord/tenancies/:applicationId/billing`                        | Generate/manage tenancy billing          |
| `GET` / `PATCH`            | `/api/landlord/properties/:propertyId/billing-settings`                 | Property late-fee & utility defaults     |
| `POST`                     | `/api/landlord/properties/:propertyId/bills`                            | Create property bills                    |
| `POST`                     | `/api/landlord/properties/:propertyId/charges`                          | Create custom charge                     |
| `GET` / `PATCH`            | `/api/landlord/charges/:chargeId`                                       | View or edit charge                      |
| `POST`                     | `/api/landlord/charges/:chargeId/cancel`                                | Cancel charge                            |
| `POST`                     | `/api/landlord/charges/:chargeId/record`                                | Record manual payment                    |
| `POST`                     | `/api/landlord/charges/:chargeId/deposit-resolution`                    | Resolve security deposit                 |
| `POST`                     | `/api/landlord/charges/:chargeId/remind`                                | Send due reminder                        |
| `POST`                     | `/api/landlord/charges/:chargeId/proof`                                 | Upload landlord payment proof            |
| `POST`                     | `/api/landlord/submissions/:submissionId/verify`                        | Verify boarder submission                |
| `POST`                     | `/api/landlord/submissions/:submissionId/reject`                        | Reject boarder submission                |
| `GET`                      | `/api/landlord/payments/amenities`                                      | List property amenities (`?propertyId=`) |
| `POST`                     | `/api/landlord/properties/:propertyId/amenities`                        | Create paid amenity                      |
| `PATCH`                    | `/api/landlord/payments/amenities/:amenityId`                           | Update paid amenity                      |
| `POST`                     | `/api/landlord/properties/:propertyId/amenities/:amenityId/assign`      | Assign amenity to tenant                 |
| `POST`                     | `/api/landlord/payments/amenities/requests/:subscriptionId/approve`     | Approve amenity request                  |
| `POST`                     | `/api/landlord/payments/amenities/requests/:subscriptionId/reject`      | Reject amenity request                   |
| `PATCH`                    | `/api/landlord/payments/amenities/subscriptions/:subscriptionId`        | Update subscription                      |
| `POST`                     | `/api/landlord/payments/amenities/subscriptions/:subscriptionId/cancel` | Cancel subscription                      |
| `POST`                     | `/api/landlord/properties/:propertyId/amenities/:amenityId/usage`       | Log amenity usage                        |
| `POST`                     | `/api/landlord/payments/amenities/usage/:logId/approve`                 | Approve usage log                        |
| `POST`                     | `/api/landlord/payments/amenities/usage/:logId/reject`                  | Reject usage log                         |
| `GET`                      | `/api/landlord/utility-bills`                                           | List utility bills (`?propertyId=`)      |
| `GET`                      | `/api/landlord/properties/:propertyId/utility-bill-tenants`             | List eligible tenants for bill split     |
| `POST`                     | `/api/landlord/properties/:propertyId/utility-bills`                    | Create utility bill                      |
| `GET` / `PATCH` / `DELETE` | `/api/landlord/utility-bills/:billId`                                   | View, update, or delete draft bill       |
| `POST`                     | `/api/landlord/utility-bills/:billId/publish`                           | Publish bill and generate tenant charges |
| `POST`                     | `/api/landlord/utility-bills/:billId/cancel`                            | Cancel bill                              |
| `POST`                     | `/api/landlord/utility-bills/:billId/tenants/:boarderId/refunded`       | Mark tenant share refunded               |
| `POST`                     | `/api/landlord/properties/:propertyId/utility-bill-image`               | Upload meter/bill image                  |

## Announcements, Notifications & Messages

- **Announcements**: `GET / POST /api/landlord/announcements`, `PUT / DELETE /api/landlord/announcements/:id` (landlord); `GET /api/boarder/announcements`, `POST /api/boarder/announcements/:id/view` (boarder).
- **Notifications** (auth): `GET /api/notifications`, `GET /api/notifications/unread-count`, `PATCH /api/notifications/read-all`, `PATCH /api/notifications/:id/read`, `DELETE /api/notifications/:id`.
- **Messages** (boarder or landlord participant): `GET /api/messages/unread-count`, `GET / POST /api/messages/threads`, `GET / DELETE /api/messages/threads/:id`, `POST /api/messages/threads/:id/messages`, `POST /api/messages/attachments` (`multipart`), `POST /api/messages/threads/:id/read`, `POST /api/messages/threads/:id/block`, `POST /api/messages/threads/:id/report`.

## Roommate Finder & AI

- **Roommates** (boarder):
  - Profile: `GET / PUT /api/roommates/profile`, `PATCH /api/roommates/profile/status`
  - Discovery: `GET /api/roommates/discover`, `GET /api/roommates/profiles/:userId`
  - Requests: `GET / POST /api/roommates/requests`, `POST /api/roommates/requests/:id/accept|reject|cancel`
  - Connections & Proposals: `GET /api/roommates/connections`, `DELETE /api/roommates/connections/:id`, `POST /api/roommates/connections/:id/thread`, `GET /api/roommates/connections/:id/rooms`, `GET / POST /api/roommates/connections/:id/proposals`, `POST /api/roommates/proposals/:id/accept|decline|cancel`
  - Safety: `GET / POST /api/roommates/blocks`, `DELETE /api/roommates/blocks/:userId`, `POST /api/roommates/reports`
- **Haven AI**: `POST /api/ai/chat` (`{ message, history?, stream? }`, guest max 1/day, user max 10/day PH time, admin unlimited).

## Admin (`role: 'admin'`)

| Method          | Path                                                   | Description                                                          |
| --------------- | ------------------------------------------------------ | -------------------------------------------------------------------- |
| `GET`           | `/api/admin/summary`                                   | Platform summary metrics                                             |
| `GET`           | `/api/admin/audit-log`                                 | Admin audit log (`?limit=&offset=`)                                  |
| `GET` / `PATCH` | `/api/admin/users`                                     | List users or update `account_status`                                |
| `GET` / `POST`  | `/api/admin/landlords`                                 | List/inspect landlords or `approve` / `reject` / `request_documents` |
| `GET` / `POST`  | `/api/admin/properties`                                | Moderate properties (`publish`, `reject`, `flag`)                    |
| `GET`           | `/api/admin/properties/rooms`                          | Rooms for a property (`?id=`)                                        |
| `PATCH`         | `/api/admin/properties/:id/publication`                | Toggle `available` / `hidden`                                        |
| `GET` / `PATCH` | `/api/admin/applications`                              | List or moderate applications                                        |
| `GET`           | `/api/admin/property-access`                           | List property access & pending invitations                           |
| `POST`          | `/api/admin/property-access/invitations`               | Invite landlord to property                                          |
| `POST`          | `/api/admin/property-access/invitations/:id/revoke`    | Revoke invitation                                                    |
| `POST`          | `/api/admin/property-access/remove`                    | Remove landlord access                                               |
| `GET`           | `/api/admin/property-access/history`                   | Access delegation history                                            |
| `GET`           | `/api/admin/property-access/:propertyId/landlord-data` | Inspect landlord-created data on property                            |
| `GET` / `PATCH` | `/api/admin/settings`                                  | Read or update `platform_settings`                                   |
| `GET`           | `/api/admin/roommate-reports`                          | List roommate reports (`?status=`)                                   |
| `POST`          | `/api/admin/roommate-reports/:id/resolve`              | Resolve report (`dismiss` / `hide`)                                  |
| `POST`          | `/api/admin/roommate-profiles/:userId/unhide`          | Unhide roommate profile                                              |

## Maintenance (issue #106)

Boarders reach only their own requests; landlords reach requests of properties they own or co-manage (current access). Out-of-scope ids return `404`. Photos are private R2 files (`jpg/png/webp`, max 5 per upload, 5MB each).

| Method  | Path                                     | Description                                                                 |
| ------- | ---------------------------------------- | --------------------------------------------------------------------------- |
| `GET`   | `/api/boarder/maintenance`               | Own requests                                                                |
| `POST`  | `/api/boarder/maintenance`               | Create (multipart: `data` JSON + `photos`); needs a confirmed tenancy       |
| `GET`   | `/api/boarder/maintenance/:id`           | Detail with photos, comments, history, `allowed_actions`                    |
| `POST`  | `/api/boarder/maintenance/:id/cancel`    | Cancel while `submitted` / `acknowledged`                                   |
| `POST`  | `/api/boarder/maintenance/:id/comments`  | Comment (multipart `body` + `photos`); not on cancelled requests            |
| `GET`   | `/api/landlord/maintenance`              | List + `counts` (`?status&category&priority&property_id&room_id&from&to&q`) |
| `GET`   | `/api/landlord/maintenance/:id`          | Detail                                                                      |
| `PATCH` | `/api/landlord/maintenance/:id/status`   | `{ status, note? }`; forward-only, `note` required for `rejected`           |
| `POST`  | `/api/landlord/maintenance/:id/comments` | Comment (multipart)                                                         |
