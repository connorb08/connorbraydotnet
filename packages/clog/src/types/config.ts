/** Severity, lowest to highest. `None` is only meaningful as a minimum level: log nothing. */
type LogLevel =
	| "None"
	| "Critical"
	| "Error"
	| "Warning"
	| "Information"
	| "Debug"
	| "Trace";

/** Structured context attached to a record. Values should be JSON-friendly. */
type LogFields = Readonly<Record<string, unknown>>;

/** A serialized `Error`, safe to JSON-encode and send over RPC. */
type LogError = {
	name: string;
	message: string;
	stack?: string;
	cause?: LogError | string;
};

/** One log entry, as every sink receives it. */
type LogRecord = Readonly<{
	level: Exclude<LogLevel, "None">;
	message: string;
	/** ISO 8601. */
	time: string;
	fields: LogFields;
	error?: LogError;
}>;

/**
 * Where records go. May return a promise (e.g. a network call); the logger never awaits it,
 * catches its rejection, and hands it to `waitUntil` if one is configured.
 */
type LogSink = (record: LogRecord) => void | Promise<unknown>;

/** Keeps a Worker alive until background work finishes: pass `ctx.waitUntil.bind(ctx)`. */
type WaitUntil = (promise: Promise<unknown>) => void;

type ClogConfig = Readonly<{
	/** Minimum level that's recorded. @default "Information" */
	level: LogLevel;
	/** @default [consoleSink()] */
	sinks: readonly LogSink[];
	/** Fields added to every record (e.g. `{ service: "gallery" }`). */
	fields: LogFields;
	/** Receives each sink's pending promise, if any. */
	waitUntil?: WaitUntil;
	/** @default () => new Date() */
	clock: () => Date;
}>;

/** Text formatter for `consoleSink({ format: "text" })`. */
type LogFormatter = (record: LogRecord) => string;

type LogFormat = "object" | "json" | "text";

export type {
	ClogConfig,
	LogError,
	LogFields,
	LogFormat,
	LogFormatter,
	LogLevel,
	LogRecord,
	LogSink,
	WaitUntil,
};
