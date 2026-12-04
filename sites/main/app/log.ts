import { consoleSink, createLogger } from "clog";

/**
 * Logger for code that also runs in the browser (components, client loaders): console only.
 * Server-only code uses `log.server.ts`, which also emails errors through the alerts worker.
 */
export const log = createLogger({
	fields: { service: "connorbray-net" },
	sinks: [consoleSink()],
});
