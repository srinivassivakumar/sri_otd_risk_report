const fs = require("node:fs");
const path = require("node:path");

function parseEnv(file) {
	const env = {};
	for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
		const line = raw.trim();
		if (!line || line.startsWith("#")) continue;
		const i = line.indexOf("=");
		if (i < 0) continue;
		let v = line.slice(i + 1).trim();
		if ((v.startsWith("\"") && v.endsWith("\"")) || (v.startsWith("'") && v.endsWith("'"))) {
			v = v.slice(1, -1);
		}
		env[line.slice(0, i).trim()] = v;
	}
	return env;
}

const num = (value) => Number(value || 0);
const finite = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const esc = (value) =>
	String(value ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll("\"", "&quot;")
		.replaceAll("'", "&#39;");
const round = (value, digits = 1) => (Number.isFinite(value) ? Number(value.toFixed(digits)) : null);
const pct = (value) => (Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "n/a");
const hm = (minutes) => {
	if (!Number.isFinite(minutes)) return "n/a";
	const sign = minutes < 0 ? "-" : "";
	const total = Math.round(Math.abs(minutes));
	const hours = Math.floor(total / 60);
	const mins = total % 60;
	return hours ? `${sign}${hours}h ${String(mins).padStart(2, "0")}m` : `${sign}${mins}m`;
};
const fmt = (value) => (value instanceof Date ? value.toISOString() : value);
const productionReportWorkOrderRefs = [
	"20045926",
	"20047792",
	"20047961",
	"20047812",
	"20047497",
	"20047962",
	"20047910",
	"20033788",
	"20047898",
	"20047837",
	"20047838",
	"20048195",
	"20048106",
	"20048204",
	"20047846",
	"20048069",
	"20048068",
	"20048067",
	"20046019",
	"20046023",
	"20046009",
	"20043698",
];
const productionReportWorkOrderSet = new Set(productionReportWorkOrderRefs);

function tableHtml(rows) {
	if (!rows?.length) return '<p class="empty">No rows for this source table.</p>';
	const cols = Array.from(
		rows.reduce((set, row) => {
			Object.keys(row).forEach((key) => set.add(key));
			return set;
		}, new Set()),
	);
	return `<div class="table-wrap"><table><thead><tr>${cols
		.map((col) => `<th>${esc(col)}</th>`)
		.join("")}</tr></thead><tbody>${rows
		.map((row) => `<tr>${cols.map((col) => `<td>${esc(fmt(row[col]))}</td>`).join("")}</tr>`)
		.join("")}</tbody></table></div>`;
}

function harmonicNumber(n) {
	if (n <= 1) return 0;
	return Math.log(n) + 0.5772156649;
}

function avgPathLength(n) {
	if (n <= 1) return 0;
	if (n === 2) return 1;
	return 2 * harmonicNumber(n - 1) - (2 * (n - 1)) / n;
}

function mulberry32(seed) {
	return () => {
		seed |= 0;
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function buildTree(data, currentDepth, maxDepth, rng) {
	const n = data.length;
	if (currentDepth >= maxDepth || n <= 1) return { size: n };
	const featureIdx = Math.floor(rng() * data[0].length);
	let minVal = Infinity;
	let maxVal = -Infinity;
	for (const row of data) {
		minVal = Math.min(minVal, row[featureIdx]);
		maxVal = Math.max(maxVal, row[featureIdx]);
	}
	if (minVal === maxVal) return { size: n };
	const splitValue = minVal + rng() * (maxVal - minVal);
	const left = [];
	const right = [];
	for (const row of data) (row[featureIdx] < splitValue ? left : right).push(row);
	return {
		splitFeature: featureIdx,
		splitValue,
		left: buildTree(left, currentDepth + 1, maxDepth, rng),
		right: buildTree(right, currentDepth + 1, maxDepth, rng),
	};
}

function pathLength(sample, node, currentDepth) {
	if (node.size !== undefined) return currentDepth + avgPathLength(node.size);
	return sample[node.splitFeature] < node.splitValue
		? pathLength(sample, node.left, currentDepth + 1)
		: pathLength(sample, node.right, currentDepth + 1);
}

function computeStats(values) {
	const clean = values.map((v) => finite(v)).filter(Number.isFinite);
	const mean = clean.reduce((sum, value) => sum + value, 0) / Math.max(1, clean.length);
	const variance = clean.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, clean.length);
	const std = Math.sqrt(variance) || 0.001;
	return { mean, std };
}

function isolationForestScores(rows, featureFns) {
	if (rows.length < 5) return new Map(rows.map((row) => [row.scheduled_operation_id, 0]));
	const stats = featureFns.map((fn) => computeStats(rows.map(fn)));
	const matrix = rows.map((row) =>
		featureFns.map((fn, i) => {
			const s = stats[i];
			return (finite(fn(row)) - s.mean) / s.std;
		}),
	);
	const rng = mulberry32(42);
	const sampleSize = Math.min(256, matrix.length);
	const maxDepth = Math.ceil(Math.log2(Math.max(sampleSize, 2)));
	const trees = [];
	for (let i = 0; i < 64; i++) {
		const sample = [];
		for (let j = 0; j < sampleSize; j++) sample.push(matrix[Math.floor(rng() * matrix.length)]);
		trees.push(buildTree(sample, 0, maxDepth, rng));
	}
	const c = avgPathLength(sampleSize);
	return new Map(
		rows.map((row, i) => {
			const avgPath = trees.reduce((sum, tree) => sum + pathLength(matrix[i], tree, 0), 0) / trees.length;
			return [row.scheduled_operation_id, Math.pow(2, -avgPath / c)];
		}),
	);
}

function compressSignature(tokens) {
	const out = [];
	for (const token of tokens) {
		if (token && token !== out.at(-1)) out.push(token);
	}
	return out.join(" - ") || "No sequence";
}

const layTokens = {
	"REWORK": "rework work",
	"CUTTING-ZERO-QTY": "cutting happened, but parts were not counted in that session",
	"WAIT/DOWN": "time was spent waiting, stopped, or not cutting",
	"CUTTING-PRODUCTIVE": "cutting happened and parts were counted",
	"OTHER-RUN": "run time was recorded, but it was not a clear cutting session",
};

function laySignature(signature) {
	return signature
		.split(" - ")
		.map((token) => layTokens[token] || token.toLowerCase())
		.join(" -> ");
}

function tokenForLog(row) {
	const duration = finite(row.duration_minutes);
	const spindle = finite(row.spindle_time_minutes);
	const downtime = finite(row.actual_downtime_minutes);
	const qty = finite(row.quantity_in_session);
	const nonSpindle = Math.max(0, duration - spindle);
	const type = String(row.event_type || "").toLowerCase();
	if (type === "rework") return "REWORK";
	if (spindle > 0 && qty === 0) return "CUTTING-ZERO-QTY";
	if (downtime > 0 || nonSpindle >= Math.max(30, spindle)) return "WAIT/DOWN";
	if (spindle > 0 && qty > 0) return "CUTTING-PRODUCTIVE";
	if (duration > 0) return "OTHER-RUN";
	return "";
}

function classifyPattern(row, signature) {
	let dominant = "Mostly steady job";
	let plain = "Nothing stands out strongly. The job does not look like a major problem target from this view.";
	if (row.zero_output_tax >= 0.4) dominant = "Machine cut, but parts were not counted";
	if (row.zero_output_tax >= 0.4) {
		plain = "The machine shows cutting time, but many of those sessions did not report produced parts.";
	} else if (row.non_spindle_ratio >= 0.35) {
		dominant = "Too much time was not cutting";
		plain = "The job spent a large share of its recorded time outside actual cutting.";
	} else if (row.micro_stop_logs >= 3) {
		dominant = "Many short stops";
		plain = "The job was interrupted by repeated small stop or waiting pockets.";
	} else if (row.cycle_cv >= 0.35) {
		dominant = "Part times were uneven";
		plain = "Parts did not come out at a steady rhythm. Some took much longer than others.";
	} else if (row.planning_bias >= 1.5) {
		dominant = "Planned time looks too low";
		plain = "The plan expects the part to finish faster than the floor is actually showing.";
	}
	return {
		dominant,
		reason: plain,
	};
}

function operationPattern(row, logs) {
	const signature = compressSignature(logs.map(tokenForLog));
	const classification = classifyPattern(row, signature);
	const score = finite(row.anomaly_score);
	const level = score >= 0.68 ? "High" : score >= 0.58 ? "Medium" : "Low";
	return {
		signature,
		level,
		score,
		dominant: classification.dominant,
		reason: classification.reason,
		bullets: [
			`Plain meaning: ${classification.reason}`,
			`Time not cutting: ${pct(row.non_spindle_ratio)} of the recorded job time.`,
			`Parts counted during this operation: ${row.produced_qty}.`,
			row.zero_output_tax >= 0.4
				? `Cutting-without-counting signal: ${pct(row.zero_output_tax)} of spindle time was in zero-output sessions.`
				: `Cutting-without-counting signal: ${pct(row.zero_output_tax)}.`,
			row.cycle_cv >= 0.35
				? "Part rhythm: uneven."
				: "Part rhythm: fairly steady from the available part events.",
		],
	};
}

function explainEvidenceLine(line) {
	if (line.includes("spindle time was recorded in sessions that reported zero parts")) {
		return "Meaning: the machine was cutting, but the production entry did not show matching output in those sessions. This often points to delayed posting, rework, inspection hold, or wrong/missed quantity entry.";
	}
	if (line.includes("recorded job time was not spindle cutting")) {
		return "Meaning: the work order was consuming calendar time, but the tool was not cutting during that share of time. This is where loading, waiting, setup, inspection, tool change, or handoff losses can hide.";
	}
	if (line.includes("actual run rate is about")) {
		return "Meaning: the real floor speed is slower than the planned cycle assumption. Even without a breakdown, the plan can create backlog if it keeps using the lower planned time.";
	}
	if (line.includes("part event(s) were marked as rework")) {
		return "Meaning: some counted part activity was rework, not clean first-pass production. Rework can make the machine look busy while delivery progress is weaker.";
	}
	if (line.includes("No named downtime event was attached")) {
		return "Meaning: the data shows a loss, but no reason code explains it. That does not mean there was no reason; it means the reason was not captured clearly in the downtime table.";
	}
	if (line.includes("Downtime reason context:")) {
		return "Meaning: the system has a named reason for part of the lost time. This is the first thing to verify with the supervisor or operator.";
	}
	if (line.includes("Parts counted in this example")) {
		return "Meaning: this is the output quantity used to judge whether the time spent actually became delivered parts.";
	}
	return "";
}

function explainCheckLine(line) {
	if (line.includes("parts were posted later")) {
		return "Why: if parts were actually made but entered later or under a different run, the formula is exposing a reporting/timing problem, not necessarily a machine problem.";
	}
	if (line.includes("loading, waiting, inspection, setup, tool change")) {
		return "Why: these are common places where time disappears outside cutting. Reducing them can improve delivery even if cutting speed stays the same.";
	}
	if (line.includes("routing/planning time should be updated")) {
		return "Why: if the plan is too optimistic, every similar job will look late before the floor has done anything wrong.";
	}
	if (line.includes("downtime reason is expected or avoidable")) {
		return "Why: named downtime should be separated into acceptable planned loss and avoidable loss.";
	}
	if (line.includes("rework is hiding")) {
		return "Why: rework consumes capacity but does not always create new shippable quantity.";
	}
	if (line.includes("missing reason code")) {
		return "Why: without a reason code, the same loss can repeat and nobody knows what to fix.";
	}
	return "";
}

async function main() {
	const postgres = (await import("postgres")).default;
	const env = parseEnv(".env");
	const url = `postgres://${encodeURIComponent(env.PGUSER)}:${encodeURIComponent(env.PGPASSWORD)}@${env.PGHOST}:${env.PGPORT}/${env.PGDATABASE}?sslmode=${env.PGSSLMODE || "disable"}`;
	const sql = postgres(url, { max: 1, connect_timeout: 10, transform: { undefined: null } });
	const q = (query, params = []) => sql.unsafe(query, params);

	try {
		await q("set statement_timeout = 30000");
		const [snapshot] = await q("select transaction_timestamp() as snapshot_time, current_database() as database_name");
		const opAgg = await q(`
			WITH log AS (
				SELECT *, (duration_minutes > 0 AND duration_minutes <= 1440 AND spindle_time_minutes >= 0) AS usable_pattern_log
				FROM production_time_logs
			), run_agg AS (
				SELECT
					so.id AS scheduled_operation_id, so.organization_id, so.work_order_ref, so.part_no,
					so.operation_number, so.operation_name, so.target_quantity,
					so.estimated_cycle_time_minutes, so.estimated_setup_time_minutes,
					so.planned_start_date, so.planned_finish_date, so.status::text AS operation_status,
					so.rework, so.nc_program_name, so.assigned_machine_id,
					m.name AS machine_name, m.category AS machine_category,
					MIN(pr.actual_start_time) AS first_start, MAX(pr.actual_end_time) AS last_end,
					SUM(COALESCE(pr.quantity_produced,0))::float AS produced_qty,
					COUNT(DISTINCT pr.id)::int AS run_count,
					COALESCE(SUM(log.duration_minutes) FILTER (WHERE log.usable_pattern_log),0)::float AS log_duration_minutes,
					COALESCE(SUM(log.spindle_time_minutes) FILTER (WHERE log.usable_pattern_log),0)::float AS spindle_minutes,
					COALESCE(SUM(GREATEST(log.duration_minutes - log.spindle_time_minutes,0)) FILTER (WHERE log.usable_pattern_log),0)::float AS non_spindle_minutes,
					COALESCE(SUM(CASE WHEN COALESCE(log.quantity_in_session,0)=0 THEN log.spindle_time_minutes ELSE 0 END) FILTER (WHERE log.usable_pattern_log),0)::float AS zero_qty_spindle_minutes,
					COUNT(log.id) FILTER (WHERE log.usable_pattern_log)::int AS used_time_log_count,
					COUNT(log.id) FILTER (WHERE NOT log.usable_pattern_log)::int AS excluded_time_log_count,
					COUNT(log.id) FILTER (WHERE log.usable_pattern_log AND GREATEST(log.duration_minutes - log.spindle_time_minutes,0) BETWEEN 1 AND 15)::int AS micro_stop_logs,
					COUNT(log.id) FILTER (WHERE log.usable_pattern_log AND GREATEST(log.duration_minutes - log.spindle_time_minutes,0) >= 60)::int AS long_wait_logs,
					COUNT(log.id) FILTER (WHERE log.usable_pattern_log AND COALESCE(log.quantity_in_session,0)=0 AND log.spindle_time_minutes > 0)::int AS zero_qty_log_count
				FROM scheduled_operations so
				LEFT JOIN machines m ON m.id=so.assigned_machine_id AND m.organization_id=so.organization_id
				LEFT JOIN production_runs pr ON pr.scheduled_operation_id=so.id AND pr.organization_id=so.organization_id
				LEFT JOIN log ON log.production_run_id=pr.id AND log.organization_id=so.organization_id
				WHERE so.organization_id=3
				GROUP BY so.id, m.name, m.category
			), pe AS (
				SELECT scheduled_operation_id,
					COUNT(*)::int AS part_event_count,
					COUNT(*) FILTER (WHERE classification::text='STANDARD')::int AS standard_event_count,
					COUNT(*) FILTER (WHERE classification::text='REWORK')::int AS rework_event_count,
					AVG(cycle_time) FILTER (WHERE cycle_time > 0)::float AS avg_cycle_seconds,
					STDDEV_POP(cycle_time) FILTER (WHERE cycle_time > 0)::float AS std_cycle_seconds,
					AVG(NULLIF(spindle_time_diff,0)) FILTER (WHERE cycle_time > 0)::float AS avg_spindle_diff_seconds
				FROM part_events
				WHERE scheduled_operation_id IS NOT NULL
				GROUP BY scheduled_operation_id
			)
			SELECT run_agg.*, COALESCE(pe.part_event_count,0) AS part_event_count,
				COALESCE(pe.standard_event_count,0) AS standard_event_count,
				COALESCE(pe.rework_event_count,0) AS rework_event_count,
				COALESCE(pe.avg_cycle_seconds,0) AS avg_cycle_seconds,
				COALESCE(pe.std_cycle_seconds,0) AS std_cycle_seconds,
				COALESCE(pe.avg_spindle_diff_seconds,0) AS avg_spindle_diff_seconds
			FROM run_agg LEFT JOIN pe USING (scheduled_operation_id)
		`);

		for (const r of opAgg) {
			for (const k of [
				"produced_qty",
				"log_duration_minutes",
				"spindle_minutes",
				"non_spindle_minutes",
				"zero_qty_spindle_minutes",
				"estimated_cycle_time_minutes",
				"part_event_count",
				"standard_event_count",
				"rework_event_count",
				"avg_cycle_seconds",
				"std_cycle_seconds",
				"avg_spindle_diff_seconds",
				"micro_stop_logs",
				"long_wait_logs",
				"zero_qty_log_count",
			]) {
				r[k] = num(r[k]);
			}
			r.hidden_loss_per_part =
				r.produced_qty > 0 ? (r.log_duration_minutes - r.spindle_minutes) / r.produced_qty : null;
			r.zero_output_tax = r.spindle_minutes > 0 ? r.zero_qty_spindle_minutes / r.spindle_minutes : null;
			r.actual_minutes_per_part = r.produced_qty > 0 ? r.log_duration_minutes / r.produced_qty : null;
			r.planning_bias =
				r.estimated_cycle_time_minutes > 0 && r.actual_minutes_per_part !== null
					? r.actual_minutes_per_part / r.estimated_cycle_time_minutes
					: null;
			r.batch_delay_minutes =
				r.planning_bias !== null
					? (r.actual_minutes_per_part - r.estimated_cycle_time_minutes) * r.produced_qty
					: null;
			r.efficiency = r.log_duration_minutes > 0 ? r.spindle_minutes / r.log_duration_minutes : null;
			r.non_spindle_ratio = r.log_duration_minutes > 0 ? r.non_spindle_minutes / r.log_duration_minutes : 0;
			r.cycle_cv = r.avg_cycle_seconds > 0 ? r.std_cycle_seconds / r.avg_cycle_seconds : 0;
			r.micro_stops_per_hour = r.log_duration_minutes > 0 ? r.micro_stop_logs / (r.log_duration_minutes / 60) : 0;
		}

		const reportOps = opAgg.filter((r) => productionReportWorkOrderSet.has(String(r.work_order_ref)));
		const patternBase = reportOps.filter(
			(r) => r.produced_qty >= 2 && r.log_duration_minutes >= 30 && r.spindle_minutes > 0 && Number(r.excluded_time_log_count) === 0,
		);
		const scores = isolationForestScores(patternBase, [
			(r) => finite(r.hidden_loss_per_part),
			(r) => finite(r.zero_output_tax) * 100,
			(r) => Math.min(5, finite(r.planning_bias, 1)),
			(r) => finite(r.non_spindle_ratio) * 100,
			(r) => finite(r.cycle_cv) * 100,
			(r) => finite(r.micro_stops_per_hour),
		]);
		for (const r of opAgg) r.anomaly_score = scores.get(r.scheduled_operation_id) ?? 0;

		const normal = reportOps.filter(
			(r) =>
				r.produced_qty >= 5 &&
				r.log_duration_minutes >= 60 &&
				r.spindle_minutes > 0 &&
				Number(r.excluded_time_log_count) === 0,
		);
		const pickHigh = (rows, metric) => [...rows].sort((a, b) => b[metric] - a[metric])[0];
		const pickLow = (rows, metric) => [...rows].sort((a, b) => a[metric] - b[metric])[0];
		const cycleHigh = pickHigh(normal.filter((r) => r.hidden_loss_per_part >= 0), "hidden_loss_per_part");
		const cycleLow = pickLow(normal.filter((r) => r.hidden_loss_per_part >= 0), "hidden_loss_per_part");
		const zeroBase = reportOps.filter(
			(r) => r.spindle_minutes >= 120 && Number(r.excluded_time_log_count) === 0 && r.zero_output_tax !== null,
		);
		const zeroHigh = pickHigh(zeroBase, "zero_output_tax");
		const zeroLow = zeroBase.find((r) => r.zero_output_tax === 0) || pickLow(zeroBase, "zero_output_tax");
		const planBase = reportOps.filter(
			(r) =>
				r.produced_qty >= 10 &&
				r.log_duration_minutes >= 120 &&
				r.estimated_cycle_time_minutes > 0 &&
				Number(r.excluded_time_log_count) === 0 &&
				r.batch_delay_minutes !== null,
		);
		const planHigh = pickHigh(planBase.filter((r) => r.batch_delay_minutes > 0), "batch_delay_minutes");
		const planLow = pickLow(planBase.filter((r) => r.batch_delay_minutes <= 0), "batch_delay_minutes");

		const groups = new Map();
		for (const r of normal.filter((r) => r.efficiency !== null)) {
			const key = [r.part_no, r.operation_number, r.machine_name, Math.round(r.produced_qty)].join("|");
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key).push(r);
		}
		const allPairs = [];
		const flatPairs = [];
		const productivePairs = [];
		for (const group of groups.values()) {
			for (let i = 0; i < group.length; i++) {
				for (let j = i + 1; j < group.length; j++) {
					let a = group[i];
					let b = group[j];
					if (a.efficiency > b.efficiency) [a, b] = [b, a];
					const totalDiff = b.log_duration_minutes - a.log_duration_minutes;
					const effDiff = b.efficiency - a.efficiency;
					if (effDiff >= 0.01) {
						allPairs.push({ a, b, totalDiff, effDiff, score: effDiff * (1 + Math.abs(totalDiff) / 60) });
					}
					if (effDiff >= 0.02 && Math.abs(totalDiff) <= 120) {
						flatPairs.push({ a, b, totalDiff, effDiff, score: effDiff / (1 + Math.abs(totalDiff) / 60) });
					}
					if (effDiff >= 0.02 && totalDiff < -120) {
						productivePairs.push({ a, b, totalDiff, effDiff, score: effDiff * Math.abs(totalDiff) });
					}
				}
			}
		}
		flatPairs.sort((a, b) => b.score - a.score);
		productivePairs.sort((a, b) => b.score - a.score);
		allPairs.sort((a, b) => b.score - a.score);
		const effPair = flatPairs[0] || allPairs[0];
		const productivePair = productivePairs[0] || allPairs.find((p) => p.totalDiff < -30) || allPairs.at(-1) || effPair;

		const byWo = new Map();
		for (const r of normal.filter((r) => r.first_start && r.last_end && r.estimated_cycle_time_minutes > 0)) {
			if (!byWo.has(r.work_order_ref)) byWo.set(r.work_order_ref, []);
			byWo.get(r.work_order_ref).push(r);
		}
		const gains = [];
		for (const ops of byWo.values()) {
			ops.sort((a, b) => a.operation_number - b.operation_number);
			for (let i = 0; i < ops.length - 1; i++) {
				const a = ops[i];
				const b = ops[i + 1];
				const saved = a.estimated_cycle_time_minutes * a.produced_qty - a.log_duration_minutes;
				const wait = Math.max(0, (new Date(b.first_start) - new Date(a.last_end)) / 60000);
				const overrun = Math.max(0, b.log_duration_minutes - b.estimated_cycle_time_minutes * b.produced_qty);
				const surviving = saved - wait - overrun;
				if (saved > 30 && wait < 10080) {
					gains.push({ work_order_ref: a.work_order_ref, earlier: a, downstream: b, saved, wait, overrun, surviving });
				}
			}
		}
		const gainHigh = gains.filter((g) => g.surviving < 0).sort((a, b) => a.surviving - b.surviving)[0];
		const gainLow = gains.filter((g) => g.surviving > 0).sort((a, b) => b.surviving - a.surviving)[0];

		const selectedIds = Array.from(
			new Set(
				[
					cycleHigh,
					cycleLow,
					zeroHigh,
					zeroLow,
					planHigh,
					planLow,
					effPair?.a,
					effPair?.b,
					productivePair?.a,
					productivePair?.b,
					gainHigh?.earlier,
					gainHigh?.downstream,
					gainLow?.earlier,
					gainLow?.downstream,
				]
					.filter(Boolean)
					.map((r) => r.scheduled_operation_id),
			),
		);

		const scheduledRows = await q(
			"SELECT id, work_order_ref, part_no, operation_number, operation_name, target_quantity, estimated_cycle_time_minutes, estimated_setup_time_minutes, planned_start_date, planned_finish_date, assigned_machine_id, status, rework, nc_program_name FROM scheduled_operations WHERE id = ANY($1) ORDER BY work_order_ref, operation_number",
			[selectedIds],
		);
		const runRows = await q(
			"SELECT id, scheduled_operation_id, actual_start_time, actual_end_time, quantity_produced, status, actual_downtime_minutes, created_at, updated_at FROM production_runs WHERE scheduled_operation_id = ANY($1) ORDER BY scheduled_operation_id, actual_start_time NULLS LAST, id",
			[selectedIds],
		);
		const runIds = runRows.map((r) => r.id);
		const logRows = runIds.length
			? await q(
					"SELECT id, production_run_id, start_time, end_time, event_type::text AS event_type, status::text AS status, duration_minutes, spindle_time_minutes, quantity_in_session, total_downtime_minutes, actual_downtime_minutes FROM production_time_logs WHERE production_run_id = ANY($1) ORDER BY production_run_id, start_time NULLS LAST, id",
					[runIds],
				)
			: [];
		const partRows = await q(
			"SELECT sample_time, scheduled_operation_id, production_run_id, work_order_ref, machine_id, part_count, cycle_time, spindle_time_diff, cutting_time_diff, spindle_efficiency, classification::text AS classification, classification_reason FROM part_events WHERE scheduled_operation_id = ANY($1) ORDER BY scheduled_operation_id, sample_time LIMIT 2500",
			[selectedIds],
		);
		const machines = await q("SELECT id, name, category, price_per_hour FROM machines WHERE id = ANY($1) ORDER BY id", [
			Array.from(new Set(scheduledRows.map((r) => r.assigned_machine_id).filter(Boolean))),
		]);
		const downtimeRows = runIds.length
			? await q(
					`SELECT de.id, de.production_run_id, de.machine_id, de.reason_id, dr.reason,
						dr.category::text AS reason_category, de.description, de.source::text AS source,
						de.start_time, de.end_time,
						ROUND(EXTRACT(EPOCH FROM (COALESCE(de.end_time, de.updated_at, de.start_time) - de.start_time)) / 60.0, 1)::float AS duration_minutes
					FROM downtime_events de
					LEFT JOIN downtime_reasons dr ON dr.id = de.reason_id AND dr.organization_id = de.organization_id
					WHERE de.production_run_id = ANY($1)
					ORDER BY de.production_run_id, de.start_time NULLS LAST, de.id`,
					[runIds],
				)
			: [];
		const selectedMachineIds = Array.from(new Set(scheduledRows.map((r) => r.assigned_machine_id).filter(Boolean)));
		const machineEventRows = selectedMachineIds.length
			? await q(
					"SELECT id, machine_id, event_type, message, is_active, created_at, updated_at FROM machine_events WHERE organization_id=3 AND machine_id = ANY($1) ORDER BY created_at DESC LIMIT 500",
					[selectedMachineIds],
				)
			: [];
		const machineUnavailableRows = selectedMachineIds.length
			? await q(
					"SELECT id, machine_id, unavailable_date, reason, created_by_user_id, created_at, updated_at FROM machine_unavailabilities WHERE organization_id=3 AND machine_id = ANY($1) ORDER BY unavailable_date DESC, id",
					[selectedMachineIds],
				)
			: [];
		const shiftRows = await q(
			"SELECT id, name, start_local, duration_minutes, is_active FROM shifts WHERE organization_id=3 ORDER BY start_local, id",
		);
		const breakRows = await q(
			"SELECT id, name, start_time, end_time, duration_minutes, is_active FROM breaks WHERE organization_id=3 AND deleted_at IS NULL ORDER BY start_time, id",
		);

		const opById = new Map(opAgg.map((r) => [r.scheduled_operation_id, r]));
		const runIdsForOp = (id) => runRows.filter((r) => r.scheduled_operation_id === id).map((r) => r.id);
		const logsForOp = (id) => {
			const ids = new Set(runIdsForOp(id));
			return logRows.filter((r) => ids.has(r.production_run_id));
		};

		function sourceFor(ids) {
			const idSet = new Set(ids);
			const runs = runRows.filter((r) => idSet.has(r.scheduled_operation_id));
			const rids = new Set(runs.map((r) => r.id));
			const ops = scheduledRows.filter((r) => idSet.has(r.id));
			const machineIds = new Set(ops.map((r) => r.assigned_machine_id).filter(Boolean));
			const times = runs
				.flatMap((r) => [r.actual_start_time, r.actual_end_time])
				.filter(Boolean)
				.map((d) => new Date(d).getTime());
			const minTime = times.length ? Math.min(...times) - 60 * 60 * 1000 : null;
			const maxTime = times.length ? Math.max(...times) + 60 * 60 * 1000 : null;
			return {
				scheduled_operations: ops,
				machines: machines.filter((m) => ops.some((s) => s.assigned_machine_id === m.id)),
				production_runs: runs,
				production_time_logs: logRows.filter((r) => rids.has(r.production_run_id)),
				part_events: partRows.filter((r) => idSet.has(r.scheduled_operation_id)),
				downtime_events: downtimeRows.filter((r) => rids.has(r.production_run_id)),
				machine_events: machineEventRows.filter((r) => {
					if (!machineIds.has(r.machine_id)) return false;
					if (minTime === null || maxTime === null || !r.created_at) return true;
					const t = new Date(r.created_at).getTime();
					return t >= minTime && t <= maxTime;
				}),
				machine_unavailabilities: machineUnavailableRows.filter((r) => machineIds.has(r.machine_id)),
				shifts: shiftRows,
				breaks: breakRows,
			};
		}

		function supervisorContext(ids, pattern) {
			const idSet = new Set(ids);
			const ops = ids.map((id) => opById.get(id)).filter(Boolean);
			const runs = runRows.filter((r) => idSet.has(r.scheduled_operation_id));
			const rids = new Set(runs.map((r) => r.id));
			const dts = downtimeRows.filter((r) => rids.has(r.production_run_id));
			const downtimeByReason = new Map();
			for (const d of dts) {
				const key = d.reason || d.description || "Downtime recorded, reason not named";
				const current = downtimeByReason.get(key) || { reason: key, minutes: 0, count: 0 };
				current.minutes += finite(d.duration_minutes);
				current.count += 1;
				downtimeByReason.set(key, current);
			}
			const topDowntime = [...downtimeByReason.values()].sort((a, b) => b.minutes - a.minutes)[0];
			const totalTime = ops.reduce((sum, r) => sum + finite(r.log_duration_minutes), 0);
			const nonCutting = ops.reduce((sum, r) => sum + finite(r.non_spindle_minutes), 0);
			const spindle = ops.reduce((sum, r) => sum + finite(r.spindle_minutes), 0);
			const zeroSpindle = ops.reduce((sum, r) => sum + finite(r.zero_qty_spindle_minutes), 0);
			const produced = ops.reduce((sum, r) => sum + finite(r.produced_qty), 0);
			const reworkEvents = ops.reduce((sum, r) => sum + finite(r.rework_event_count), 0);
			const nonCuttingShare = totalTime > 0 ? nonCutting / totalTime : 0;
			const zeroShare = spindle > 0 ? zeroSpindle / spindle : 0;
			const avgBias =
				ops.reduce((sum, r) => sum + finite(r.planning_bias, 1), 0) / Math.max(1, ops.length);
			let headline = "This does not look like a major floor problem from the extra context.";
			const bullets = [];
			const checks = [];

			if (topDowntime && topDowntime.minutes > 0) {
				headline = `The clearest named reason is "${topDowntime.reason}".`;
				bullets.push(`Downtime reason context: ${topDowntime.reason} accounts for about ${hm(topDowntime.minutes)} across ${topDowntime.count} event(s).`);
				checks.push("Check whether this downtime reason is expected or avoidable for this part.");
			}
			if (zeroShare >= 0.4) {
				headline = "The main story is cutting time without matching part count.";
				bullets.push(`${pct(zeroShare)} of spindle time was recorded in sessions that reported zero parts.`);
				checks.push("Check whether parts were posted later, counted under another run, inspected/reworked, or missed in entry.");
			}
			if (nonCuttingShare >= 0.35) {
				if (zeroShare < 0.4 && !topDowntime) headline = "The main story is time outside actual cutting.";
				bullets.push(`${pct(nonCuttingShare)} of recorded job time was not spindle cutting.`);
				checks.push("Check loading, waiting, inspection, setup, tool change, and operator handoff time.");
			}
			if (avgBias >= 1.5) {
				bullets.push(`The actual run rate is about ${round(avgBias, 2)}x the planned cycle assumption.`);
				checks.push("Check whether routing/planning time should be updated for this part and operation.");
			}
			if (reworkEvents > 0) {
				bullets.push(`${reworkEvents} part event(s) were marked as rework.`);
				checks.push("Check whether rework is hiding inside normal production time.");
			}
			if (!dts.length) {
				bullets.push("No named downtime event was attached to these production runs.");
				checks.push("If the formula shows a big loss, the missing reason code itself is worth checking.");
			}
			bullets.push(`Parts counted in this example: ${produced}.`);
			const finalChecks = [...new Set(checks)].slice(0, 3);
			if (!finalChecks.length) finalChecks.push("Use the live source button to confirm the run rows and part-event timing.");
			const meanings = bullets.map(explainEvidenceLine).filter(Boolean);
			const checkMeanings = finalChecks.map(explainCheckLine).filter(Boolean);
			return {
				headline,
				bullets: bullets.slice(0, 5),
				checks: finalChecks,
				meanings: [...new Set(meanings)].slice(0, 5),
				checkMeanings: [...new Set(checkMeanings)].slice(0, 3),
			};
		}

		function directAnswer(formulaKey, ids, context = {}) {
			const ops = ids.map((id) => opById.get(id)).filter(Boolean);
			const totalLog = ops.reduce((sum, r) => sum + finite(r.log_duration_minutes), 0);
			const spindle = ops.reduce((sum, r) => sum + finite(r.spindle_minutes), 0);
			const produced = ops.reduce((sum, r) => sum + finite(r.produced_qty), 0);
			const zeroSpindle = ops.reduce((sum, r) => sum + finite(r.zero_qty_spindle_minutes), 0);
			const nonSpindle = Math.max(0, totalLog - spindle);
			const hiddenPerPart = produced > 0 ? nonSpindle / produced : 0;
			const zeroShare = spindle > 0 ? zeroSpindle / spindle : 0;
			const primary = ops[0] || {};
			const planned = finite(primary.estimated_cycle_time_minutes);
			const actualPerPart = finite(primary.actual_minutes_per_part);
			const bias = finite(primary.planning_bias, 1);
			const batchDelay = finite(primary.batch_delay_minutes);
			const nonCuttingShare = totalLog > 0 ? nonSpindle / totalLog : 0;
			const cuttingShare = totalLog > 0 ? spindle / totalLog : 0;
			const runs = runRows.filter((r) => ids.includes(r.scheduled_operation_id));
			const rids = new Set(runs.map((r) => r.id));
			const dts = downtimeRows.filter((r) => rids.has(r.production_run_id));
			const downtimeMinutes = dts.reduce((sum, r) => sum + finite(r.duration_minutes), 0);
			const reworkEvents = ops.reduce((sum, r) => sum + finite(r.rework_event_count), 0);
			const hiddenCause =
				downtimeMinutes > 0
					? `named downtime events in downtime_events (${hm(downtimeMinutes)})`
					: zeroShare >= 0.4
						? "cutting sessions where parts were not counted, plus non-cutting time"
						: reworkEvents > 0
							? "rework and non-cutting time"
							: nonCuttingShare > 0.05
								? "non-spindle time such as waiting, loading, setup, inspection, handoff, or unrecorded downtime"
								: "almost nothing; the DB does not show a meaningful gap";

			if (formulaKey === "hiddenLoss") {
				const isTarget = hiddenPerPart > 30;
				return {
					answer: isTarget
						? `Yes. The tool is cutting for only ${pct(cuttingShare)} of the recorded work-order time; ${pct(nonCuttingShare)} is eating the rest. In this work order, the rest is mainly ${hiddenCause}.`
						: `No. The tool is cutting for almost all recorded work-order time; the DB shows only ${hm(hiddenPerPart)} hidden loss per part, so nothing meaningful is eating the rest here.`,
					where: "Find it in production_time_logs by comparing duration_minutes with spindle_time_minutes for the production runs linked to this scheduled operation.",
					why: "The difference is time the work order consumed while the spindle was not cutting. That is where waiting, loading, setup, inspection, tool change, handoff, or unrecorded downtime can hide.",
					how: "It helps by turning vague lost time into a per-part number. If the number is high, reducing non-cutting time will improve delivery even if cutting speed stays the same.",
					proof: [
						`DB proof: production_time_logs.duration_minutes totals ${hm(totalLog)}.`,
						`DB proof: production_time_logs.spindle_time_minutes totals ${hm(spindle)}.`,
						`DB proof: production_runs.quantity_produced totals ${produced}.`,
						`Calculation: (${hm(totalLog)} - ${hm(spindle)}) / ${produced} = ${hm(hiddenPerPart)} per part.`,
					],
				};
			}

			if (formulaKey === "z0") {
				const hasIssue = zeroShare >= 0.4;
				if (context.answerOnly) {
					return {
						answer: hasIssue
							? `The cutting time appears when the production session reports zero parts because the DB has ${hm(zeroSpindle)} of spindle time on production_time_logs rows where quantity_in_session is 0.`
							: `No meaningful zero-output cutting appears here because the DB has only ${hm(zeroSpindle)} of spindle time on zero-quantity rows.`,
						where: "",
						why: "",
						how: "",
						proof: [],
					};
				}
				return {
					answer: hasIssue
						? `The cutting time appears when the production session reports zero parts because the DB has ${hm(zeroSpindle)} of spindle time on production_time_logs rows where quantity_in_session is 0.`
						: `No meaningful zero-output cutting appears here because the DB has only ${hm(zeroSpindle)} of spindle time on zero-quantity rows.`,
					where: "Find it in production_time_logs rows where spindle_time_minutes is greater than 0 and quantity_in_session equals 0.",
					why: hasIssue
						? "The machine was cutting, but that same session did not post produced quantity. This usually means quantity was entered later, attached to another run, held for inspection/rework, or missed during entry."
						: "The machine cutting and the posted output are aligned enough that this formula is not the main explanation.",
					how: "It helps separate a machine-performance problem from a reporting/counting problem. If Z0 is high, first audit quantity posting before blaming cycle speed.",
					proof: [
						`DB proof: zero-quantity spindle time = ${hm(zeroSpindle)} from production_time_logs.quantity_in_session = 0 rows.`,
						`DB proof: total spindle time = ${hm(spindle)} from production_time_logs.spindle_time_minutes.`,
						`Calculation: ${hm(zeroSpindle)} / ${hm(spindle)} = ${pct(zeroShare)}.`,
					],
				};
			}

			if (formulaKey === "planning") {
				const yes = batchDelay > 0 && bias > 1.1;
				return {
					answer: yes
						? `Yes. The route plan is too optimistic because the DB shows actual time per part is ${round(actualPerPart, 1)}m, but the planned cycle is only ${planned}m.`
						: `No. The route plan is not too optimistic for this example because actual time per part is ${round(actualPerPart, 1)}m against a planned ${planned}m.`,
					where: "Find planned time in scheduled_operations.estimated_cycle_time_minutes. Find actual time from production_time_logs.duration_minutes divided by production_runs.quantity_produced.",
					why: yes
						? "The floor repeatedly consumed more time per part than the route allowed. That means backlog can be created even without a breakdown."
						: "The actual result is at or below the planned assumption, so this is not the right example for correcting the planned cycle.",
					how: yes
						? "It helps update planning standards. If similar jobs keep using the old planned cycle, capacity and delivery dates will be wrong."
						: "It helps avoid changing the plan based on the wrong work order.",
					proof: [
						`DB proof: scheduled_operations.estimated_cycle_time_minutes = ${planned}m.`,
						`DB proof: production_time_logs.duration_minutes total = ${hm(totalLog)}.`,
						`DB proof: production_runs.quantity_produced total = ${produced}.`,
						`Calculation: actual per part ${round(actualPerPart, 1)}m vs planned ${planned}m gives batch delay ${hm(batchDelay)}.`,
					],
				};
			}

			if (formulaKey === "gain") {
				const gain = context.gain;
				const blocked = gain.surviving < 0;
				return {
					answer: blocked
						? `Downstream waiting is preventing the saved time from reaching the next operation. The earlier operation saved ${hm(gain.saved)}, but the next operation waited ${hm(gain.wait)} before starting.`
						: `Nothing major prevented the saved time from reaching the next operation. The earlier operation saved ${hm(gain.saved)}, and ${hm(gain.surviving)} still survived after downstream waiting/overrun.`,
					where: "Find the operation timing in production_runs.actual_start_time and actual_end_time for consecutive scheduled_operations in the same work order.",
					why: blocked
						? "Finishing one operation early does not help delivery if the next operation starts much later. The saved time gets trapped between operations."
						: "The next operation did not consume all the saved time, so the earlier improvement still helped the work order.",
					how: "It helps show whether local efficiency is actually improving final delivery, or just creating idle waiting before the next step.",
					proof: [
						`DB proof: earlier operation planned-vs-actual saved ${hm(gain.saved)}.`,
						`DB proof: downstream start minus earlier finish created ${hm(gain.wait)} waiting.`,
						`DB proof: downstream overrun = ${hm(gain.overrun)}.`,
						`Calculation: ${hm(gain.saved)} - ${hm(gain.wait)} - ${hm(gain.overrun)} = ${hm(gain.surviving)} surviving gain.`,
					],
				};
			}

			if (formulaKey === "efficiency") {
				const pair = context.pair;
				const faster = pair.totalDiff < -120;
				const slightly = pair.totalDiff < 0 && Math.abs(pair.totalDiff) <= 120;
				if (context.answerOnly) {
					return {
						answer: slightly
							? `Only slightly. Efficiency improved, but the work order got faster by only ${hm(Math.abs(pair.totalDiff))} with the same quantity, so the delivery gain is small.`
							: faster
								? `Yes. The better efficiency number really made the work order faster because total time reduced by ${hm(Math.abs(pair.totalDiff))} with the same quantity.`
								: `No. Efficiency improved, but total work-order time did not improve enough to prove better throughput.`,
						where: "",
						why: "",
						how: "",
						proof: [],
					};
				}
				return {
					answer: faster
						? `Yes. The better efficiency number really made the work order faster because total time reduced by ${hm(Math.abs(pair.totalDiff))} with the same quantity.`
						: slightly
							? `Only slightly. Efficiency improved, but the work order got faster by only ${hm(Math.abs(pair.totalDiff))} with the same quantity, so the delivery gain is small.`
							: `No. Efficiency improved, but total work-order time did not improve enough to prove better throughput.`,
					where: "Find efficiency from spindle_minutes / duration_minutes in production_time_logs, and compare total duration and quantity across matching work orders.",
					why: faster
						? "The KPI improvement survived into real elapsed production time."
						: "The KPI moved more than the delivery result. That means the improvement may be internal to the metric, not a strong delivery improvement.",
					how: "It helps avoid celebrating a machine KPI unless the same quantity finishes meaningfully faster.",
					proof: [
						`DB proof: first work order ${pair.a.work_order_ref} efficiency ${pct(pair.a.efficiency)}, total ${hm(pair.a.log_duration_minutes)}, quantity ${pair.a.produced_qty}.`,
						`DB proof: second work order ${pair.b.work_order_ref} efficiency ${pct(pair.b.efficiency)}, total ${hm(pair.b.log_duration_minutes)}, quantity ${pair.b.produced_qty}.`,
						`Calculation: efficiency changed by ${pct(pair.effDiff)}, total time changed by ${hm(pair.totalDiff)}, quantity changed by ${pair.b.produced_qty - pair.a.produced_qty}.`,
					],
				};
			}

			return { answer: "", where: "", why: "", how: "", proof: [] };
		}

		const card = (kind, title, headline, plain, derivation, ids, formulaKey, context = {}) => {
			const patterns = ids.map((id) => operationPattern(opById.get(id), logsForOp(id)));
			const mergedPattern = {
				score: patterns.reduce((sum, p) => sum + p.score, 0) / Math.max(1, patterns.length),
				dominant: patterns.map((p) => p.dominant).join(" + "),
				signature: patterns.map((p) => p.signature).join(" | "),
				bullets: patterns.flatMap((p, index) =>
					patterns.length > 1 ? [`Operation ${index + 1}: ${p.dominant}`, ...p.bullets.slice(0, 2)] : p.bullets,
				),
			};
			return {
				kind,
				title,
				headline,
				plain,
				derivation,
				ids,
				direct: directAnswer(formulaKey, ids, context),
				pattern: mergedPattern,
				supervisor: supervisorContext(ids, mergedPattern),
				source: sourceFor(ids),
			};
		};

		const sections = [
			{
				title: "1. Cycle-to-Delivery Gap + Floor Behavior",
				formula: "Hidden loss per part = (production-log time - spindle time) / produced quantity",
				question: "This formula came from the question: if the tool is cutting for only part of the shift, what is eating the rest of the work-order time?",
				cards: [
					card("correct", `Work order ${cycleHigh.work_order_ref}`, `${hm(cycleHigh.hidden_loss_per_part)} hidden loss per part`, "The formula finds the lost time. The floor behavior tells whether that time looks like waiting, stopped time, cutting without counted parts, or uneven part cycles.", [
						`Production-log time = ${hm(cycleHigh.log_duration_minutes)}`,
						`Spindle time = ${hm(cycleHigh.spindle_minutes)}`,
						`Produced quantity = ${cycleHigh.produced_qty}`,
						`Hidden loss per part = ${hm(cycleHigh.hidden_loss_per_part)}`,
					], [cycleHigh.scheduled_operation_id], "hiddenLoss"),
					card("wrong", `Work order ${cycleLow.work_order_ref}`, `${hm(cycleLow.hidden_loss_per_part)} hidden loss per part`, "This is a poor target for hidden-loss investigation because the log time and spindle time are almost the same.", [
						`Production-log time = ${hm(cycleLow.log_duration_minutes)}`,
						`Spindle time = ${hm(cycleLow.spindle_minutes)}`,
						`Produced quantity = ${cycleLow.produced_qty}`,
						`Hidden loss per part = ${hm(cycleLow.hidden_loss_per_part)}`,
					], [cycleLow.scheduled_operation_id], "hiddenLoss"),
				],
			},
			{
				title: "2. Zero-Output Spindle Tax + Floor Behavior",
				formula: "Z0 = spindle time in zero-quantity logs / total spindle time",
				question: "This formula came from the question: why does cutting time appear in the machine data when the production session reports zero parts?",
				cards: [
					card("correct", `Work order ${zeroHigh.work_order_ref}`, `${pct(zeroHigh.zero_output_tax)} zero-output spindle tax`, "The floor behavior checks whether the machine was cutting while the session still showed no posted output.", [
						`Zero-quantity spindle time = ${hm(zeroHigh.zero_qty_spindle_minutes)}`,
						`Total spindle time = ${hm(zeroHigh.spindle_minutes)}`,
						`Z0 = ${pct(zeroHigh.zero_output_tax)}`,
					], [zeroHigh.scheduled_operation_id], "z0", { answerOnly: true }),
					card("wrong", `Work order ${zeroLow.work_order_ref}`, `${pct(zeroLow.zero_output_tax)} zero-output spindle tax`, "This is a poor target because the output posting and spindle time are aligned.", [
						`Zero-quantity spindle time = ${hm(zeroLow.zero_qty_spindle_minutes)}`,
						`Total spindle time = ${hm(zeroLow.spindle_minutes)}`,
						`Z0 = ${pct(zeroLow.zero_output_tax)}`,
					], [zeroLow.scheduled_operation_id], "z0", { answerOnly: true }),
				],
			},
			{
				title: "3. Repeated Planning Bias + Floor Behavior",
				formula: "Batch delay = (actual minutes per part - planned cycle minutes) x produced quantity",
				question: "This formula came from the question: is the route plan too optimistic, or did only one strange run make it look bad?",
				cards: [
					card("correct", `Work order ${planHigh.work_order_ref}`, `${hm(planHigh.batch_delay_minutes)} above plan`, "The floor behavior checks whether the job naturally runs slower than the planned cycle.", [
						`Actual per part = ${round(planHigh.actual_minutes_per_part, 1)}m`,
						`Planned cycle = ${planHigh.estimated_cycle_time_minutes}m`,
						`Batch delay = ${hm(planHigh.batch_delay_minutes)}`,
						`Planning bias ratio = ${round(planHigh.planning_bias, 2)}x`,
					], [planHigh.scheduled_operation_id], "planning"),
					card("wrong", `Work order ${planLow.work_order_ref}`, `${hm(planLow.batch_delay_minutes)} against plan`, "This is a poor target for planning-bias correction because the actual run is not slower than plan.", [
						`Actual per part = ${round(planLow.actual_minutes_per_part, 1)}m`,
						`Planned cycle = ${planLow.estimated_cycle_time_minutes}m`,
						`Batch delay = ${hm(planLow.batch_delay_minutes)}`,
						`Planning bias ratio = ${round(planLow.planning_bias, 2)}x`,
					], [planLow.scheduled_operation_id], "planning"),
				],
			},
			{
				title: "4. Gain Survival + Floor Behavior",
				formula: "Surviving gain = earlier time saved - downstream waiting - downstream overrun",
				question: "This formula came from the question: when one operation finishes early, what prevents that saved time from reaching the next operation?",
				cards: [
					card("correct", `Work order ${gainHigh.work_order_ref}`, `${hm(gainHigh.surviving)} surviving gain`, "The floor behavior compares the earlier operation with the next operation that consumed the saved time.", [
						`Earlier operation saved = ${hm(gainHigh.saved)}`,
						`Downstream waiting = ${hm(gainHigh.wait)}`,
						`Downstream overrun = ${hm(gainHigh.overrun)}`,
						`Surviving gain = ${hm(gainHigh.surviving)}`,
					], [gainHigh.earlier.scheduled_operation_id, gainHigh.downstream.scheduled_operation_id], "gain", { gain: gainHigh }),
					card("wrong", `Work order ${gainLow.work_order_ref}`, `${hm(gainLow.surviving)} surviving gain`, "This is a poor target because the early gain mostly survives.", [
						`Earlier operation saved = ${hm(gainLow.saved)}`,
						`Downstream waiting = ${hm(gainLow.wait)}`,
						`Downstream overrun = ${hm(gainLow.overrun)}`,
						`Surviving gain = ${hm(gainLow.surviving)}`,
					], [gainLow.earlier.scheduled_operation_id, gainLow.downstream.scheduled_operation_id], "gain", { gain: gainLow }),
				],
			},
			{
				title: "5. Efficiency-Without-Throughput + Floor Behavior",
				formula: "Compare efficiency change with total-time and quantity change",
				question: "This formula came from the question: did the better efficiency number really make the work order move faster?",
				cards: [
					card("correct", `${effPair.a.work_order_ref} vs ${effPair.b.work_order_ref}`, `${pct(effPair.effDiff)} efficiency change; ${hm(effPair.totalDiff)} total-time change`, "The floor behavior checks whether the better KPI actually made the job move faster.", [
						`${effPair.a.work_order_ref}: efficiency ${pct(effPair.a.efficiency)}, total ${hm(effPair.a.log_duration_minutes)}, qty ${effPair.a.produced_qty}`,
						`${effPair.b.work_order_ref}: efficiency ${pct(effPair.b.efficiency)}, total ${hm(effPair.b.log_duration_minutes)}, qty ${effPair.b.produced_qty}`,
						`Quantity change = ${effPair.b.produced_qty - effPair.a.produced_qty}`,
					], [effPair.a.scheduled_operation_id, effPair.b.scheduled_operation_id], "efficiency", { pair: effPair, answerOnly: true }),
					card("wrong", `${productivePair.a.work_order_ref} vs ${productivePair.b.work_order_ref}`, `${pct(productivePair.effDiff)} efficiency change with ${hm(productivePair.totalDiff)} total-time change`, "This is a poor target because efficiency improvement came with a real total-time improvement.", [
						`${productivePair.a.work_order_ref}: efficiency ${pct(productivePair.a.efficiency)}, total ${hm(productivePair.a.log_duration_minutes)}, qty ${productivePair.a.produced_qty}`,
						`${productivePair.b.work_order_ref}: efficiency ${pct(productivePair.b.efficiency)}, total ${hm(productivePair.b.log_duration_minutes)}, qty ${productivePair.b.produced_qty}`,
						`Quantity change = ${productivePair.b.produced_qty - productivePair.a.produced_qty}`,
					], [productivePair.a.scheduled_operation_id, productivePair.b.scheduled_operation_id], "efficiency", { pair: productivePair, answerOnly: true }),
				],
			},
		];

		const sourceData = {};
		const calcData = {};
		const cardsHtml = sections
			.map(
				(section, si) => `
			<section class="formula-card">
				<div class="formula-head"><h2>${esc(section.title)}</h2><p class="formula">${esc(section.formula)}</p><p class="origin">${esc(section.question)}</p></div>
				<div class="examples">${section.cards
					.map((c, ci) => {
						const key = `s${si}c${ci}`;
						sourceData[key] = c.source;
						calcData[key] = c.direct.proof.length ? c.direct.proof : c.derivation;
						return `<article class="example ${c.kind}"><h3>${esc(c.title)}</h3><strong class="headline">${esc(c.headline)}</strong><p class="plain">${esc(c.plain)}</p><div class="answer"><h4>Simple answer</h4><b>${esc(c.direct.answer)}</b></div><div class="actions"><button class="source-button" data-calc="${key}" type="button">Show calculation</button><button class="source-button" data-source="${key}" type="button">Show live source</button></div></article>`;
					})
					.join("")}</div>
			</section>`,
			)
			.join("");

		const calcTemplates = Object.entries(calcData)
			.map(
				([key, rows]) => `<template id="calc-${key}">
				<p class="source-note">Calculation shown from the live data used for this example.</p>
				<ul class="calc-list">${rows.map((row) => `<li>${esc(row)}</li>`).join("")}</ul>
			</template>`,
			)
			.join("");

		const templates = Object.entries(sourceData)
			.map(
				([key, data]) => `<template id="tpl-${key}">
				<p class="source-note">Live source snapshot: ${esc(new Date(snapshot.snapshot_time).toISOString())}. These are the rows behind this example.</p>
				<h3>scheduled_operations</h3>${tableHtml(data.scheduled_operations)}
				<h3>machines</h3>${tableHtml(data.machines)}
				<h3>production_runs</h3>${tableHtml(data.production_runs)}
				<h3>production_time_logs</h3>${tableHtml(data.production_time_logs)}
				<h3>downtime_events</h3>${tableHtml(data.downtime_events)}
				<h3>part_events</h3>${tableHtml(data.part_events)}
				<h3>machine_events</h3>${tableHtml(data.machine_events)}
				<h3>machine_unavailabilities</h3>${tableHtml(data.machine_unavailabilities)}
				<h3>shifts</h3>${tableHtml(data.shifts)}
				<h3>breaks</h3>${tableHtml(data.breaks)}
			</template>`,
			)
			.join("");

		const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Manufacturing Formula</title><style>
		:root{--ink:#15202b;--muted:#5f6e7a;--line:#d7e0e8;--paper:#f5f7f9;--panel:#fff;--blue:#1b5f8c;--green:#24734f;--red:#a64239;--teal:#16777a;--gold:#8a6500;--shadow:0 18px 50px rgba(17,27,39,.22)}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:Arial,Helvetica,sans-serif;line-height:1.45}header{background:#fff;border-bottom:1px solid var(--line);padding:24px 28px 18px}main{max-width:1320px;margin:0 auto;padding:24px}h1,h2,h3,h4,p{margin:0}h1{font-size:32px}.subhead{margin-top:10px;max-width:1050px;color:var(--muted)}.nav{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}.nav a{border:1px solid #b9cede;background:#f4f9fc;color:#16415d;border-radius:6px;padding:8px 10px;font-weight:700;text-decoration:none}.meta{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.pill{border:1px solid var(--line);background:#f3f8fb;border-radius:999px;padding:6px 10px;font-size:12px;font-weight:700;color:#315066}.formula-card{background:var(--panel);border:1px solid var(--line);border-radius:8px;margin-bottom:18px;overflow:hidden}.formula-head{padding:18px;border-bottom:1px solid var(--line)}.formula{margin-top:8px;font-family:Consolas,"Courier New",monospace;background:#eef5f8;border:1px solid #c9dae5;border-radius:6px;padding:10px}.origin{margin-top:12px;max-width:1050px;color:#394b59;background:#f8fbfc;border-left:4px solid #5b8aa8;padding:10px 12px;border-radius:0 6px 6px 0}.examples{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.example{padding:18px}.example+.example{border-left:1px solid var(--line)}.example.correct{border-top:4px solid var(--green)}.example.wrong{border-top:4px solid var(--red)}.label{display:inline-block;border-radius:999px;padding:4px 8px;font-size:12px;font-weight:700;margin-bottom:10px}.label.correct{background:#e9f7ef;color:var(--green)}.label.wrong{background:#fff0ee;color:var(--red)}.headline{display:block;color:var(--blue);font-size:18px;margin:8px 0}.plain{color:var(--muted);font-size:14px;margin-top:8px}.answer{background:#f4fbff;border:1px solid #bdd7e8;border-left:5px solid var(--blue);border-radius:6px;margin-top:14px;padding:13px}.answer h4{font-size:13px;text-transform:uppercase;margin:0 0 6px;color:#174c70}.answer b{display:block;color:#113a56}.actions{display:flex;gap:8px;flex-wrap:wrap}.calc-list{font-family:Consolas,"Courier New",monospace;font-size:13px;margin:0;padding-left:22px}.source-button,.close{border:1px solid #b9cede;background:#f4f9fc;color:#16415d;border-radius:6px;padding:8px 10px;font-weight:700;margin-top:12px;cursor:pointer}.modal{display:none;position:fixed;inset:0;background:rgba(13,23,33,.62);z-index:10;padding:22px;align-items:center;justify-content:center}.modal.open{display:flex}.dialog{background:#fff;border:1px solid #c8d3dd;border-radius:8px;box-shadow:var(--shadow);width:min(1180px,100%);max-height:88vh;overflow:auto}.dialog-head{position:sticky;top:0;background:#fff;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;padding:15px 18px;z-index:2}.dialog-body{padding:18px}.source-note{border-left:4px solid var(--teal);background:#effafa;padding:12px;margin-bottom:14px;color:#204b4c}.dialog-body h3{margin:18px 0 8px}.table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:8px}table{border-collapse:collapse;width:100%;min-width:900px}th,td{border-bottom:1px solid var(--line);padding:8px;text-align:left;vertical-align:top;font-size:12px}th{background:#eef4f7;text-transform:uppercase;color:#2d4354}.empty{color:var(--muted);padding:10px}@media(max-width:1050px){.examples{grid-template-columns:1fr}.example+.example{border-left:0;border-top:1px solid var(--line)}}@media(max-width:760px){header{padding:22px 18px 16px}main{padding:16px}h1{font-size:26px}.modal{padding:10px}}</style></head><body>
		<header><h1>Manufacturing Formula</h1><div class="meta"><span class="pill">Database: ${esc(snapshot.database_name)}</span><span class="pill">Organization: 3</span><span class="pill">Snapshot: ${esc(new Date(snapshot.snapshot_time).toISOString())}</span></div></header>
		<main>${cardsHtml}</main>
		<div class="modal" id="modal"><div class="dialog"><div class="dialog-head"><h2 id="modal-title">Live source</h2><button class="close" type="button">Close</button></div><div class="dialog-body" id="dialog-body"></div></div></div>${calcTemplates}${templates}
		<script>const modal=document.getElementById('modal'),body=document.getElementById('dialog-body'),title=document.getElementById('modal-title'),closeBtn=document.querySelector('.close');function openModal(modalTitle,templateId){const tpl=document.getElementById(templateId);title.textContent=modalTitle;body.innerHTML=tpl?tpl.innerHTML:'No data found';modal.classList.add('open');closeBtn.focus()}document.querySelectorAll('[data-source]').forEach(btn=>btn.addEventListener('click',()=>openModal(btn.closest('.example').querySelector('h3').textContent,'tpl-'+btn.dataset.source)));document.querySelectorAll('[data-calc]').forEach(btn=>btn.addEventListener('click',()=>openModal('Calculation: '+btn.closest('.example').querySelector('h3').textContent,'calc-'+btn.dataset.calc)));function closeModal(){modal.classList.remove('open')}closeBtn.addEventListener('click',closeModal);modal.addEventListener('click',e=>{if(e.target===modal)closeModal()});document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal()});</script></body></html>`;
		fs.writeFileSync(path.join("formulas", "manufacturing-pattern-explainer.html"), html, "utf8");
		console.log(
			JSON.stringify(
				{
					ok: true,
					output: "formulas/manufacturing-pattern-explainer.html",
					snapshot: new Date(snapshot.snapshot_time).toISOString(),
				},
				null,
				2,
			),
		);
	} finally {
		await sql.end({ timeout: 5 });
	}
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
