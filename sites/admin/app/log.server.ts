import { consoleSink, createLogger } from "clog";

/** Structured logs for Workers observability. */
export const log = createLogger({
	fields: { service: "admin" },
	sinks: [consoleSink()],
});
