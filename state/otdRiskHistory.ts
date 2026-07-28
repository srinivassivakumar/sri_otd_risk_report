import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const OTD_RISK_CALCULATION_VERSION = "independent-operation-bounds-v2";

export interface OtdRiskSnapshotItem {
	workOrderRef: string;
	projectedLateHours: number | null;
	riskScore: number;
	severity: "watch" | "at risk";
	drivingScheduledOperationId: number;
}

export interface OtdRiskSnapshot {
	capturedAt: string;
	calculationVersion?: string;
	items: OtdRiskSnapshotItem[];
}

const MAX_SNAPSHOTS = 30;

function historyPath(organizationId: number): string {
	return join(import.meta.dirname, `otd-risk-history-${organizationId}.json`);
}

export async function readOtdRiskHistory(organizationId: number): Promise<OtdRiskSnapshot[]> {
	try {
		const parsed = JSON.parse(await readFile(historyPath(organizationId), "utf8")) as unknown;
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(
			(value): value is OtdRiskSnapshot =>
				typeof value === "object" &&
				value !== null &&
				typeof (value as OtdRiskSnapshot).capturedAt === "string" &&
				Array.isArray((value as OtdRiskSnapshot).items),
		);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw error;
	}
}

export async function commitOtdRiskSnapshot(
	organizationId: number,
	snapshot: OtdRiskSnapshot,
): Promise<void> {
	const filePath = historyPath(organizationId);
	const previous = await readOtdRiskHistory(organizationId);
	const next = [...previous, snapshot]
		.toSorted((a, b) => new Date(a.capturedAt).getTime() - new Date(b.capturedAt).getTime())
		.slice(-MAX_SNAPSHOTS);
	await mkdir(dirname(filePath), { recursive: true });
	const temporaryPath = `${filePath}.${process.pid}.tmp`;
	await writeFile(temporaryPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
	await rename(temporaryPath, filePath);
}
