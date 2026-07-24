export function cycleDurationComparisonText(percent: number): string {
	const absolute = Math.abs(percent);
	return percent >= 0
		? `${absolute}% longer than comparable completed work`
		: `${absolute}% shorter than comparable completed work`;
}

export function productionRateComparisonText(percent: number): string {
	const absolute = Math.abs(percent);
	return percent >= 0 ? `${absolute}% slower` : `${absolute}% faster`;
}
