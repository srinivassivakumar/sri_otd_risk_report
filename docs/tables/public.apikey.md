# public.apikey

## Purpose
- **What it represents:** API keys managed by Better Auth for service-to-service authentication. Allows external services and integrations to authenticate with the MachineZen backend without user sessions.
- **Primary users/consumers:** External metric collectors, ERP integrations, automation services, and users managing keys via the `/api-keys` frontend page.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/users.ts`

## Grain
One row per API key.

## Keys & relationships
- **Primary key:** `id` (text)
- **Foreign keys:** None (`reference_id` links to `users.id` logically but is not a database FK)
- **Outgoing relationships:** None

## Data classification
- **PII/Sensitive:** High
- **Notes:** Stores hashed API key material (`key`) and metadata. The actual key secret is shown only once at creation. Protect this table like credentials.

## Freshness & SLAs
- **Update mode:** manual
- **Schedule:** Keys are created, updated, and revoked by users or administrators as needed.
- **Expected freshness:** On-demand
- **Retention:** TBD (expired/revoked keys should be cleaned up periodically)

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | text | No | | Primary key, unique identifier for the API key |
| config_id | text | No | 'default' | Better Auth API key configuration identifier |
| name | text | Yes | | Human-readable name for the key |
| start | text | Yes | | First few characters of the key (prefix hint) |
| reference_id | text | No | | Better Auth reference ID, typically the owning user ID |
| prefix | text | Yes | | Key prefix used for lookup |
| key | text | No | | Stored key material (hashed, not the plaintext secret) |
| refill_interval | integer | Yes | | Rate-limit refill interval in milliseconds |
| refill_amount | integer | Yes | | Number of requests refilled per interval |
| last_refill_at | timestamp | Yes | | Timestamp of the last rate-limit refill |
| enabled | boolean | Yes | true | Whether the key is active and can be used |
| rate_limit_enabled | boolean | Yes | true | Whether rate limiting is enabled |
| rate_limit_time_window | integer | Yes | 86,400,000 | Rate-limit time window in milliseconds (default 24 hours) |
| rate_limit_max | integer | Yes | 10 | Maximum allowed requests per window |
| request_count | integer | Yes | 0 | Total number of requests made with this key |
| remaining | integer | Yes | | Remaining requests in the current rate-limit window |
| last_request | timestamp | Yes | | Timestamp of the most recent request using this key |
| expires_at | timestamp | Yes | | Key expiration timestamp |
| created_at | timestamp | No | | Timestamp when the key was created |
| updated_at | timestamp | No | | Timestamp when the key was last updated |
| permissions | text | Yes | | Optional serialized permissions/roles |
| metadata | text | Yes | | Optional additional metadata |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
- Indexes:
  - `apikey_configId_idx` on `config_id`
  - `apikey_referenceId_idx` on `reference_id`
  - `apikey_key_idx` on `key`

## Common queries
```sql
-- Get all API keys for a user
SELECT *
FROM apikey
WHERE reference_id = 'user-uuid-123'
ORDER BY created_at DESC;
```

```sql
-- Find active, non-expired API key by key hash
SELECT *
FROM apikey
WHERE key = 'hashed-key-value'
  AND enabled = true
  AND (expires_at IS NULL OR expires_at > NOW());
```

```sql
-- Rate-limit usage summary by reference user
SELECT
  reference_id,
  COUNT(*) as key_count,
  SUM(request_count) as total_requests,
  SUM(remaining) as total_remaining
FROM apikey
GROUP BY reference_id;
```

## Known pitfalls / gotchas
- The `key` column stores a hashed value, not the plaintext API key. The plaintext key is only available immediately after creation.
- `reference_id` is typically the owning user's ID but is not enforced by a foreign key in the current schema.
- Rate-limit fields (`rate_limit_enabled`, `rate_limit_time_window`, `rate_limit_max`, `remaining`) are managed by Better Auth. Do not modify them directly unless you understand the refill logic.
- Always check `enabled` and `expires_at` before allowing API key authentication.
- Revoking a key should set `enabled = false` rather than deleting the row, to preserve audit history.

## Change log
- 2026-06-14: Initial documentation created from Drizzle schema
