import type {
	ClogConfig,
	ILogger,
	LogContext,
	LogFields,
	LogLevel,
	LogRecord,
} from "#types";
import { meets } from "./levels";
import { createRecord, fromArgs } from "./record";
import { consoleSink } from "./sinks/console";

const defaults: ClogConfig = Object.freeze({
	level: "Information",
	sinks: Object.freeze([consoleSink()]),
	fields: Object.freeze({}),
	clock: () => new Date(),
});

/** Runs every sink; one failing (sync or async) never affects the others or the caller. */
function dispatch(config: ClogConfig, record: LogRecord): void {
	for (const sink of config.sinks) {
		try {
			const pending = sink(record);
			if (pending instanceof Promise) {
				const settled = pending.catch((error: unknown) => {
					console.error("clog: sink failed", error);
				});
				config.waitUntil?.(settled);
			}
		} catch (error) {
			console.error("clog: sink failed", error);
		}
	}
}

/** A logger over a frozen config; `child`/`with` return new loggers instead of mutating. */
function fromConfig(config: ClogConfig): ILogger {
	const enabled = (level: LogLevel) => meets(level, config.level);
	const log = (
		level: Exclude<LogLevel, "None">,
		message: string,
		context?: LogContext,
	) => {
		if (enabled(level)) {
			dispatch(
				config,
				createRecord(level, message, context, config.fields, config.clock()),
			);
		}
	};
	const at =
		(level: Exclude<LogLevel, "None">) => (message: string, context?: LogContext) =>
			log(level, message, context);
	const legacy =
		(level: Exclude<LogLevel, "None">) =>
		(...args: unknown[]) => {
			if (enabled(level)) {
				const { message, context } = fromArgs(args);
				log(level, message, context);
			}
		};
	const derive = (overrides: Partial<ClogConfig>, fields?: LogFields) =>
		fromConfig(
			Object.freeze({
				...config,
				...overrides,
				fields: Object.freeze({ ...config.fields, ...overrides.fields, ...fields }),
			}),
		);

	return Object.freeze({
		level: config.level,
		enabled,
		log,
		critical: at("Critical"),
		error: at("Error"),
		warn: at("Warning"),
		info: at("Information"),
		debug: at("Debug"),
		trace: at("Trace"),
		child: (fields: LogFields, overrides: Partial<ClogConfig> = {}) =>
			derive(overrides, fields),
		with: (overrides: Partial<ClogConfig>) => derive(overrides),
		logCritical: legacy("Critical"),
		logError: legacy("Error"),
		logWarning: legacy("Warning"),
		logInformation: legacy("Information"),
		logDebug: legacy("Debug"),
		logTrace: legacy("Trace"),
	});
}

/** Creates a logger; anything not given uses the defaults (Information, console). */
export const createLogger = (config: Partial<ClogConfig> = {}): ILogger =>
	fromConfig(
		Object.freeze({
			...defaults,
			...config,
			fields: Object.freeze({ ...config.fields }),
		}),
	);
