import type { DbClient } from "../../db/client.js";

export type RiskDriverSeededIds = {
	organizationId: number;
	machineBehindPaceId: number;
	machineUnavailabilityId: number;
	machineUpstreamId: number;
	machineHealthyId: number;
	behindPaceOperationId: number;
	unavailabilityOperationId: number;
	upstreamOperation10Id: number;
	upstreamOperation20Id: number;
	healthyOperationId: number;
	unavailabilityId: number;
	shiftId: number;
};

const ORG_NAME = "OTD-19 Risk Driver Demo";
const ORG_SLUG = "otd-19-risk-driver-demo";

function randomOperatorId(): string {
	const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
	let result = "";
	for (let i = 0; i < 32; i++) {
		result += chars.charAt(Math.floor(Math.random() * chars.length));
	}
	return result;
}

async function cleanupRiskDriverOrg(db: DbClient): Promise<void> {
	const [existing] = (await db`
		SELECT id FROM public.organizations WHERE slug = ${ORG_SLUG}
	`) as { id: number }[];

	if (!existing) {
		return;
	}

	await db`DELETE FROM public.part_events WHERE organization_id = ${ORG_SLUG}`;
	await db`DELETE FROM public.production_runs WHERE organization_id = ${existing.id}`;
	await db`DELETE FROM public.machine_unavailabilities WHERE organization_id = ${existing.id}`;
	await db`DELETE FROM public.shift_breaks WHERE organization_id = ${existing.id}`;
	await db`DELETE FROM public.shifts WHERE organization_id = ${existing.id}`;
	await db`DELETE FROM public.scheduled_operations WHERE organization_id = ${existing.id}`;
	await db`DELETE FROM public.machines WHERE organization_id = ${existing.id}`;
	await db`DELETE FROM public.organizations WHERE id = ${existing.id}`;
}

export async function seedRiskDriverFixtures(db: DbClient): Promise<RiskDriverSeededIds> {
	await cleanupRiskDriverOrg(db);

	const now = new Date();

	const [org] = (await db`
		INSERT INTO public.organizations (name, slug)
		VALUES (${ORG_NAME}, ${ORG_SLUG})
		RETURNING id
	`) as { id: number }[];

	if (!org) {
		throw new Error("Risk driver fixture seeding failed: organization not created");
	}

	const machines = (await db`
		INSERT INTO public.machines (
			name, ip_address, controller_type, machine_model, category, organization_id
		)
		VALUES
			('OTD-19-Behind-Pace', '10.19.0.11', 'Fanuc', 'VMC-11', 'Milling', ${org.id}),
			('OTD-19-Unavailability', '10.19.0.12', 'Fanuc', 'VMC-12', 'Milling', ${org.id}),
			('OTD-19-Upstream', '10.19.0.13', 'Fanuc', 'VMC-13', 'Milling', ${org.id}),
			('OTD-19-Healthy', '10.19.0.14', 'Fanuc', 'VMC-14', 'Milling', ${org.id})
		RETURNING id, name
	`) as { id: number; name: string }[];

	const machineByName = new Map(machines.map((m) => [m.name, m.id]));
	const machineBehindPaceId = machineByName.get("OTD-19-Behind-Pace");
	const machineUnavailabilityId = machineByName.get("OTD-19-Unavailability");
	const machineUpstreamId = machineByName.get("OTD-19-Upstream");
	const machineHealthyId = machineByName.get("OTD-19-Healthy");

	if (!machineBehindPaceId || !machineUnavailabilityId || !machineUpstreamId || !machineHealthyId) {
		throw new Error("Risk driver fixture seeding failed: machines not created");
	}

	const [shift] = (await db`
		INSERT INTO public.shifts (name, start_local, duration_minutes, organization_id)
		VALUES ('Day Shift', '08:00:00', 540, ${org.id})
		RETURNING id
	`) as { id: number }[];

	if (!shift) {
		throw new Error("Risk driver fixture seeding failed: shift not created");
	}

	await db`
		INSERT INTO public.shift_breaks (
			break_name, start_minutes_from_shift_start, duration_minutes,
			is_mandatory, break_order, shift_id, organization_id
		)
		VALUES ('Lunch', 240, 60, true, 1, ${shift.id}, ${org.id})
	`;

	const twoDaysAgo = new Date(now.getTime() - 2 * 86400000).toISOString();
	const oneDayAgo = new Date(now.getTime() - 86400000).toISOString();
	const twoDaysFromNow = new Date(now.getTime() + 2 * 86400000).toISOString();
	const threeDaysFromNow = new Date(now.getTime() + 3 * 86400000).toISOString();
	const fiveDaysFromNow = new Date(now.getTime() + 5 * 86400000).toISOString();
	const tomorrow = new Date(now.getTime() + 86400000).toISOString().slice(0, 10);

	const operations = [
		{
			key: "behindPaceOperationId",
			workOrderRef: "WO-BEHIND-PACE",
			partNo: "PART-BP",
			operationName: "Milling",
			operationNumber: 10,
			targetQuantity: 100,
			plannedStartDate: twoDaysAgo,
			plannedFinishDate: twoDaysFromNow,
			estimatedCycleTimeMinutes: 10,
			estimatedSetupTimeMinutes: 5,
			assignedMachineId: machineBehindPaceId,
			status: "released" as const,
		},
		{
			key: "unavailabilityOperationId",
			workOrderRef: "WO-UNAVAILABILITY",
			partNo: "PART-UA",
			operationName: "Milling",
			operationNumber: 10,
			targetQuantity: 200,
			plannedStartDate: oneDayAgo,
			plannedFinishDate: threeDaysFromNow,
			estimatedCycleTimeMinutes: 10,
			estimatedSetupTimeMinutes: 5,
			assignedMachineId: machineUnavailabilityId,
			status: "released" as const,
		},
		{
			key: "upstreamOperation10Id",
			workOrderRef: "WO-UPSTREAM-BLOCK",
			partNo: "PART-UB",
			operationName: "Setup",
			operationNumber: 10,
			targetQuantity: 50,
			plannedStartDate: oneDayAgo,
			plannedFinishDate: threeDaysFromNow,
			estimatedCycleTimeMinutes: 10,
			estimatedSetupTimeMinutes: 5,
			assignedMachineId: machineUpstreamId,
			status: "released" as const,
		},
		{
			key: "upstreamOperation20Id",
			workOrderRef: "WO-UPSTREAM-BLOCK",
			partNo: "PART-UB",
			operationName: "Milling",
			operationNumber: 20,
			targetQuantity: 50,
			plannedStartDate: oneDayAgo,
			plannedFinishDate: threeDaysFromNow,
			estimatedCycleTimeMinutes: 10,
			estimatedSetupTimeMinutes: 5,
			assignedMachineId: machineUpstreamId,
			status: "released" as const,
		},
		{
			key: "healthyOperationId",
			workOrderRef: "WO-HEALTHY",
			partNo: "PART-HL",
			operationName: "Milling",
			operationNumber: 10,
			targetQuantity: 100,
			plannedStartDate: oneDayAgo,
			plannedFinishDate: fiveDaysFromNow,
			estimatedCycleTimeMinutes: 10,
			estimatedSetupTimeMinutes: 5,
			assignedMachineId: machineHealthyId,
			status: "released" as const,
		},
	];

	const ids: Record<string, number> = {
		organizationId: org.id,
		machineBehindPaceId,
		machineUnavailabilityId,
		machineUpstreamId,
		machineHealthyId,
		shiftId: shift.id,
	};

	for (const operation of operations) {
		const [row] = (await db`
			INSERT INTO public.scheduled_operations (
				work_order_ref, part_no, operation_name, operation_number, target_quantity,
				planned_start_date, planned_finish_date, estimated_cycle_time_minutes,
				estimated_setup_time_minutes, assigned_machine_id, organization_id, status,
				erp_machine_no, consider_batch_quantity
			)
			VALUES (
				${operation.workOrderRef}, ${operation.partNo}, ${operation.operationName},
				${operation.operationNumber}, ${operation.targetQuantity},
				${operation.plannedStartDate}, ${operation.plannedFinishDate},
				${operation.estimatedCycleTimeMinutes}, ${operation.estimatedSetupTimeMinutes},
				${operation.assignedMachineId}, ${org.id}, ${operation.status},
				NULL, false
			)
			RETURNING id
		`) as { id: number }[];

		if (!row) {
			throw new Error(`Risk driver fixture seeding failed: missing ID for ${operation.key}`);
		}

		ids[operation.key] = row.id;
	}

	const runs = [
		{
			scheduledOperationId: ids.behindPaceOperationId,
			actualStartTime: oneDayAgo,
			quantityProduced: 10,
			organizationId: org.id,
		},
		{
			scheduledOperationId: ids.unavailabilityOperationId,
			actualStartTime: oneDayAgo,
			quantityProduced: 50,
			organizationId: org.id,
		},
		{
			scheduledOperationId: ids.upstreamOperation20Id,
			actualStartTime: oneDayAgo,
			quantityProduced: 13,
			organizationId: org.id,
		},
		{
			scheduledOperationId: ids.healthyOperationId,
			actualStartTime: oneDayAgo,
			quantityProduced: 17,
			organizationId: org.id,
		},
	];

	for (const run of runs) {
		await db`
			INSERT INTO public.production_runs (
				scheduled_operation_id, actual_start_time, quantity_produced,
				actual_downtime_minutes, status, operator_id, organization_id
			)
			VALUES (
				${run.scheduledOperationId}, ${run.actualStartTime}, ${run.quantityProduced},
				0, 'active', ${randomOperatorId()}, ${run.organizationId}
			)
		`;
	}

	await db`
		INSERT INTO public.part_events (
			sample_time, organization_id, machine_id, controller_type,
			part_count, cycle_time, scheduled_operation_id
		)
		VALUES (
			${now.toISOString()}, ${ORG_SLUG}, 'OTD-19-Behind-Pace', 'Fanuc',
			10, 1800, ${ids.behindPaceOperationId}
		)
	`;

	const [unavailability] = (await db`
		INSERT INTO public.machine_unavailabilities (
			organization_id, machine_id, unavailable_date, reason
		)
		VALUES (${org.id}, ${machineUnavailabilityId}, ${tomorrow}, 'Planned maintenance')
		RETURNING id
	`) as { id: number }[];

	if (!unavailability) {
		throw new Error("Risk driver fixture seeding failed: unavailability not created");
	}

	ids.unavailabilityId = unavailability.id;

	return ids as RiskDriverSeededIds;
}
