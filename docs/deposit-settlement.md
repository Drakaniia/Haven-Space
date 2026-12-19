# Deposit settlement and account closure

## Data and workflows

The API uses the existing tables from migration 0003. No new migration is required. Check that 0003 is present before enabling these flows on another database.

- Listing creation and the property detail editor save policies through the deposits feature. A selected policy overrides room billing defaults. Booking confirmation saves the current policy and rent with the application in one transaction. Future edits leave that snapshot intact.
- The payment schedule reads the snapshot. A scheduled advance covers the first rental period. Manually recorded advances require start and end dates. The landlord must explicitly apply funds to a matching open bill. The current workflow supports full bill amounts per application.
- Verified charges enter the ledger under a stable bill reference. Use Payments for existing charges. Use the deposit form for receipts outside billing. Earlier verified payments require explicit reconciliation. An earlier resolution or missing payment date needs manual review.
- The balance calculation uses integer centavos separately for security, advance and other funds. Add original receipts and positive adjustments. Subtract applications, documented deductions, negative adjustments and refunds. Pending and disputed refunds reserve the amount until confirmed. A source payment and an account lock protect debits. Idempotency keys protect retries.
- Both dashboards use the same account, keyed by tenancy application. Property access scopes landlord reads and writes. Boarders see their own entries, receive notifications, confirm actual refunds and review checkout. Administrators can retrieve retained records at GET /api/admin/deposits/{accountId}.
- Checkout opens a review when funds or dues exist. Landlords must resolve bills and account for held funds before submitting notes. Boarder acceptance closes the review. A dispute blocks clearance. No elapsed timer closes refunds.

## Account closure

Settings reads GET /api/users/deletion. POST to the same path requires explicit confirmation and a password or a five-minute Google proof bound to the account. The API rechecks credentials and eligibility in a serializable transaction. Active applications, property ownership or management, pending charges, unreconciled receipts, held balances, pending refunds, disputes and incomplete settlements block deletion. Outstanding charges and held funds are evaluated separately.

Deletion clears credentials, reset records, preferences and profile rows. It anonymizes the user row, preserving foreign keys to financial and tenancy history. Session checks exclude deleted accounts. The client clears cached state and returns to login.

## Verification and release limits

The API lifecycle tests use temporary PGlite databases. They exercise policy snapshots, billing integration, advances, deductions, refund confirmations, disputes, utilities, access control, historical reconciliation, credential checks and retained history. The web regression suite covers chat, map location, navigation and mobile notification positioning.

Before production, verify live Google reauthentication and the full checkout flow with controlled test accounts. Review any historical payments already marked resolved, settlement disputes and external file retention with the responsible administrator. The application records evidence and confirmations. It cannot verify bank custody, accrued interest, the validity of an agreement, or real-world payment delivery. Confirm local coverage and retention rules before rollout.

References include [RA 9653, sections 5 to 7](https://lawphil.net/statutes/repacts/ra2009/ra_9653_2009.html), [NHSB Resolution 2024-01](https://dhsud.gov.ph/wp-content/uploads/Laws_Issuances/07_NHSB/NHSB%20Resolution%202024-01%20%28Rent%20Control%202025-2026%29.pdf) and [RA 10173, section 11](https://privacy.gov.ph/data-privacy-act/).
