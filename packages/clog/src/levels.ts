import type { LogLevel } from "#types";

/** Higher is more severe. `None` sits above everything, so a `None` minimum records nothing. */
export const severity: Readonly<Record<LogLevel, number>> = {
	Trace: 10,
	Debug: 20,
	Information: 30,
	Warning: 40,
	Error: 50,
	Critical: 60,
	None: Number.POSITIVE_INFINITY,
};

/** Whether `level` meets `minimum`. */
export const meets = (level: LogLevel, minimum: LogLevel): boolean =>
	level !== "None" && severity[level] >= severity[minimum];
