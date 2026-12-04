import type { LogRecord } from "#types";
import { createLogger } from "#src/index";

const fixedClock = () => new Date("2026-12-04T12:00:00.000Z");

function setup(fields = {}) {
	const records: LogRecord[] = [];
	const logger = createLogger({
		level: "Trace",
		fields,
		clock: fixedClock,
		sinks: [(record) => void records.push(record)],
	});
	return { logger, records };
}

describe("records", () => {
	it("carries level, message, time and merged fields", () => {
		const { logger, records } = setup({ service: "gallery" });
		logger.info("Uploaded", { photo: "abc" });
		expect(records[0]).toEqual({
			level: "Information",
			message: "Uploaded",
			time: "2026-12-04T12:00:00.000Z",
			fields: { service: "gallery", photo: "abc" },
		});
		expect(Object.isFrozen(records[0])).toBe(true);
	});

	it("serializes an Error context, or an `error` field, into `error`", () => {
		const { logger, records } = setup();
		logger.error("Boom", new TypeError("bad", { cause: new Error("root") }));
		logger.error("Also", { error: new Error("inner"), key: "k" });
		logger.warn("Thrown string", { error: "nope" });
		expect(records[0]?.error).toMatchObject({
			name: "TypeError",
			message: "bad",
			cause: { name: "Error", message: "root" },
		});
		expect(records[1]?.fields).toEqual({ key: "k" });
		expect(records[1]?.error?.message).toBe("inner");
		expect(records[2]?.error).toEqual({ name: "NonError", message: "nope" });
	});

	it("legacy logX joins arguments and keeps the first Error", () => {
		const { logger, records } = setup();
		logger.logError("Failed", { id: 1 }, new Error("x"));
		expect(records[0]?.message).toBe('Failed {"id":1} Error: x');
		expect(records[0]?.error?.message).toBe("x");
	});
});

describe("child and with", () => {
	it("child adds fields without changing the parent", () => {
		const { logger, records } = setup({ service: "gallery" });
		const child = logger.child({ request: "r1" });
		child.info("child");
		logger.info("parent");
		expect(records[0]?.fields).toEqual({ service: "gallery", request: "r1" });
		expect(records[1]?.fields).toEqual({ service: "gallery" });
	});

	it("with replaces config, e.g. the level", () => {
		const { logger, records } = setup();
		const quiet = logger.with({ level: "Error" });
		quiet.info("dropped");
		quiet.error("kept");
		expect(records.map((record) => record.message)).toEqual(["kept"]);
		expect(logger.level).toBe("Trace");
		expect(quiet.level).toBe("Error");
	});

	it("loggers are frozen", () => {
		const { logger } = setup();
		expect(Object.isFrozen(logger)).toBe(true);
	});
});

describe("sinks", () => {
	it("a throwing sink doesn't stop other sinks or throw to the caller", () => {
		const records: LogRecord[] = [];
		const errors: unknown[] = [];
		const original = console.error;
		console.error = (...args: unknown[]) => void errors.push(args);
		try {
			const logger = createLogger({
				sinks: [
					() => {
						throw new Error("sink down");
					},
					(record) => void records.push(record),
				],
			});
			expect(() => logger.info("still logged")).not.toThrow();
		} finally {
			console.error = original;
		}
		expect(records).toHaveLength(1);
		expect(errors).toHaveLength(1);
	});

	it("async sink promises go to waitUntil, with rejections caught", async () => {
		const pending: Promise<unknown>[] = [];
		const original = console.error;
		console.error = () => {};
		try {
			const logger = createLogger({
				waitUntil: (promise) => void pending.push(promise),
				sinks: [async () => Promise.reject(new Error("network"))],
			});
			logger.info("x");
			expect(pending).toHaveLength(1);
			await expect(pending[0]).resolves.toBeUndefined();
		} finally {
			console.error = original;
		}
	});
});
