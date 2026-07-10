import type { SQL } from "bun";

type OperationSeed = {
	key: string;
	workOrderRef: string;
	partNo: string;
	name: string;
	number: number;
	targetQuantity: number;
	organizationId: number;
	status: "scheduled" | "released" | "completed" | "cancelled";
	hasActiveRun?: boolean;
};

type SeedOverrides = {
	baseDate?: string;
	operations?: OperationSeed[];
};

type SeededIds = Record<string, number>;

type CapacitySeededIds = {
	orgId: number;
	machineId: number;
	calendarId: number;
};

type UpcomingUnavailabilitySeededIds = {
	orgId: number;
	machineId: number;
	otherOrgId: number;
	otherMachineId: number;
};

const defaultOperations: OperationSeed[] = [
	{
		key: "op1",
		workOrderRef: "WO-001",
		partNo: "PART-A",
		name: "Op 1",
		number: 1,
		targetQuantity: 100,
		organizationId: 1,
		status: "scheduled",
	},
	{
		key: "op2",
		workOrderRef: "WO-002",
		partNo: "PART-B",
		name: "Op 2",
		number: 2,
		targetQuantity: 200,
		organizationId: 1,
		status: "released",
	},
	{
		key: "op3",
		workOrderRef: "WO-003",
		partNo: "PART-C",
		name: "Op 3",
		number: 3,
		targetQuantity: 300,
		organizationId: 1,
		status: "completed",
	},
	{
		key: "op4",
		workOrderRef: "WO-004",
		partNo: "PART-D",
		name: "Op 4",
		number: 4,
		targetQuantity: 400,
		organizationId: 1,
		status: "cancelled",
	},
	{
		key: "op5",
		workOrderRef: "WO-005",
		partNo: "PART-E",
		name: "Op 5",
		number: 5,
		targetQuantity: 500,
		organizationId: 2,
		status: "scheduled",
	},
	{
		key: "op6",
		workOrderRef: "WO-006",
		partNo: "PART-F",
		name: "Op 6",
		number: 6,
		targetQuantity: 600,
		organizationId: 1,
		status: "scheduled",
		hasActiveRun: true,
	},
	{
		key: "op7",
		workOrderRef: "WO-007",
		partNo: "PART-G",
		name: "Op 7",
		number: 7,
		targetQuantity: 700,
		organizationId: 1,
		status: "cancelled",
		hasActiveRun: true,
	},
];

export async function seedFixtures(db: SQL, overrides: SeedOverrides = {}): Promise<SeededIds> {
	const baseDate = overrides.baseDate ?? "2026-07-06T00:00:00.000Z";
	const operations = overrides.operations ?? defaultOperations;
	const ids: SeededIds = {};

	for (const operation of operations) {
		const [row] = (await db`
			INSERT INTO public.scheduled_operations (
				work_order_ref,
				part_no,
				operation_name,
				operation_number,
				target_quantity,
				planned_start_date,
				planned_finish_date,
				estimated_cycle_time_minutes,
				estimated_setup_time_minutes,
				organization_id,
				status
			)
			VALUES (
				${operation.workOrderRef},
				${operation.partNo},
				${operation.name},
				${operation.number},
				${operation.targetQuantity},
				${baseDate},
				${baseDate},
				10,
				5,
				${operation.organizationId},
				${operation.status}
			)
			RETURNING id
		`) as { id: number }[];

		if (!row?.id) {
			throw new Error(`Fixture seeding failed: missing ID for ${operation.key}`);
		}

		ids[operation.key] = row.id;
	}

	for (const operation of operations.filter((item) => item.hasActiveRun)) {
		await db`
			INSERT INTO public.production_runs (
				scheduled_operation_id,
				actual_start_time,
				quantity_produced,
				status,
				operator_id,
				organization_id
			)
			VALUES (
				${ids[operation.key]},
				${baseDate},
				0,
				'active',
				${`operator-${operation.key}`},
				${operation.organizationId}
			)
		`;
	}

	return ids;
}

export async function seedCapacityFixtures(db: SQL): Promise<CapacitySeededIds> {
	const [organization] = (await db`
		INSERT INTO public.organizations (name, slug)
		VALUES ('Capacity Test Organization', 'capacity-test')
		RETURNING id
	`) as { id: number }[];

	if (!organization) {
		throw new Error("Fixture seeding failed: organization not created");
	}

	const [machine] = (await db`
		INSERT INTO public.machines (
			name,
			ip_address,
			controller_type,
			machine_model,
			category,
			organization_id
		)
		VALUES (
			'Capacity Machine',
			'10.0.0.7',
			'Fanuc',
			'VMC-500',
			'Milling',
			${organization.id}
		)
		RETURNING id
	`) as { id: number }[];

	if (!machine) {
		throw new Error("Fixture seeding failed: machine not created");
	}

	const [morningShift] = (await db`
		INSERT INTO public.shifts (name, start_local, duration_minutes, organization_id)
		VALUES ('Morning Shift', '08:00:00', 480, ${organization.id})
		RETURNING id
	`) as { id: number }[];

	const [eveningShift] = (await db`
		INSERT INTO public.shifts (name, start_local, duration_minutes, organization_id)
		VALUES ('Evening Shift', '16:00:00', 480, ${organization.id})
		RETURNING id
	`) as { id: number }[];

	if (!morningShift || !eveningShift) {
		throw new Error("Fixture seeding failed: shifts not created");
	}

	await db`
		INSERT INTO public.shift_breaks (
			break_name,
			start_minutes_from_shift_start,
			duration_minutes,
			is_mandatory,
			break_order,
			shift_id,
			organization_id
		)
		VALUES
			('Morning Break', 240, 30, true, 1, ${morningShift.id}, ${organization.id}),
			('Evening Break', 240, 30, true, 1, ${eveningShift.id}, ${organization.id})
	`;

	const [calendar] = (await db`
		INSERT INTO public.holiday_calendars (
			name,
			timezone,
			effective_from,
			effective_to,
			organization_id
		)
		VALUES ('Capacity Calendar', 'UTC', '2026-01-01', '2026-12-31', ${organization.id})
		RETURNING id
	`) as { id: number }[];

	if (!calendar) {
		throw new Error("Fixture seeding failed: calendar not created");
	}

	await db`
		INSERT INTO public.weekly_off_rules (weekday, calendar_id)
		VALUES (0, ${calendar.id})
	`;

	return {
		orgId: organization.id,
		machineId: machine.id,
		calendarId: calendar.id,
	};
}

export async function seedCapacityHoliday(db: SQL, calendarId: number): Promise<void> {
	await db`
		INSERT INTO public.holiday_dates (name, date, calendar_id)
		VALUES ('Capacity Holiday', '2026-07-08', ${calendarId})
	`;
}

export async function seedUpcomingUnavailabilityFixtures(
	db: SQL,
): Promise<UpcomingUnavailabilitySeededIds> {
	const [organization] = (await db`
		INSERT INTO public.organizations (name, slug)
		VALUES ('Upcoming Unavailability Test Org', 'upcoming-unavailability-test')
		RETURNING id
	`) as { id: number }[];

	const [otherOrganization] = (await db`
		INSERT INTO public.organizations (name, slug)
		VALUES ('Other Test Org', 'other-upcoming-unavailability-test')
		RETURNING id
	`) as { id: number }[];

	if (!organization || !otherOrganization) {
		throw new Error("Fixture seeding failed: organizations not created");
	}

	const [machine] = (await db`
		INSERT INTO public.machines (
			name,
			ip_address,
			controller_type,
			machine_model,
			category,
			organization_id
		)
		VALUES (
			'Upcoming Machine',
			'10.10.0.42',
			'Fanuc',
			'VMC-42',
			'Milling',
			${organization.id}
		)
		RETURNING id
	`) as { id: number }[];

	const [otherMachine] = (await db`
		INSERT INTO public.machines (
			name,
			ip_address,
			controller_type,
			machine_model,
			category,
			organization_id
		)
		VALUES (
			'Other Machine',
			'10.10.0.99',
			'Fanuc',
			'VMC-99',
			'Milling',
			${organization.id}
		)
		RETURNING id
	`) as { id: number }[];

	if (!machine || !otherMachine) {
		throw new Error("Fixture seeding failed: machines not created");
	}

	return {
		orgId: organization.id,
		machineId: machine.id,
		otherOrgId: otherOrganization.id,
		otherMachineId: otherMachine.id,
	};
}

export async function seedMachineUnavailability(
	db: SQL,
	options: {
		organizationId: number;
		machineId: number;
		unavailableDate: string;
		reason: string | null;
	},
): Promise<void> {
	await db`
		INSERT INTO public.machine_unavailabilities (
			organization_id,
			machine_id,
			unavailable_date,
			reason
		)
		VALUES (
			${options.organizationId},
			${options.machineId},
			${options.unavailableDate},
			${options.reason}
		)
	`;
}
