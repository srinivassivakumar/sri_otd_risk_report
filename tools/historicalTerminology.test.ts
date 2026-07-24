import { expect, test } from "bun:test";
import {
	cycleDurationComparisonText,
	productionRateComparisonText,
} from "./historicalTerminology.js";

test("uses longer or shorter for cycle-duration comparisons", () => {
	expect(cycleDurationComparisonText(109)).toBe("109% longer than comparable completed work");
	expect(cycleDurationComparisonText(-12)).toBe("12% shorter than comparable completed work");
});

test("uses slower or faster only for production-rate comparisons", () => {
	expect(productionRateComparisonText(18)).toBe("18% slower");
	expect(productionRateComparisonText(-8)).toBe("8% faster");
});
