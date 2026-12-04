import type { LogFormat, LogFormatter, LogLevel, LogRecord, LogSink } from "#types";

export type ConsoleSinkOptions = Readonly<{
	/**
	 * - `object`: one object per record (Workers observability indexes its fields). Default.
	 * - `json`: one JSON string per record.
	 * - `text`: `formatter(record)`.
	 */
	format?: LogFormat;
	formatter?: LogFormatter;
	/** @default globalThis.console */
	console?: Pick<Console, "debug" | "info" | "warn" | "error" | "log">;
}>;

type ConsoleMethod = "debug" | "info" | "warn" | "error";

const methods: Readonly<Record<Exclude<LogLevel, "None">, ConsoleMethod>> = {
	Trace: "debug",
	Debug: "debug",
	Information: "info",
	Warning: "warn",
	Error: "error",
	Critical: "error",
};

/** "ERROR: Upload failed {"photo":"abc"}" */
export const textFormatter: LogFormatter = (record) => {
	const fields =
		Object.keys(record.fields).length > 0 ? ` ${JSON.stringify(record.fields)}` : "";
	const error = record.error ? ` (${record.error.name}: ${record.error.message})` : "";
	return `${record.level.toUpperCase()}: ${record.message}${fields}${error}`;
};

/** The flat object a record is printed as: fields first, so they can't overwrite the core keys. */
export const toObject = (record: LogRecord): Record<string, unknown> => ({
	...record.fields,
	level: record.level,
	message: record.message,
	time: record.time,
	...(record.error ? { error: record.error } : {}),
});

/** Writes each record with the console method matching its level. */
export function consoleSink(options: ConsoleSinkOptions = {}): LogSink {
	const { format = "object", formatter = textFormatter } = options;
	return (record) => {
		const output = options.console ?? globalThis.console;
		const method = methods[record.level];
		if (format === "text") {
			output[method](formatter(record));
		} else if (format === "json") {
			output[method](JSON.stringify(toObject(record)));
		} else {
			output[method](toObject(record));
		}
	};
}
