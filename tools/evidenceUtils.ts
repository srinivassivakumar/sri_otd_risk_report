export function toIso(value: Date | string | null | undefined): string | null {
	if (value == null) return null;
	return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function roundToTwoDecimals(value: number): number {
	return Math.round(value * 100) / 100;
}

export function roundToFourDecimals(value: number): number {
	return Math.round(value * 10000) / 10000;
}

export function minutesBetween(start: Date | string, end: Date | string): number {
	return (new Date(end).getTime() - new Date(start).getTime()) / 60000;
}

export function overlapMinutes(
	aStart: Date | string,
	aEnd: Date | string,
	bStart: Date | string,
	bEnd: Date | string,
): number {
	const start = Math.max(new Date(aStart).getTime(), new Date(bStart).getTime());
	const end = Math.min(new Date(aEnd).getTime(), new Date(bEnd).getTime());
	return roundToTwoDecimals(Math.max(0, (end - start) / 60000));
}

export function dateStr(value: Date | string): string {
	return new Date(value).toISOString().slice(0, 10);
}
