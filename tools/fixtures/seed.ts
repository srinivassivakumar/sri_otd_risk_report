import type { DbClient } from "../../db/client.js";

type OrganizationSeed = {
	key: string;
	name: string;
	slug: string;
};

type MachineSeed = {
	key: string;
	name: string;
	ipAddress: string;
	controllerType: string;
	machineModel: string;
	category: string;
	organizationKey: string;
};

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
	assignedMachineKey?: string;
	runQuantityProduced?: number;
	runDowntimeMinutes?: number;
};

type SeedOverrides = {
	baseDate?: string;
	operations?: OperationSeed[];
	organizations?: OrganizationSeed[];
	machines?: MachineSeed[];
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

const defaultOrganizations: OrganizationSeed[] = [
	{ key: "mexo", name: "Mexo Technologies", slug: "mexo" },
	{ key: "cyient", name: "Cyient DLM Limited", slug: "cyient" },
];

const defaultMachines: MachineSeed[] = [
	{
		key: "vmc01",
		name: "VMC-01",
		ipAddress: "192.168.5.13",
		controllerType: "Fanuc",
		machineModel: "VMC-01",
		category: "Turning",
		organizationKey: "mexo",
	},
	{
		key: "cncTc13",
		name: "CNC-TC-13",
		ipAddress: "192.168.5.11",
		controllerType: "Fanuc",
		machineModel: "CNC-TC-13",
		category: "Turning",
		organizationKey: "mexo",
	},
	{
		key: "dmg005",
		name: "DMG-005",
		ipAddress: "192.168.5.15",
		controllerType: "Haas",
		machineModel: "DMG-005",
		category: "Milling",
		organizationKey: "cyient",
	},
];

const defaultOperations: OperationSeed[] = [
	{
		key: "op1",
		workOrderRef: "2263",
		partNo: "759",
		name: "Milling",
		number: 50,
		targetQuantity: 2,
		organizationId: 1,
		status: "scheduled",
	},
	{
		key: "op2",
		workOrderRef: "2248",
		partNo: "AL-Clamp",
		name: "Milling",
		number: 20,
		targetQuantity: 63,
		organizationId: 1,
		status: "released",
	},
	{
		key: "op3",
		workOrderRef: "20046095",
		partNo: "DH662Z2110-1-MC",
		name: "TURNING",
		number: 50,
		targetQuantity: 60,
		organizationId: 1,
		status: "completed",
	},
	{
		key: "op4",
		workOrderRef: "20046100",
		partNo: "BRACKET-01",
		name: "Milling",
		number: 10,
		targetQuantity: 100,
		organizationId: 1,
		status: "cancelled",
	},
	{
		key: "op5",
		workOrderRef: "3001",
		partNo: "CY-PART-A",
		name: "Drilling",
		number: 10,
		targetQuantity: 200,
		organizationId: 2,
		status: "scheduled",
	},
	{
		key: "op6",
		workOrderRef: "2250",
		partNo: "FLANGE-02",
		name: "Turning",
		number: 30,
		targetQuantity: 150,
		organizationId: 1,
		status: "scheduled",
		hasActiveRun: true,
		assignedMachineKey: "vmc01",
		runQuantityProduced: 50,
		runDowntimeMinutes: 15,
	},
	{
		key: "op7",
		workOrderRef: "2251",
		partNo: "SHAFT-03",
		name: "Grinding",
		number: 40,
		targetQuantity: 80,
		organizationId: 1,
		status: "cancelled",
		hasActiveRun: true,
	},
	{
		key: "upstreamChainOp1",
		workOrderRef: "WO-CHAIN",
		partNo: "PART-1230",
		name: "Milling-Setup1",
		number: 10,
		targetQuantity: 100,
		organizationId: 2,
		status: "completed",
	},
	{
		key: "upstreamChainOp2",
		workOrderRef: "WO-CHAIN",
		partNo: "PART-1231",
		name: "Milling-Setup1",
		number: 10,
		targetQuantity: 100,
		organizationId: 2,
		status: "released",
	},
	{
		key: "upstreamChainOp3",
		workOrderRef: "WO-CHAIN",
		partNo: "PART-1230",
		name: "Milling-Setup2",
		number: 20,
		targetQuantity: 100,
		organizationId: 2,
		status: "completed",
	},
	{
		key: "upstreamChainOp4",
		workOrderRef: "WO-CHAIN",
		partNo: "PART-1231",
		name: "Milling-Setup2",
		number: 20,
		targetQuantity: 100,
		organizationId: 2,
		status: "released",
	},
	{
		key: "upstreamChainOp5",
		workOrderRef: "WO-CHAIN",
		partNo: "PART-1230",
		name: "Milling-Setup3",
		number: 30,
		targetQuantity: 100,
		organizationId: 2,
		status: "released",
	},
	{
		key: "upstreamChainOp6",
		workOrderRef: "WO-CHAIN",
		partNo: "PART-1231",
		name: "Milling-Setup3",
		number: 30,
		targetQuantity: 100,
		organizationId: 2,
		status: "scheduled",
	},
];

function randomOperatorId(): string {
	const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
	let result = "";
	for (let i = 0; i < 32; i++) {
		result += chars.charAt(Math.floor(Math.random() * chars.length));
	}
	return result;
}

export async function seedFixtures(
	db: DbClient,
	overrides: SeedOverrides = {},
): Promise<SeededIds> {
	const baseDate = overrides.baseDate ?? "2026-07-06T00:00:00.000Z";
	const organizations = overrides.organizations ?? defaultOrganizations;
	const machines = overrides.machines ?? defaultMachines;
	const operations = overrides.operations ?? defaultOperations;
	const ids: SeededIds = {};

	const orgIds: Record<string, { id: number; slug: string }> = {};
	for (const org of organizations) {
		const [row] = (await db`
			INSERT INTO public.organizations (name, slug)
			VALUES (${org.name}, ${org.slug})
			RETURNING id
		`) as { id: number }[];
		if (!row) {
			throw new Error(`Fixture seeding failed: missing ID for ${org.key}`);
		}
		orgIds[org.key] = { id: row.id, slug: org.slug };
	}

	const machineIds: Record<string, number> = {};
	for (const machine of machines) {
		const orgId = orgIds[machine.organizationKey];
		if (!orgId) {
			throw new Error(`Fixture seeding failed: unknown organization ${machine.organizationKey}`);
		}
		const [row] = (await db`
			INSERT INTO public.machines (
				name, ip_address, controller_type, machine_model,
				category, organization_id
			)
			VALUES (
				${machine.name}, ${machine.ipAddress}, ${machine.controllerType},
				${machine.machineModel}, ${machine.category}, ${orgId.id}
			)
			RETURNING id
		`) as { id: number }[];
		if (!row) {
			throw new Error(`Fixture seeding failed: missing ID for ${machine.key}`);
		}
		machineIds[machine.key] = row.id;
	}

	for (const operation of operations) {
		const machineId = operation.assignedMachineKey
			? machineIds[operation.assignedMachineKey]
			: null;
		const erpMachineNo = operation.assignedMachineKey
			? (machines.find((m) => m.key === operation.assignedMachineKey)?.name ?? null)
			: null;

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
				assigned_machine_id,
				organization_id,
				status,
				erp_machine_no,
				consider_batch_quantity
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
				${machineId},
				${operation.organizationId},
				${operation.status},
				${erpMachineNo},
				false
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
				actual_downtime_minutes,
				status,
				operator_id,
				organization_id
			)
			VALUES (
				${ids[operation.key]},
				${baseDate},
				${operation.runQuantityProduced ?? 0},
				${operation.runDowntimeMinutes ?? 0},
				'active',
				${randomOperatorId()},
				${operation.organizationId}
			)
		`;
	}

	// Seed a small set of realistic part events for the active-run operation.
	// Timestamps are deliberately earlier than the test events so they do not
	// interfere with tests that rely on the most recent samples.
	const activeRunOp = operations.find((op) => op.key === "op6");
	const mexo = orgIds.mexo;
	const vmc01 = machines.find((m) => m.key === "vmc01");
	if (activeRunOp && mexo && vmc01) {
		const baseTime = new Date(baseDate);
		for (let i = 0; i < 10; i++) {
			const sampleTime = new Date(baseTime.getTime() - (10 - i) * 60000);
			await db`
				INSERT INTO public.part_events (
					sample_time,
					organization_id,
					machine_id,
					controller_type,
					part_count,
					cycle_time,
					scheduled_operation_id,
					work_order_ref,
					part_no,
					operation_number,
					operation_name,
					target_quantity,
					estimated_cycle_time_minutes
				)
				VALUES (
					${sampleTime},
					${mexo.slug},
					${vmc01.name},
					'FANUC',
					${1000 + i},
					${30 + (i % 3) * 5},
					${ids[activeRunOp.key]},
					${activeRunOp.workOrderRef},
					${activeRunOp.partNo},
					${activeRunOp.number},
					${activeRunOp.name},
					${activeRunOp.targetQuantity},
					10
				)
			`;
		}
	}

	return ids;
}

export async function seedCapacityFixtures(db: DbClient): Promise<CapacitySeededIds> {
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

export async function seedCapacityHoliday(db: DbClient, calendarId: number): Promise<void> {
	await db`
		INSERT INTO public.holiday_dates (name, date, calendar_id)
		VALUES ('Capacity Holiday', '2026-07-08', ${calendarId})
	`;
}

export async function seedUpcomingUnavailabilityFixtures(
	db: DbClient,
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
	db: DbClient,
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

export async function seedRiskPipelineFixtures(db: DbClient): Promise<SeededIds> {
	const now = new Date();
	const pastStart = new Date(now.getTime() - 86400000 * 5).toISOString();
	const pastDeadline = new Date(now.getTime() - 86400000 * 3).toISOString();
	const futureDeadline = new Date(now.getTime() + 86400000 * 10).toISOString();

	const operations: OperationSeed[] = [
		{
			key: "WO-SCH",
			workOrderRef: "WO-SCH",
			partNo: "PART-S",
			name: "Scheduled Op",
			number: 1,
			targetQuantity: 100,
			organizationId: 1,
			status: "scheduled",
		},
		{
			key: "WO-REL",
			workOrderRef: "WO-REL",
			partNo: "PART-R",
			name: "Released Op",
			number: 2,
			targetQuantity: 200,
			organizationId: 1,
			status: "released",
		},
		{
			key: "WO-COM",
			workOrderRef: "WO-COM",
			partNo: "PART-C",
			name: "Completed Op",
			number: 3,
			targetQuantity: 10000,
			organizationId: 1,
			status: "completed",
		},
		{
			key: "WO-CAN",
			workOrderRef: "WO-CAN",
			partNo: "PART-X",
			name: "Cancelled Op",
			number: 4,
			targetQuantity: 5000,
			organizationId: 1,
			status: "cancelled",
		},
	];

	const ids: SeededIds = {};

	for (const operation of operations) {
		const isClosed = operation.status === "completed" || operation.status === "cancelled";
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
				${pastStart},
				${isClosed ? pastDeadline : futureDeadline},
				${operation.status === "completed" ? 120 : operation.status === "cancelled" ? 60 : 10},
				${operation.status === "completed" ? 30 : operation.status === "cancelled" ? 15 : 5},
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

	return ids;
}
