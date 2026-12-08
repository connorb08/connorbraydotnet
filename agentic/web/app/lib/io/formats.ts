import type { OutputFormat } from "@agent-stack/auth";

/** Every OutputFormat the I/O pipeline can render (client-safe; no server imports). */
export const OUTPUT_FORMATS: readonly OutputFormat[] = [
	"json",
	"markdown",
	"text",
	"sse",
	"twiml",
];
