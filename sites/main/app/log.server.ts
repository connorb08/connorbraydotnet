import { alertSink, consoleSink, createLogger } from "clog";
import { env, waitUntil } from "cloudflare:workers";

/**
 * Structured logs for Workers observability. Errors are also emailed through the alerts
 * worker, deduplicated and rate-limited per isolate (the sink lives at module scope so its
 * limits span requests). `waitUntil` keeps the Worker alive until an alert is sent.
 */
export const log = createLogger({
	fields: { service: "connorbray-net" },
	waitUntil,
	sinks: [consoleSink(), alertSink({ alerts: env.ALERTS, source: "connorbray-net" })],
});
