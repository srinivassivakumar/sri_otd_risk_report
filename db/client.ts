import { AsyncLocalStorage } from "node:async_hooks";
import postgres from "postgres";
import { env } from "../env.js";

function buildUrl(): string {
	return `postgres://${encodeURIComponent(env.PGUSER)}:${encodeURIComponent(env.PGPASSWORD)}@${env.PGHOST}:${env.PGPORT}/${env.PGDATABASE}?sslmode=${env.PGSSLMODE}`;
}

export type DbClient = postgres.Sql<Record<string, unknown>>;

let _db: DbClient | null = null;
const snapshotClient = new AsyncLocalStorage<DbClient>();

export function getDb(): DbClient {
	const activeSnapshot = snapshotClient.getStore();
	if (activeSnapshot) return activeSnapshot;
	if (!_db) {
		_db = postgres(buildUrl(), { transform: { undefined: null } }) as DbClient;
	}
	return _db;
}

export async function endDb(): Promise<void> {
	if (!_db) return;
	const client = _db;
	_db = null;
	await client.end({ timeout: 5 });
}

export interface DatabaseSnapshot {
	database: string;
	user: string;
	serverAddress: string;
	serverPort: number;
	timezone: string;
	snapshotTime: string;
	isolationLevel: string;
	readOnly: boolean;
}

export function hasActiveDatabaseSnapshot(): boolean {
	return snapshotClient.getStore() !== undefined;
}

export async function withReadOnlySnapshot<T>(
	callback: (snapshot: DatabaseSnapshot) => Promise<T>,
): Promise<T> {
	const activeSnapshot = snapshotClient.getStore();
	if (activeSnapshot) {
		const [row] = await activeSnapshot`
			SELECT
				current_database() AS database,
				current_user AS "user",
				COALESCE(inet_server_addr()::text, 'local') AS server_address,
				COALESCE(inet_server_port(), 0)::int AS server_port,
				current_setting('TimeZone') AS timezone,
				transaction_timestamp() AS snapshot_time,
				current_setting('transaction_isolation') AS isolation_level,
				current_setting('transaction_read_only')::boolean AS read_only
		`;
		return callback({
			database: String(row?.database ?? ""),
			user: String(row?.user ?? ""),
			serverAddress: String(row?.server_address ?? ""),
			serverPort: Number(row?.server_port ?? 0),
			timezone: String(row?.timezone ?? "UTC"),
			snapshotTime: new Date(String(row?.snapshot_time)).toISOString(),
			isolationLevel: String(row?.isolation_level ?? ""),
			readOnly: Boolean(row?.read_only),
		});
	}

	return getDb().begin("isolation level repeatable read read only", async (transaction) =>
		snapshotClient.run(transaction as unknown as DbClient, async () => {
			const [row] = await transaction`
				SELECT
					current_database() AS database,
					current_user AS "user",
					COALESCE(inet_server_addr()::text, 'local') AS server_address,
					COALESCE(inet_server_port(), 0)::int AS server_port,
					current_setting('TimeZone') AS timezone,
					transaction_timestamp() AS snapshot_time,
					current_setting('transaction_isolation') AS isolation_level,
					current_setting('transaction_read_only')::boolean AS read_only
			`;
			return callback({
				database: String(row?.database ?? ""),
				user: String(row?.user ?? ""),
				serverAddress: String(row?.server_address ?? ""),
				serverPort: Number(row?.server_port ?? 0),
				timezone: String(row?.timezone ?? "UTC"),
				snapshotTime: new Date(String(row?.snapshot_time)).toISOString(),
				isolationLevel: String(row?.isolation_level ?? ""),
				readOnly: Boolean(row?.read_only),
			});
		}),
	) as Promise<T>;
}

if (import.meta.main) {
	const db = getDb();
	try {
		const rows = await db`SELECT 1 as one`;
		console.log(`Smoke OK: SELECT 1 = ${rows[0]?.one}`);
	} finally {
		await db.end();
	}
}
