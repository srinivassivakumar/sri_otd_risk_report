export interface CrossWorkOrderPeer {
	workOrderRef: string;
	scheduledOperationId: number;
	operationNumber: number;
	operationName: string;
	machineName: string;
	partNo: string;
	projectedWorkOrderLateHours?: number | null;
	hoursShort?: number | null;
	notStarted?: boolean;
}

export interface CrossWorkOrderPattern {
	exactProcessPeers: CrossWorkOrderPeer[];
	sameOperationNumberPeers: CrossWorkOrderPeer[];
}

interface PatternOperation extends CrossWorkOrderPeer {
	isWorkOrderDriver: boolean;
}

function normalized(value: string): string {
	return value.trim().toUpperCase();
}

export function buildCrossWorkOrderPatterns(
	operations: PatternOperation[],
): Map<number, CrossWorkOrderPattern> {
	const drivers = operations.filter((operation) => operation.isWorkOrderDriver);
	return new Map(
		drivers.map((operation) => {
			const peers = drivers.filter(
				(candidate) =>
					candidate.scheduledOperationId !== operation.scheduledOperationId &&
					candidate.workOrderRef !== operation.workOrderRef &&
					candidate.operationNumber === operation.operationNumber,
			);
			const exactProcessPeers = peers.filter(
				(candidate) =>
					normalized(candidate.operationName) === normalized(operation.operationName) &&
					normalized(candidate.machineName) === normalized(operation.machineName) &&
					normalized(candidate.partNo) === normalized(operation.partNo),
			);
			const exactIds = new Set(
				exactProcessPeers.map((candidate) => candidate.scheduledOperationId),
			);
			return [
				operation.scheduledOperationId,
				{
					exactProcessPeers: exactProcessPeers.toSorted((a, b) =>
						a.workOrderRef.localeCompare(b.workOrderRef),
					),
					sameOperationNumberPeers: peers
						.filter((candidate) => !exactIds.has(candidate.scheduledOperationId))
						.toSorted((a, b) => a.workOrderRef.localeCompare(b.workOrderRef)),
				},
			];
		}),
	);
}
