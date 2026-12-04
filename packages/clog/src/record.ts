import type { LogContext, LogError, LogFields, LogLevel, LogRecord } from "#types";

const MAX_CAUSE_DEPTH = 3;

/** An `Error` (or anything thrown) as plain data. */
export function serializeError(value: unknown, depth = 0): LogError {
	if (value instanceof Error) {
		const cause =
			value.cause === undefined || depth >= MAX_CAUSE_DEPTH
				? undefined
				: value.cause instanceof Error
					? serializeError(value.cause, depth + 1)
					: stringify(value.cause);
		return {
			name: value.name,
			message: value.message,
			...(value.stack ? { stack: value.stack } : {}),
			...(cause === undefined ? {} : { cause }),
		};
	}
	return { name: "NonError", message: stringify(value) };
}

/** Strings as-is; everything else as JSON where possible. */
export function stringify(value: unknown): string {
	if (typeof value === "string") {
		return value;
	}
	if (value instanceof Error) {
		return `${value.name}: ${value.message}`;
	}
	try {
		return JSON.stringify(value) ?? String(value);
	} catch {
		return String(value);
	}
}

/** Splits a context into fields and an optional error (from an `Error` or an `error` field). */
function splitContext(context: LogContext | undefined): {
	fields: LogFields;
	error?: LogError;
} {
	if (context === undefined) {
		return { fields: {} };
	}
	if (context instanceof Error) {
		return { fields: {}, error: serializeError(context) };
	}
	if ("error" in context && context.error !== undefined) {
		const { error, ...fields } = context;
		return { fields, error: serializeError(error) };
	}
	return { fields: context };
}

export function createRecord(
	level: Exclude<LogLevel, "None">,
	message: string,
	context: LogContext | undefined,
	baseFields: LogFields,
	now: Date,
): LogRecord {
	const { fields, error } = splitContext(context);
	return Object.freeze({
		level,
		message,
		time: now.toISOString(),
		fields: Object.freeze({ ...baseFields, ...fields }),
		...(error ? { error } : {}),
	});
}

/** Legacy `logX(...args)`: strings and values joined into the message; the first Error kept. */
export function fromArgs(args: readonly unknown[]): {
	message: string;
	context?: LogContext;
} {
	const error = args.find((arg) => arg instanceof Error);
	return {
		message: args.map(stringify).join(" "),
		...(error instanceof Error ? { context: error } : {}),
	};
}
