# public.account

## Purpose
- **What it represents:** OAuth/SSO account links managed by Better-Auth. Each row represents a user's connection to an external identity provider (e.g., Google, GitHub, Azure AD) or contains password credentials for username/password authentication.
- **Primary users/consumers:** Better-Auth library for OAuth flows, authentication middleware for token refresh, and the frontend for SSO login.
- **Owner:** TBD
- **Source of truth:** Drizzle schema at `apps/backend/src/db/schema/users.ts` (managed by Better-Auth)

## Grain
One row per user per authentication provider (can be multiple accounts per user).

## Keys & relationships
- **Primary key:** `id` (text, UUID)
- **Foreign keys:**
  - `userId` → `users.id` (cascade delete)
- **Outgoing relationships:**
  - `account` → `users` (many-to-one)

## Data classification
- **PII/Sensitive:** Very High
- **Notes:** Contains access tokens, refresh tokens, and encrypted passwords. These must be protected at all costs.

## Freshness & SLAs
- **Update mode:** automated
- **Schedule:** Accounts are created on OAuth linking or password setup, and updated on token refresh.
- **Expected freshness:** Near real-time (tokens are refreshed as needed)
- **Retention:** Accounts exist as long as the user exists; tokens rotate periodically.

## Columns (data dictionary)
| Column | Type | Nullable | Default | Description |
|---|---|---:|---|---|
| id | text | No | UUID | Primary key, unique identifier for the account |
| account_id | text | No | | Provider-specific account ID (e.g., Google user ID) |
| provider_id | text | No | | Identity provider identifier (e.g., "google", "github", "credential") |
| user_id | text | No | | Foreign key to users table |
| access_token | text | Yes | | OAuth access token |
| refresh_token | text | Yes | | OAuth refresh token (for obtaining new access tokens) |
| id_token | text | Yes | | OpenID Connect ID token (contains user claims) |
| access_token_expires_at | timestamp | Yes | | When the access token expires |
| refresh_token_expires_at | timestamp | Yes | | When the refresh token expires |
| scope | text | Yes | | OAuth scope granted |
| password | text | Yes | | Hashed password (for username/password auth) |
| created_at | timestamp | No | now() | Timestamp when the account was created |
| updated_at | timestamp | No | now() | Timestamp when the account was last updated |

## Constraints & indexes
- Constraints:
  - Primary key on `id`
  - `account_id`, `provider_id`, `user_id`, `created_at`, `updated_at` cannot be null
- Indexes:
  - Better-Auth creates indexes for provider lookups and user account resolution

## Common queries
```sql
-- Get accounts for a user
SELECT * FROM account WHERE user_id = 'user-uuid' ORDER BY created_at DESC;
```

```sql
-- Get account by provider for OAuth linking
SELECT * FROM account
WHERE provider_id = 'google' AND account_id = 'google-user-id';
```

```sql
-- Get password account for a user (for password auth)
SELECT * FROM account
WHERE user_id = 'user-uuid' AND provider_id = 'credential';
```

```sql
-- Get accounts with expired tokens (for refresh)
SELECT * FROM account
WHERE access_token_expires_at <= now() AND refresh_token IS NOT NULL;
```

## Known pitfalls / gotchas
- Accounts are automatically managed by Better-Auth. Manual modification should be avoided.
- The `password` field contains hashed passwords using bcrypt or similar. Never store plain-text passwords.
- OAuth tokens (`access_token`, `refresh_token`) are sensitive. Never log or expose them.
- `provider_id = 'credential'` is used for username/password authentication. Other values are OAuth providers.
- Token expiration must be checked and tokens refreshed before making API calls to external providers.
- Accounts cascade on user deletion (all accounts are deleted when a user is deleted).
- A user can have multiple accounts (e.g., one for password auth and one for Google OAuth).

## Change log
- 2026-06-14: Removed unenforced uniqueness claim and added `users` outgoing relationship
- 2026-02-16: Initial documentation created from Drizzle schema
