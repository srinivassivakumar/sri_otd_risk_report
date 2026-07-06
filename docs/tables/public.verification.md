# public.verification

## Purpose
- **What it represents:** Verification codes/tokens managed by Better-Auth for email verification, password reset, and other temporary verification flows. Each row contains a verification code and its expiration.
- **Primary users/consumers:** Better-Auth library for verification flows, authentication middleware for code validation, and the frontend for email verification and password reset forms.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/users.ts` (managed by Better-Auth)

## Grain
One row per verification request (e.g., one email verification request).

## Keys & relationships
- **Primary key:** `id` (text, UUID)
- **Foreign keys:** None
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** High
- **Notes:** Contains verification codes that could be used to access accounts if compromised.

## Freshness & SLAs
- **Update mode:** automated
- **Schedule:** Verification records are created when verification is requested and deleted after expiration or successful verification.
- **Expected freshness:** Near real-time
- **Retention:** Short-term (typically 15-30 minutes per verification code)

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | text | No | UUID | Primary key, unique identifier for the verification |
| identifier | text | No | | The value being verified (e.g., email address, phone number) |
| value | text | No | | The verification code or token |
| expires_at | timestamp | No | | Timestamp when the verification expires |
| created_at | timestamp | No | now() | Timestamp when the verification was created |
| updated_at | timestamp | No | now() | Timestamp when the verification was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - `identifier`, `value`, `expires_at` cannot be null
- Indexes:
  - Better-Auth creates indexes for identifier lookup and expiration cleanup

## Common queries
```sql
-- Get pending verification for an email
SELECT * FROM verification
WHERE identifier = 'user@example.com' AND expires_at > now()
ORDER BY created_at DESC LIMIT 1;
```

```sql
-- Validate verification code
SELECT * FROM verification
WHERE identifier = 'user@example.com'
  AND value = 'verification-code'
  AND expires_at > now();
```

```sql
-- Get expired verifications (for cleanup)
SELECT * FROM verification WHERE expires_at <= now();
```

## Known pitfalls / gotchas
- Verification records are automatically managed by Better-Auth. Manual modification should be avoided.
- The `value` field contains the verification code. Never log or expose it.
- Verification codes should be short-lived (typically 15-30 minutes) for security.
- After successful verification, the record should be deleted to prevent reuse.
- Multiple verification records can exist for the same identifier (e.g., multiple password reset requests). Use the most recent one.
- The `identifier` field typically contains an email address or phone number, not a user ID. This allows verification before account creation.

## Change log
- 2026-06-14: Corrected `created_at` and `updated_at` to `timestamp` (without time zone)
- 2026-02-16: Initial documentation created from Drizzle schema
