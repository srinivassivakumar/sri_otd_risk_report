import { expect, test } from "bun:test";
import { classifyDowntimeTruthTier } from "./getDowntimeCauseSignals.js";

test("classifies downtime evidence from direct proof to ambiguous correlation", () => {
	expect(classifyDowntimeTruthTier("manual", "direct production-run link")).toEqual({
		truthTier: 1,
		truthLabel: "direct manual run evidence",
	});
	expect(classifyDowntimeTruthTier("auto", "direct production-run link")).toEqual({
		truthTier: 2,
		truthLabel: "direct automatic stopped-state evidence",
	});
	expect(classifyDowntimeTruthTier("unknown", "unique machine/time overlap")).toEqual({
		truthTier: 3,
		truthLabel: "unique machine/time attribution",
	});
	expect(classifyDowntimeTruthTier("auto", "ambiguous overlap")).toEqual({
		truthTier: 4,
		truthLabel: "ambiguous machine/time correlation",
	});
});
