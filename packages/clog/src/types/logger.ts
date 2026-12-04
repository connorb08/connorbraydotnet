import type { ClogConfig, LogFields, LogLevel } from "./config";

/**
 * Extra context for one record. An `Error` (or an object with an `error` field holding one)
 * is serialized into the record's `error`.
 */
type LogContext = LogFields | Error;

type LogMethod = (message: string, context?: LogContext) => void;

type ILogger = Readonly<{
	/** The minimum level this logger records. */
	level: LogLevel;
	/** Whether a record at `level` would be recorded. */
	enabled: (level: LogLevel) => boolean;

	log: (level: Exclude<LogLevel, "None">, message: string, context?: LogContext) => void;
	critical: LogMethod;
	error: LogMethod;
	warn: LogMethod;
	info: LogMethod;
	debug: LogMethod;
	trace: LogMethod;

	/** A logger with extra fields on every record (merged over this one's). */
	child: (fields: LogFields, overrides?: Partial<ClogConfig>) => ILogger;
	/** A logger with some config replaced, e.g. `{ waitUntil }` per request. */
	with: (overrides: Partial<ClogConfig>) => ILogger;

	/** @deprecated Use `critical`. Arguments are joined into the message. */
	logCritical: (...args: unknown[]) => void;
	/** @deprecated Use `error`. */
	logError: (...args: unknown[]) => void;
	/** @deprecated Use `warn`. */
	logWarning: (...args: unknown[]) => void;
	/** @deprecated Use `info`. */
	logInformation: (...args: unknown[]) => void;
	/** @deprecated Use `debug`. */
	logDebug: (...args: unknown[]) => void;
	/** @deprecated Use `trace`. */
	logTrace: (...args: unknown[]) => void;
}>;

export type { ILogger, LogContext, LogMethod };
