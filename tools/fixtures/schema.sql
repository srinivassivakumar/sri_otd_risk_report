CREATE EXTENSION IF NOT EXISTS pg_trgm;

DROP TABLE IF EXISTS public.machine_unavailabilities;
DROP TABLE IF EXISTS public.holiday_dates;
DROP TABLE IF EXISTS public.weekly_off_rules;
DROP TABLE IF EXISTS public.holiday_calendars;
DROP TABLE IF EXISTS public.shift_breaks;
DROP TABLE IF EXISTS public.shifts;
DROP TABLE IF EXISTS public.machine_events;
DROP TABLE IF EXISTS public.downtime_events;
DROP TABLE IF EXISTS public.downtime_reasons;
DROP TABLE IF EXISTS public.metrics_availability_15s;
DROP TABLE IF EXISTS public.metrics;
DROP TABLE IF EXISTS public.part_events;
DROP TABLE IF EXISTS public.production_time_logs;
DROP TABLE IF EXISTS public.production_runs;
DROP TABLE IF EXISTS public.scheduled_operations;
DROP TABLE IF EXISTS public.machines;
DROP TABLE IF EXISTS public.organizations;

CREATE TABLE IF NOT EXISTS public.organizations (
	id SERIAL PRIMARY KEY,
	name VARCHAR(255) NOT NULL,
	logo_url TEXT,
	slug TEXT NOT NULL,
	settings JSONB,
	active BOOLEAN NOT NULL DEFAULT true,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS organizations_slug_unique
	ON public.organizations (slug);

CREATE TABLE IF NOT EXISTS public.machines (
	id SERIAL PRIMARY KEY,
	name TEXT NOT NULL,
	ip_address TEXT NOT NULL,
	controller_type TEXT NOT NULL,
	machine_model TEXT NOT NULL,
	category TEXT NOT NULL,
	price_per_hour NUMERIC,
	zone_id INTEGER,
	organization_id INTEGER NOT NULL REFERENCES public.organizations (id),
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_machines_organization_id
	ON public.machines (organization_id);

CREATE INDEX IF NOT EXISTS idx_machines_org_category
	ON public.machines (organization_id, category);

CREATE UNIQUE INDEX IF NOT EXISTS machines_name_organization_unique
	ON public.machines (name, organization_id);

CREATE UNIQUE INDEX IF NOT EXISTS machines_ip_address_organization_unique
	ON public.machines (ip_address, organization_id);

CREATE TABLE IF NOT EXISTS public.scheduled_operations (
	id SERIAL PRIMARY KEY,
	work_order_ref TEXT NOT NULL,
	part_no TEXT NOT NULL,
	operation_name TEXT NOT NULL,
	operation_number INTEGER NOT NULL,
	target_quantity INTEGER NOT NULL,
	planned_start_date TIMESTAMPTZ NOT NULL,
	planned_finish_date TIMESTAMPTZ NOT NULL,
	estimated_cycle_time_minutes INTEGER NOT NULL,
	estimated_setup_time_minutes INTEGER NOT NULL,
	assigned_machine_id INTEGER REFERENCES public.machines (id),
	organization_id INTEGER NOT NULL REFERENCES public.organizations (id),
	status TEXT NOT NULL DEFAULT 'scheduled',
	rework BOOLEAN NOT NULL DEFAULT false,
	erp_machine_no TEXT,
	nc_program_name TEXT,
	nc_program_key TEXT,
	consider_batch_quantity BOOLEAN NOT NULL DEFAULT false,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_scheduled_operations_status CHECK (
		status IN ('scheduled', 'released', 'cancelled', 'completed')
	),
	CONSTRAINT chk_positive_cycle_time CHECK (estimated_cycle_time_minutes > 0),
	CONSTRAINT chk_nonnegative_setup_time CHECK (estimated_setup_time_minutes >= 0),
	CONSTRAINT idx_scheduled_operations_unique UNIQUE (
		work_order_ref,
		part_no,
		operation_number,
		organization_id
	)
);

CREATE INDEX IF NOT EXISTS idx_scheduled_operations_organization_id
	ON public.scheduled_operations (organization_id);

CREATE INDEX IF NOT EXISTS idx_scheduled_operations_schedule
	ON public.scheduled_operations (assigned_machine_id, planned_start_date);

CREATE INDEX IF NOT EXISTS idx_scheduled_operations_operation_number
	ON public.scheduled_operations (operation_number);

CREATE INDEX IF NOT EXISTS idx_scheduled_operations_work_order_ref
	ON public.scheduled_operations (work_order_ref);

CREATE INDEX IF NOT EXISTS idx_scheduled_operations_org_status
	ON public.scheduled_operations (organization_id, status);

CREATE INDEX IF NOT EXISTS idx_scheduled_ops_opname_trgm
	ON public.scheduled_operations USING gin (operation_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_scheduled_ops_partno_trgm
	ON public.scheduled_operations USING gin (part_no gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_scheduled_ops_workorder_trgm
	ON public.scheduled_operations USING gin (work_order_ref gin_trgm_ops);

CREATE TABLE IF NOT EXISTS public.production_runs (
	id SERIAL PRIMARY KEY,
	scheduled_operation_id INTEGER NOT NULL REFERENCES public.scheduled_operations (id) ON DELETE CASCADE,
	actual_start_time TIMESTAMPTZ NOT NULL,
	actual_end_time TIMESTAMPTZ,
	quantity_produced INTEGER NOT NULL DEFAULT 0,
	status TEXT NOT NULL DEFAULT 'active',
	operator_id TEXT NOT NULL,
	organization_id INTEGER NOT NULL REFERENCES public.organizations (id),
	total_downtime_minutes INTEGER NOT NULL DEFAULT 0,
	actual_downtime_minutes INTEGER NOT NULL DEFAULT 0,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_production_runs_status CHECK (status IN ('active', 'paused', 'completed'))
);

CREATE INDEX IF NOT EXISTS idx_production_runs_organization_id
	ON public.production_runs (organization_id);

CREATE INDEX IF NOT EXISTS idx_production_runs_scheduled_operation_id
	ON public.production_runs (scheduled_operation_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_production_run
	ON public.production_runs (scheduled_operation_id, organization_id)
	WHERE status = 'active';

CREATE TABLE IF NOT EXISTS public.production_time_logs (
	id SERIAL PRIMARY KEY,
	production_run_id INTEGER NOT NULL REFERENCES public.production_runs (id) ON DELETE CASCADE,
	organization_id INTEGER NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
	operator_id TEXT NOT NULL,
	start_time TIMESTAMPTZ NOT NULL,
	end_time TIMESTAMPTZ,
	event_type TEXT NOT NULL DEFAULT 'production',
	status TEXT NOT NULL DEFAULT 'active',
	duration_minutes INTEGER NOT NULL DEFAULT 0,
	total_downtime_minutes INTEGER NOT NULL DEFAULT 0,
	actual_downtime_minutes INTEGER NOT NULL DEFAULT 0,
	spindle_time_minutes INTEGER NOT NULL DEFAULT 0,
	quantity_in_session INTEGER NOT NULL DEFAULT 0,
	starting_unit_number INTEGER,
	ending_unit_number INTEGER,
	cnc_power_on_start_seconds DOUBLE PRECISION,
	cnc_cutting_start_seconds DOUBLE PRECISION,
	cnc_power_on_end_seconds DOUBLE PRECISION,
	cnc_cutting_end_seconds DOUBLE PRECISION,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_production_time_logs_event_type CHECK (
		event_type IN ('setup', 'production', 'rework')
	),
	CONSTRAINT chk_production_time_logs_status CHECK (
		status IN ('active', 'paused', 'completed')
	)
);

CREATE INDEX IF NOT EXISTS idx_production_time_logs_production_run_id
	ON public.production_time_logs (production_run_id);

CREATE INDEX IF NOT EXISTS idx_production_time_logs_start_time
	ON public.production_time_logs (start_time);

CREATE TABLE IF NOT EXISTS public.shifts (
	id SERIAL PRIMARY KEY,
	name TEXT NOT NULL,
	start_local TIME NOT NULL,
	duration_minutes INTEGER NOT NULL,
	is_active BOOLEAN NOT NULL DEFAULT true,
	organization_id INTEGER NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shifts_organization_id
	ON public.shifts (organization_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_organization_name
	ON public.shifts (organization_id, name);

CREATE TABLE IF NOT EXISTS public.shift_breaks (
	id SERIAL PRIMARY KEY,
	break_name TEXT NOT NULL,
	start_minutes_from_shift_start INTEGER NOT NULL,
	duration_minutes INTEGER NOT NULL,
	is_mandatory BOOLEAN NOT NULL DEFAULT false,
	break_order INTEGER NOT NULL,
	shift_id INTEGER NOT NULL,
	organization_id INTEGER NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shift_breaks_organization_id
	ON public.shift_breaks (organization_id);

CREATE TABLE IF NOT EXISTS public.holiday_calendars (
	id SERIAL PRIMARY KEY,
	name VARCHAR(255) NOT NULL,
	timezone VARCHAR(64) NOT NULL,
	effective_from DATE NOT NULL,
	effective_to DATE NOT NULL,
	organization_id INTEGER NOT NULL,
	deleted_at TIMESTAMP,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS name_unique
	ON public.holiday_calendars (organization_id, name);

CREATE TABLE IF NOT EXISTS public.weekly_off_rules (
	id SERIAL PRIMARY KEY,
	weekday INTEGER NOT NULL,
	calendar_id INTEGER NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS weekly_off_unique
	ON public.weekly_off_rules (calendar_id, weekday);

CREATE TABLE IF NOT EXISTS public.holiday_dates (
	id SERIAL PRIMARY KEY,
	name VARCHAR(255) NOT NULL,
	date DATE NOT NULL,
	calendar_id INTEGER NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS holiday_date_unique
	ON public.holiday_dates (calendar_id, date);

CREATE TABLE IF NOT EXISTS public.machine_unavailabilities (
	id SERIAL PRIMARY KEY,
	organization_id INTEGER NOT NULL,
	machine_id INTEGER NOT NULL,
	unavailable_date DATE NOT NULL,
	reason TEXT,
	created_by_user_id TEXT,
	created_at TIMESTAMP NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS machine_unavailability_machine_date_unique
	ON public.machine_unavailabilities (machine_id, unavailable_date);

CREATE INDEX IF NOT EXISTS idx_machine_unavailabilities_org_id
	ON public.machine_unavailabilities (organization_id);

CREATE INDEX IF NOT EXISTS idx_machine_unavailabilities_machine_id
	ON public.machine_unavailabilities (machine_id);

CREATE INDEX IF NOT EXISTS idx_machine_unavailabilities_date
	ON public.machine_unavailabilities (unavailable_date);

CREATE TABLE IF NOT EXISTS public.part_events (
	sample_time TIMESTAMPTZ NOT NULL,
	organization_id TEXT NOT NULL,
	machine_id TEXT NOT NULL,
	controller_type TEXT NOT NULL,
	part_count BIGINT NOT NULL,
	cycle_time DOUBLE PRECISION,
	spindle_time BIGINT,
	poweron_time BIGINT,
	cutting_time BIGINT,
	spindle_time_diff BIGINT,
	poweron_time_diff BIGINT,
	cutting_time_diff BIGINT,
	spindle_efficiency DOUBLE PRECISION,
	scheduled_operation_id INTEGER,
	production_run_id INTEGER,
	work_order_ref TEXT,
	part_no TEXT,
	operation_number INTEGER,
	operation_name TEXT,
	target_quantity INTEGER,
	estimated_cycle_time_minutes INTEGER,
	classification TEXT NOT NULL DEFAULT 'STANDARD',
	classification_reason TEXT NOT NULL DEFAULT 'Standard classification',
	received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_part_events_classification CHECK (
		classification IN ('STANDARD', 'REWORK')
	)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_part_events_org_machine_time
	ON public.part_events (organization_id, machine_id, sample_time);

CREATE INDEX IF NOT EXISTS idx_part_events_machine_time
	ON public.part_events (organization_id, machine_id, sample_time DESC);

CREATE INDEX IF NOT EXISTS idx_part_events_org_time
	ON public.part_events (organization_id, sample_time DESC);

CREATE INDEX IF NOT EXISTS idx_part_events_org_sample_time
	ON public.part_events (organization_id, sample_time);

CREATE INDEX IF NOT EXISTS idx_part_events_production_run
	ON public.part_events (production_run_id);

CREATE INDEX IF NOT EXISTS part_events_sample_time_idx
	ON public.part_events (sample_time DESC);

CREATE TABLE IF NOT EXISTS public.metrics (
	batch_id TEXT NOT NULL,
	organization_id TEXT NOT NULL,
	machine_id TEXT NOT NULL,
	controller_type TEXT,
	metric_name TEXT NOT NULL,
	metric_value DOUBLE PRECISION,
	unit TEXT,
	status TEXT,
	labels JSONB,
	collected_at TIMESTAMPTZ NOT NULL,
	sample_time TIMESTAMPTZ NOT NULL,
	schema_version TEXT NOT NULL,
	received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS metrics_unique_idx
	ON public.metrics (batch_id, machine_id, metric_name, sample_time);

CREATE INDEX IF NOT EXISTS metrics_organization_time_idx
	ON public.metrics (organization_id, sample_time DESC);

CREATE TABLE IF NOT EXISTS public.metrics_availability_15s (
	machine_id TEXT NOT NULL,
	organization_id TEXT NOT NULL,
	op_date TIMESTAMPTZ NOT NULL,
	availability TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_metrics_availability_15s_machine_time
	ON public.metrics_availability_15s (organization_id, machine_id, op_date);

CREATE TABLE IF NOT EXISTS public.downtime_reasons (
	id SERIAL PRIMARY KEY,
	reason TEXT NOT NULL,
	category TEXT NOT NULL,
	organization_id INTEGER NOT NULL REFERENCES public.organizations (id),
	CONSTRAINT chk_downtime_reasons_category CHECK (
		category IN ('management', 'performance')
	)
);

CREATE INDEX IF NOT EXISTS idx_downtime_reasons_organization_id
	ON public.downtime_reasons (organization_id);

CREATE TABLE IF NOT EXISTS public.downtime_events (
	id SERIAL PRIMARY KEY,
	user_id TEXT,
	organization_id INTEGER NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
	machine_id INTEGER NOT NULL REFERENCES public.machines (id) ON DELETE CASCADE,
	source TEXT NOT NULL DEFAULT 'manual',
	reason_id INTEGER REFERENCES public.downtime_reasons (id),
	production_run_id INTEGER REFERENCES public.production_runs (id) ON DELETE SET NULL,
	description TEXT,
	start_time TIMESTAMPTZ NOT NULL,
	end_time TIMESTAMPTZ,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	CONSTRAINT chk_downtime_events_source CHECK (source IN ('manual', 'auto'))
);

CREATE INDEX IF NOT EXISTS idx_downtime_events_machine_time
	ON public.downtime_events (machine_id, start_time);

CREATE INDEX IF NOT EXISTS idx_downtime_events_org_time_range
	ON public.downtime_events (organization_id, start_time);

CREATE TABLE IF NOT EXISTS public.machine_events (
	id SERIAL PRIMARY KEY,
	organization_id INTEGER NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
	machine_id INTEGER NOT NULL REFERENCES public.machines (id) ON DELETE CASCADE,
	user_id TEXT NOT NULL,
	event_type TEXT NOT NULL,
	message TEXT NOT NULL,
	is_active BOOLEAN NOT NULL DEFAULT true,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_machine_events_org
	ON public.machine_events (organization_id);

CREATE INDEX IF NOT EXISTS idx_machine_events_machine
	ON public.machine_events (machine_id);
