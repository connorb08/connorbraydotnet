import type { AlertsBinding, LogRecord } from "#types";
import { alertSink, consoleSink, createLogger } from "#src/index";

const clock = () => new Date("2026-12-04T12:00:00.000Z");

function fakeConsole() {
	const calls: { method: string; args: unknown[] }[] = [];
	const record =
		(method: string) =>
		(...args: unknown[]) =>
			void calls.push({ method, args });
	return {
		calls,
		console: {
			debug: record("debug"),
			info: record("info"),
			warn: record("warn"),
			error: record("error"),
			log: record("log"),
		},
	};
}

describe("consoleSink", () => {
	it("prints an object with the level's console method by default", () => {
		const fake = fakeConsole();
		const logger = createLogger({
			level: "Trace",
			clock,
			fields: { service: "s" },
			sinks: [consoleSink({ console: fake.console })],
		});
		logger.warn("careful", { id: 1 });
		logger.trace("detail");
		expect(fake.calls[0]).toEqual({
			method: "warn",
			args: [
				{
					service: "s",
					id: 1,
					level: "Warning",
					message: "careful",
					time: "2026-12-04T12:00:00.000Z",
				},
			],
		});
		expect(fake.calls[1]?.method).toBe("debug");
	});

	it("fields can't overwrite level or message", () => {
		const fake = fakeConsole();
		const logger = createLogger({ sinks: [consoleSink({ console: fake.console })] });
		logger.info("real", { message: "fake", level: "Critical" });
		expect(fake.calls[0]?.args[0]).toMatchObject({
			message: "real",
			level: "Information",
		});
	});

	it("supports json and text formats", () => {
		const fake = fakeConsole();
		const logger = createLogger({
			clock,
			sinks: [
				consoleSink({ console: fake.console, format: "json" }),
				consoleSink({ console: fake.console, format: "text" }),
				consoleSink({
					console: fake.console,
					format: "text",
					formatter: (record) => `${record.level}|${record.message}`,
				}),
			],
		});
		logger.error("bad", { id: 2 });
		expect(JSON.parse(String(fake.calls[0]?.args[0]))).toMatchObject({
			message: "bad",
			id: 2,
		});
		expect(fake.calls[1]?.args[0]).toBe('ERROR: bad {"id":2}');
		expect(fake.calls[2]?.args[0]).toBe("Error|bad");
	});
});

function setupAlerts(options: Partial<Parameters<typeof alertSink>[0]> = {}) {
	const sent: { subject: string; message: string }[] = [];
	const alerts: AlertsBinding = {
		alert: async (subject, message) => void sent.push({ subject, message }),
	};
	const pending: Promise<unknown>[] = [];
	let time = 0;
	const logger = createLogger({
		level: "Trace",
		clock,
		fields: { service: "gallery" },
		sinks: [
			alertSink({
				alerts,
				source: "gallery",
				now: () => time,
				...options,
			}),
		],
		waitUntil: (promise) => void pending.push(promise),
	});
	const flush = () => Promise.all(pending);
	return { logger, sent, pending, flush, advance: (ms: number) => (time += ms) };
}

describe("alertSink", () => {
	it("alerts on Error and Critical only, by default", async () => {
		const { logger, sent, flush } = setupAlerts();
		logger.warn("ignored");
		logger.error("Upload failed", { photo: "abc", error: new Error("R2 down") });
		logger.critical("Database gone");
		await flush();
		expect(sent.map((alert) => alert.subject)).toEqual([
			"[gallery] ERROR: Upload failed",
			"[gallery] CRITICAL: Database gone",
		]);
		expect(sent[0]?.message).toContain("Error: R2 down");
		expect(sent[0]?.message).toContain('"photo": "abc"');
	});

	it("level is configurable", async () => {
		const { logger, sent, flush } = setupAlerts({ level: "Critical" });
		logger.error("not alerted");
		logger.critical("alerted");
		await flush();
		expect(sent).toHaveLength(1);
	});

	it("dedupes the same message within the window", async () => {
		const { logger, sent, flush, advance } = setupAlerts({ dedupeMs: 1000 });
		logger.error("same");
		logger.error("same");
		advance(1000);
		logger.error("same");
		await flush();
		expect(sent).toHaveLength(2);
	});

	it("caps sends per window", async () => {
		const { logger, sent, flush, advance } = setupAlerts({
			maxPerWindow: 2,
			windowMs: 1000,
		});
		logger.error("a");
		logger.error("b");
		logger.error("c");
		advance(1000);
		logger.error("d");
		await flush();
		expect(sent.map((alert) => alert.subject.split(": ")[1])).toEqual(["a", "b", "d"]);
	});
});

describe("alertSink failures and options", () => {
	it("never throws or rejects when the alerts worker fails", async () => {
		const failures: unknown[] = [];
		const pending: Promise<unknown>[] = [];
		const logger = createLogger({
			waitUntil: (promise) => void pending.push(promise),
			sinks: [
				alertSink({
					alerts: { alert: async () => Promise.reject(new Error("email down")) },
					onError: (error) => void failures.push(error),
				}),
			],
		});
		expect(() => logger.error("x")).not.toThrow();
		await Promise.all(pending);
		expect(failures).toHaveLength(1);
	});

	it("uses its own waitUntil when given one", async () => {
		const own: Promise<unknown>[] = [];
		const loggerPending: Promise<unknown>[] = [];
		const sent: string[] = [];
		const logger = createLogger({
			waitUntil: (promise) => void loggerPending.push(promise),
			sinks: [
				alertSink({
					alerts: { alert: async (subject) => void sent.push(subject) },
					waitUntil: (promise) => void own.push(promise),
				}),
			],
		});
		logger.error("x");
		await Promise.all(own);
		expect(own).toHaveLength(1);
		expect(loggerPending).toHaveLength(0);
		expect(sent).toHaveLength(1);
	});

	it("custom subject and body", async () => {
		const { logger, sent, flush } = setupAlerts({
			subject: (record: LogRecord) => `Alert: ${record.message}`,
			body: (record: LogRecord) => record.level,
		});
		logger.error("custom");
		await flush();
		expect(sent[0]).toEqual({ subject: "Alert: custom", message: "Error" });
	});
});
