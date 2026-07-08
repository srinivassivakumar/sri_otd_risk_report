DROP TABLE IF EXISTS public.production_runs;
DROP TABLE IF EXISTS public.scheduled_operations;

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
	assigned_machine_id INTEGER,
	organization_id INTEGER NOT NULL,
	status TEXT NOT NULL DEFAULT 'scheduled',
	rework BOOLEAN NOT NULL DEFAULT false,
	erp_machine_no TEXT,
	nc_program_name TEXT,
	nc_program_key TEXT,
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

CREATE TABLE IF NOT EXISTS public.production_runs (
	id SERIAL PRIMARY KEY,
	scheduled_operation_id INTEGER NOT NULL REFERENCES public.scheduled_operations (id) ON DELETE CASCADE,
	actual_start_time TIMESTAMPTZ NOT NULL,
	actual_end_time TIMESTAMPTZ,
	quantity_produced INTEGER NOT NULL DEFAULT 0,
	status TEXT NOT NULL DEFAULT 'active',
	operator_id TEXT NOT NULL,
	organization_id INTEGER NOT NULL,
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
