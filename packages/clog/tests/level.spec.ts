import type { LogLevel, LogRecord } from "#types";
import { createLogger } from "#src/index";

const levels = ["Critical", "Error", "Warning", "Information", "Debug", "Trace"] as const;

function capture(level: LogLevel) {
	const records: LogRecord[] = [];
	const logger = createLogger({ level, sinks: [(record) => void records.push(record)] });
	return { logger, records };
}

function logAll(logger: ReturnType<typeof createLogger>) {
	logger.logCritical("Critical");
	logger.logError("Error");
	logger.logWarning("Warn");
	logger.logInformation("Info");
	logger.logDebug("Debug");
	logger.logTrace("Trace");
}

describe("Logger Levels", () => {
	it("Should log nothing when level is None", () => {
		const { logger, records } = capture("None");
		logAll(logger);
		expect(records).toHaveLength(0);
	});

	const expected = ["Critical", "Error", "Warn", "Info", "Debug", "Trace"];
	for (const [index, level] of levels.entries()) {
		it(`Should log ${index + 1} level(s) when level is ${level}`, () => {
			const { logger, records } = capture(level);
			logAll(logger);
			expect(records.map((record) => record.message)).toEqual(
				expected.slice(0, index + 1),
			);
		});
	}

	it("enabled() reports whether a level would be recorded", () => {
		const { logger } = capture("Warning");
		expect(logger.enabled("Error")).toBe(true);
		expect(logger.enabled("Warning")).toBe(true);
		expect(logger.enabled("Information")).toBe(false);
		expect(logger.enabled("None")).toBe(false);
	});
});
