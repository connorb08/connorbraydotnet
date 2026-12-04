import { consoleSink, createLogger } from "clog";

/** Structured logs for Workers observability. Console only: this worker sends the alerts. */
export const log = createLogger({
	fields: { service: "alerts" },
	sinks: [consoleSink()],
});
