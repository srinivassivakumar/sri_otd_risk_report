# public.session

## Purpose
- **What it represents:** Active user sessions managed by Better-Auth. Each session represents a logged-in user and contains the authentication token, expiration time, and metadata about the session (IP address, user agent).
- **Primary users/consumers:** Authentication middleware for session validation, Better-Auth library for session management, and the frontend for maintaining user login state.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/users.ts` (managed by Better-Auth)

## Grain
One row per active user session.

## Keys & relationships
- **Primary key:** `id` (text, UUID)
- **Foreign keys:**
  - `userId` → `users.id` (cascade delete)
- **Outgoing relationships:**
  - `session` → `users` (many-to-one)

## Data classification
- **PII/Sensitive:** High
- **Notes:** Contains IP addresses and user agents which can be personally identifiable. Session tokens must be kept secure.

## Freshness & SLAs
- **Update mode:** automated
- **Schedule:** Sessions are created on login, updated on activity, and deleted on logout or expiration.
- **Expected freshness:** Near real-time
- **Retention:** Sessions expire automatically; expired sessions should be cleaned up periodically.

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | text | No | UUID | Primary key, unique identifier for the session |
| expires_at | timestamp | No | | Timestamp when the session expires |
| token | text | No | | Session authentication token (must be unique) |
| created_at | timestamp | No | now() | Timestamp when the session was created |
| updated_at | timestamp | No | now() | Timestamp when the session was last updated |
| ip_address | text | Yes | | IP address of the client when session was created |
| user_agent | text | Yes | | User agent string of the client (browser/device info) |
| user_id | text | No | | Foreign key to users table |
| impersonated_by | text | Yes | | User ID of the impersonator, if applicable |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - `expires_at`, `token`, `created_at`, `updated_at`, `user_id` cannot be null
  - `token` must be unique
- Indexes:
  - Better-Auth creates appropriate indexes for token and user_id lookup

## Common queries
```sql
-- Get session by token
SELECT * FROM session WHERE token = 'session-token-here' AND expires_at > now();
```

```sql
-- Get active sessions for a user
SELECT * FROM session
WHERE user_id = 'user-uuid' AND expires_at > now()
ORDER BY updated_at DESC;
```

```sql
-- Get expired sessions (for cleanup)
SELECT * FROM session WHERE expires_at <= now();
```

## Known pitfalls / gotchas
- Sessions are automatically managed by Better-Auth. Manual intervention should be rare and careful.
- The `token` field contains sensitive authentication data. Never log or expose session tokens.
- Sessions cascade on user deletion (all sessions are deleted when a user is deleted).
- `ip_address` and `user_agent` are optional but useful for security auditing and detecting suspicious activity.
- Session expiration must be checked on every request to ensure only active sessions are valid.

## Change log
- 2026-06-14: Added `impersonated_by` column and `users` outgoing relationship
- 2026-02-16: Initial documentation created from Drizzle schema
