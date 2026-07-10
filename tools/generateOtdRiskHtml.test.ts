import { test, expect } from "bun:test";
import {
  escapeHtml,
  renderOperationRow,
  renderMachineSection,
  renderHtml,
  generateRiskHtml,
  type EnrichedAssessment,
  type HtmlDependencies,
} from "./generateOtdRiskHtml";
import type { OperationRiskFeatures } from "./computeOperationRiskFeatures";

function mockRiskFeatures(
  projectedFinishDate: string | null,
): OperationRiskFeatures {
  return {
    scheduledOperationId: 0,
    notStarted: false,
    cycleTimeSource: "estimated",
    requiredRate: 5,
    actualRate: 4,
    projectedFinishDate,
    hoursShort: 1,
    upstreamBlocked: false,
    upcomingUnavailabilityHours: 0,
  };
}

function atRiskOp(overrides: Partial<EnrichedAssessment> = {}): EnrichedAssessment {
  return {
    scheduledOperationId: 1,
    machineId: 10,
    machineName: "VMC-01",
    severity: "at risk",
    explanation: "Operation is behind schedule by 3 hours.",
    workOrderRef: "WO-100",
    partNo: "PART-A",
    operationName: "Milling",
    plannedFinishDate: "2026-07-15T18:00:00.000Z",
    projectedFinishDate: "2026-07-16T02:00:00.000Z",
    ...overrides,
  };
}

function watchOp(overrides: Partial<EnrichedAssessment> = {}): EnrichedAssessment {
  return {
    scheduledOperationId: 2,
    machineId: 11,
    machineName: "CNC-TC-13",
    severity: "watch",
    explanation: "Slight delay expected due to upcoming maintenance.",
    workOrderRef: "WO-200",
    partNo: "PART-B",
    operationName: "Drilling",
    plannedFinishDate: "2026-07-16T12:00:00.000Z",
    projectedFinishDate: "2026-07-16T14:00:00.000Z",
    ...overrides,
  };
}

function createDependencies(
  opRows: Array<{
    id: number;
    work_order_ref: string;
    part_no: string;
    operation_name: string;
    planned_finish_date: string;
    machine_name: string;
  }> = [],
  riskFeaturesMap: Map<number, OperationRiskFeatures> = new Map(),
): HtmlDependencies {
  return {
    queryOpDetails: async (_orgId, _opIds) => opRows,
    getRiskFeatures: async (_orgId, opId) => {
      const features = riskFeaturesMap.get(opId);
      if (!features) throw new Error(`No mock features for op ${opId}`);
      return features;
    },
  };
}

test("escapeHtml escapes ampersands", () => {
  expect(escapeHtml("A & B")).toBe("A &amp; B");
});

test("escapeHtml escapes angle brackets", () => {
  expect(escapeHtml("<script>alert(1)</script>")).toBe(
    "&lt;script&gt;alert(1)&lt;/script&gt;",
  );
});

test("escapeHtml escapes double and single quotes", () => {
  expect(escapeHtml(`"hello" 'world'`)).toBe("&quot;hello&quot; &#39;world&#39;");
});

test("escapeHtml handles already-escaped input", () => {
  expect(escapeHtml("&amp;")).toBe("&amp;amp;");
});

test("renderOperationRow includes escaped content and correct CSS class for at risk", () => {
  const op = atRiskOp();
  const html = renderOperationRow(op);

  expect(html).toContain("row-at-risk");
  expect(html).toContain("WO-100");
  expect(html).toContain("PART-A");
  expect(html).toContain("Milling");
  expect(html).toContain("Operation is behind schedule by 3 hours.");
});

test("renderOperationRow escapes special characters in operation name", () => {
  const op = atRiskOp({
    operationName: '<Milling & "Special">',
    workOrderRef: "WO-1 & 2",
    partNo: "AB<CD",
  });
  const html = renderOperationRow(op);

  expect(html).toContain("&lt;Milling &amp; &quot;Special&quot;&gt;");
  expect(html).toContain("WO-1 &amp; 2");
  expect(html).toContain("AB&lt;CD");
  expect(html).toContain("row-at-risk");
});

test("renderOperationRow uses row-watch CSS class for watch severity", () => {
  const op = watchOp();
  const html = renderOperationRow(op);

  expect(html).toContain("row-watch");
});

test("renderOperationRow renders projectedFinishDate or dash for null", () => {
  const op1 = atRiskOp({ projectedFinishDate: null });
  expect(renderOperationRow(op1)).toContain("—");

  const op2 = atRiskOp({
    projectedFinishDate: "2026-07-16T02:00:00.000Z",
  });
  const html2 = renderOperationRow(op2);
  expect(html2).toContain("16 Jul 2026");
  expect(html2).not.toContain("—");
});

test("renderMachineSection includes machine name and operation count", () => {
  const ops = [atRiskOp(), watchOp({ machineId: 10, machineName: "VMC-01" })];
  const html = renderMachineSection("VMC-01", ops);

  expect(html).toContain("VMC-01");
  expect(html).toContain("2 flagged operations");
});

test("renderMachineSection uses singular for single operation", () => {
  const html = renderMachineSection("VMC-01", [atRiskOp()]);

  expect(html).toContain("1 flagged operation");
  expect(html).not.toContain("operations");
});

test("renderMachineSection sorts at-risk operations before watch", () => {
  const ops = [
    watchOp({ machineId: 10, machineName: "VMC-01" }),
    atRiskOp({ scheduledOperationId: 3 }),
  ];
  const html = renderMachineSection("VMC-01", ops);

  const atRiskIndex = html.indexOf("row-at-risk");
  const watchIndex = html.indexOf("row-watch");
  expect(atRiskIndex).toBeLessThan(watchIndex);
});

test("renderHtml orders machines by most-severe operation first", () => {
  const machines = new Map<number, { name: string; ops: EnrichedAssessment[] }>();
  machines.set(11, { name: "CNC-TC-13", ops: [watchOp()] });
  machines.set(10, { name: "VMC-01", ops: [atRiskOp()] });

  const html = renderHtml(1, machines);

  const vmcIndex = html.indexOf("VMC-01");
  const cncIndex = html.indexOf("CNC-TC-13");
  expect(vmcIndex).toBeLessThan(cncIndex);
});

test("renderHtml includes correct header with counts", () => {
  const machines = new Map<number, { name: string; ops: EnrichedAssessment[] }>();
  machines.set(10, { name: "VMC-01", ops: [atRiskOp()] });
  machines.set(11, { name: "CNC-TC-13", ops: [watchOp()] });

  const html = renderHtml(42, machines);

  expect(html).toContain("Organization 42");
  expect(html).toContain("2 flagged operations");
  expect(html).toContain("2 machines");
});

test("renderHtml uses singular form when only one machine and operation", () => {
  const machines = new Map<number, { name: string; ops: EnrichedAssessment[] }>();
  machines.set(10, { name: "VMC-01", ops: [atRiskOp()] });

  const html = renderHtml(1, machines);

  expect(html).toContain("1 flagged operation");
  expect(html).toContain("1 machine");
});

test("renderHtml generates valid HTML document structure", () => {
  const machines = new Map<number, { name: string; ops: EnrichedAssessment[] }>();
  machines.set(10, { name: "VMC-01", ops: [atRiskOp()] });

  const html = renderHtml(1, machines);

  expect(html).toContain("<!DOCTYPE html>");
  expect(html).toContain('<html lang="en">');
  expect(html).toContain("<head>");
  expect(html).toContain("</head>");
  expect(html).toContain("<body>");
  expect(html).toContain("</body>");
  expect(html).toContain("</html>");
  expect(html).toContain("<style>");
});

test("renderHtml omits empty machine groups", () => {
  const machines = new Map<number, { name: string; ops: EnrichedAssessment[] }>();
  machines.set(10, { name: "VMC-01", ops: [] });

  const html = renderHtml(1, machines);

  expect(html).not.toContain("VMC-01");
});

test("generateRiskHtml with empty assessments writes file and returns zero counts", async () => {
  const tmpPath = `tmp-test-empty-${Date.now()}.html`;

  try {
    const result = await generateRiskHtml(
      1,
      [],
      createDependencies(),
      tmpPath,
    );

    expect(result.operationsWritten).toBe(0);
    expect(result.machinesWritten).toBe(0);
    expect(result.outputPath).toBe(tmpPath);

    const content = await Bun.file(tmpPath).text();
    expect(content).toContain("0 flagged operations");
    expect(content).toContain("0 machines");
  } finally {
    await Bun.file(tmpPath).delete().catch(() => {});
  }
});

test("generateRiskHtml enriches assessments and generates HTML with correct data", async () => {
  const tmpPath = `tmp-test-enriched-${Date.now()}.html`;

  const opRows = [
    {
      id: 1,
      work_order_ref: "WO-100",
      part_no: "PART-A",
      operation_name: "Milling",
      planned_finish_date: "2026-07-15T18:00:00.000Z",
      machine_name: "VMC-01",
    },
  ];

  const riskMap = new Map<number, OperationRiskFeatures>();
  riskMap.set(1, mockRiskFeatures("2026-07-16T02:00:00.000Z"));

  const deps = createDependencies(opRows, riskMap);

  try {
    const result = await generateRiskHtml(
      1,
      [
        {
          scheduledOperationId: 1,
          machineId: 10,
          severity: "at risk",
          explanation: "Behind schedule by 3 hours.",
        },
      ],
      deps,
      tmpPath,
    );

    expect(result.operationsWritten).toBe(1);
    expect(result.machinesWritten).toBe(1);

    const content = await Bun.file(tmpPath).text();
    expect(content).toContain("VMC-01");
    expect(content).toContain("WO-100");
    expect(content).toContain("PART-A");
    expect(content).toContain("Milling");
    expect(content).toContain("Behind schedule by 3 hours.");
    expect(content).toContain("row-at-risk");
  } finally {
    await Bun.file(tmpPath).delete().catch(() => {});
  }
});

test("generateRiskHtml throws when operation not found in DB", async () => {
  const deps = createDependencies([]);

  await expect(
    generateRiskHtml(
      1,
      [
        {
          scheduledOperationId: 99,
          machineId: 10,
          severity: "at risk",
          explanation: "Missing operation.",
        },
      ],
      deps,
      "tmp-test-throw.html",
    ),
  ).rejects.toThrow("Scheduled operation 99 not found in organization 1");
});

test("generateRiskHtml recovers from risk feature computation failure with null projectedFinishDate", async () => {
  const tmpPath = `tmp-test-recovery-${Date.now()}.html`;

  const opRows = [
    {
      id: 1,
      work_order_ref: "WO-100",
      part_no: "PART-A",
      operation_name: "Milling",
      planned_finish_date: "2026-07-15T18:00:00.000Z",
      machine_name: "VMC-01",
    },
  ];

  const deps: HtmlDependencies = {
    queryOpDetails: async () => opRows,
    getRiskFeatures: async () => {
      throw new Error("Computation failed");
    },
  };

  try {
    const result = await generateRiskHtml(
      1,
      [
        {
          scheduledOperationId: 1,
          machineId: 10,
          severity: "at risk",
          explanation: "Test recovery.",
        },
      ],
      deps,
      tmpPath,
    );

    expect(result.operationsWritten).toBe(1);

    const content = await Bun.file(tmpPath).text();
    expect(content).toContain("—");
  } finally {
    await Bun.file(tmpPath).delete().catch(() => {});
  }
});

test("generateRiskHtml groups multiple operations under the same machine", async () => {
  const tmpPath = `tmp-test-grouping-${Date.now()}.html`;

  const opRows = [
    {
      id: 1,
      work_order_ref: "WO-100",
      part_no: "PART-A",
      operation_name: "Milling",
      planned_finish_date: "2026-07-15T18:00:00.000Z",
      machine_name: "VMC-01",
    },
    {
      id: 2,
      work_order_ref: "WO-200",
      part_no: "PART-B",
      operation_name: "Drilling",
      planned_finish_date: "2026-07-16T12:00:00.000Z",
      machine_name: "VMC-01",
    },
  ];

  const riskMap = new Map<number, OperationRiskFeatures>();
  riskMap.set(1, mockRiskFeatures("2026-07-16T02:00:00.000Z"));
  riskMap.set(2, mockRiskFeatures("2026-07-16T14:00:00.000Z"));

  const deps = createDependencies(opRows, riskMap);

  try {
    const result = await generateRiskHtml(
      1,
      [
        {
          scheduledOperationId: 1,
          machineId: 10,
          severity: "at risk",
          explanation: "Behind.",
        },
        {
          scheduledOperationId: 2,
          machineId: 10,
          severity: "watch",
          explanation: "Slight delay.",
        },
      ],
      deps,
      tmpPath,
    );

    expect(result.operationsWritten).toBe(2);
    expect(result.machinesWritten).toBe(1);

    const content = await Bun.file(tmpPath).text();
    const vmcCount = content.split("VMC-01").length - 1;
    expect(vmcCount).toBe(1);
  } finally {
    await Bun.file(tmpPath).delete().catch(() => {});
  }
});

test("generateRiskHtml orders machines by severity when risk features throw", async () => {
  const tmpPath = `tmp-test-severity-ordering-${Date.now()}.html`;

  const opRows = [
    {
      id: 1,
      work_order_ref: "WO-100",
      part_no: "PART-A",
      operation_name: "Milling",
      planned_finish_date: "2026-07-15T18:00:00.000Z",
      machine_name: "CNC-TC-13",
    },
    {
      id: 2,
      work_order_ref: "WO-200",
      part_no: "PART-B",
      operation_name: "Drilling",
      planned_finish_date: "2026-07-16T12:00:00.000Z",
      machine_name: "VMC-01",
    },
  ];

  const deps: HtmlDependencies = {
    queryOpDetails: async () => opRows,
    getRiskFeatures: async () => {
      throw new Error("unavailable");
    },
  };

  try {
    await generateRiskHtml(
      1,
      [
        {
          scheduledOperationId: 1,
          machineId: 11,
          severity: "watch",
          explanation: "Watch item.",
        },
        {
          scheduledOperationId: 2,
          machineId: 10,
          severity: "at risk",
          explanation: "At risk item.",
        },
      ],
      deps,
      tmpPath,
    );

    const content = await Bun.file(tmpPath).text();
    const vmcIndex = content.indexOf("VMC-01");
    const cncIndex = content.indexOf("CNC-TC-13");
    expect(vmcIndex).toBeLessThan(cncIndex);
  } finally {
    await Bun.file(tmpPath).delete().catch(() => {});
  }
});
