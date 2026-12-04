import type { LogLevel, LogRecord, LogSink, WaitUntil } from "#types";
import { meets } from "../levels";

/**
 * The part of the `alerts` worker's RPC interface this sink uses. Structural, so clog doesn't
 * depend on the worker: a service binding to it satisfies this type.
 */
export type AlertsBinding = {
	alert(subject: string, message: string): Promise<unknown>;
};

export type AlertSinkOptions = Readonly<{
	alerts: AlertsBinding;
	/** Lowest level that sends an alert. @default "Error" */
	level?: LogLevel;
	/** Named in the subject, e.g. the service. */
	source?: string;
	/** @default "[<source>] <LEVEL>: <message>" */
	subject?: (record: LogRecord, source?: string) => string;
	/** @default a plain-text body with the message, error, stack and fields */
	body?: (record: LogRecord, source?: string) => string;
	/** The same message isn't alerted again within this window. @default 300000 (5 min) */
	dedupeMs?: number;
	/** At most this many alerts per `windowMs`, per isolate. @default 10 */
	maxPerWindow?: number;
	/** @default 600000 (10 min) */
	windowMs?: number;
	/** Called with each send; otherwise the logger's `waitUntil` receives the promise. */
	waitUntil?: WaitUntil;
	/** Where send failures are reported (never thrown). @default console.error */
	onError?: (error: unknown, record: LogRecord) => void;
	/** @default Date.now */
	now?: () => number;
}>;

const MAX_SUBJECT = 200;

const defaultSubject = (record: LogRecord, source?: string): string => {
	const subject = `${source ? `[${source}] ` : ""}${record.level.toUpperCase()}: ${record.message}`;
	return subject.length > MAX_SUBJECT ? `${subject.slice(0, MAX_SUBJECT - 1)}…` : subject;
};

const defaultBody = (record: LogRecord, source?: string): string =>
	[
		`Level: ${record.level}`,
		source ? `Source: ${source}` : undefined,
		`Time: ${record.time}`,
		"",
		record.message,
		record.error ? `\n${record.error.name}: ${record.error.message}` : undefined,
		record.error?.stack ? `\n${record.error.stack}` : undefined,
		Object.keys(record.fields).length > 0
			? `\nFields:\n${JSON.stringify(record.fields, null, 2)}`
			: undefined,
	]
		.filter((line) => line !== undefined)
		.join("\n");

/**
 * Sends records at or above `level` through the alerts worker. Never throws and never blocks:
 * the send runs in the background (pass `waitUntil` so a Worker stays alive for it). Repeats
 * of the same message are dropped within `dedupeMs`, and sends are capped per `windowMs`, so
 * an error loop can't flood the inbox. The limits are per isolate.
 */
export function alertSink(options: AlertSinkOptions): LogSink {
	const {
		alerts,
		level = "Error",
		source,
		subject = defaultSubject,
		body = defaultBody,
		dedupeMs = 300_000,
		maxPerWindow = 10,
		windowMs = 600_000,
		waitUntil,
		now = Date.now,
		onError = (error: unknown) => console.error("clog: couldn't send alert", error),
	} = options;

	// Per-isolate rate-limit state, private to this sink.
	const lastSent = new Map<string, number>();
	let windowStart = 0;
	let sentInWindow = 0;

	const allow = (record: LogRecord): boolean => {
		const time = now();
		const key = `${record.level}:${record.message}`;
		const previous = lastSent.get(key);
		if (previous !== undefined && time - previous < dedupeMs) {
			return false;
		}
		if (time - windowStart >= windowMs) {
			windowStart = time;
			sentInWindow = 0;
		}
		if (sentInWindow >= maxPerWindow) {
			return false;
		}
		sentInWindow += 1;
		lastSent.set(key, time);
		// Forget old keys so the map can't grow without bound.
		for (const [seen, at] of lastSent) {
			if (time - at >= dedupeMs) {
				lastSent.delete(seen);
			}
		}
		return true;
	};

	return (record) => {
		if (!meets(record.level, level) || !allow(record)) {
			return undefined;
		}
		const send = (async () => {
			try {
				await alerts.alert(subject(record, source), body(record, source));
			} catch (error) {
				onError(error, record);
			}
		})();
		if (waitUntil) {
			waitUntil(send);
			return undefined;
		}
		return send;
	};
}
