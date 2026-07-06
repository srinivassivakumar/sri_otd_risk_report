# Tables Index

> Auto-maintained. Each table has its own file under `docs/tables/`.

## Schemas

### public
- [`public.organizations`](./public.organizations.md) — Tenant root table containing customer organizations and their configuration
- [`public.zones`](./public.zones.md) — Physical areas within a factory floor where machines are grouped
- [`public.machines`](./public.machines.md) — Core entities representing physical manufacturing equipment being monitored
- [`public.machine_events`](./public.machine_events.md) — Real-time event log for machines (downtime detected, errors, maintenance, production completed, part count)
- [`public.machine_operators`](./public.machine_operators.md) — Operator assignment history to machines, tracking active and past assignments
- [`public.machine_supervisors`](./public.machine_supervisors.md) — Supervisor-to-machine assignments for console scoping and permissions
- [`public.metrics`](./public.metrics.md) — Raw time-series metrics data collected from CNC machines via MQTT/Modbus
- [`public.part_events`](./public.part_events.md) — Granular production part telemetry (part count, cycle time, spindle/cutting/power-on time)
- [`public.roles`](./public.roles.md) — System-wide role definitions for role-based access control
- [`public.users`](./public.users.md) — Workers, operators, supervisors, and administrators who use the system
- [`public.session`](./public.session.md) — Active user sessions managed by Better-Auth
- [`public.account`](./public.account.md) — OAuth/SSO account links managed by Better-Auth
- [`public.apikey`](./public.apikey.md) — API keys for service-to-service authentication managed by Better Auth
- [`public.verification`](./public.verification.md) — Verification codes/tokens managed by Better-Auth
- [`public.shifts`](./public.shifts.md) — Work shift definitions for a factory
- [`public.shift_breaks`](./public.shift_breaks.md) — Break times within a shift
- [`public.scheduled_operations`](./public.scheduled_operations.md) — ERP-imported work orders that need to be scheduled on machines
- [`public.production_runs`](./public.production_runs.md) — Active production jobs executing a scheduled operation
- [`public.production_time_logs`](./public.production_time_logs.md) — Granular time tracking for production sessions
- [`public.downtime_reasons`](./public.downtime_reasons.md) — Predefined categories and reasons for machine downtime
- [`public.downtime_events`](./public.downtime_events.md) — Records when machines stop and the reasons for downtime
- [`public.machine_unavailabilities`](./public.machine_unavailabilities.md) — Planned downtime when machines are unavailable
- [`public.tags`](./public.tags.md) — Labels for categorizing machines
- [`public.machine_tags`](./public.machine_tags.md) — Many-to-many relationship table linking machines to their tags
- [`public.breaks`](./public.breaks.md) — Organization-wide break time definitions
- [`public.holiday_calendars`](./public.holiday_calendars.md) — Work calendar definitions for an organization
- [`public.weekly_off_rules`](./public.weekly_off_rules.md) — Recurring weekly off definitions for a holiday calendar
- [`public.holiday_dates`](./public.holiday_dates.md) — One-off holiday dates within a holiday calendar
- [`public.audit_logs_passwords`](./public.audit_logs_passwords.md) — Audit trail for password changes performed by administrators
- [`public.audit_log`](./public.audit_log.md) — Generic audit trail for entity changes across the system
