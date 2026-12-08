import type { ActionFunctionArgs } from "react-router";
import { asJsonObject, isOneOf, jsonText } from "../lib/input";
import {
	executeIOPipeline,
	formatOutputResponse,
	type OutputFormat,
} from "../lib/io/adapters.server";
import { OUTPUT_FORMATS } from "../lib/io/formats";

/**
 * Simple JSON/Markdown/SSE/Webhook I/O endpoint:
 * POST /api/io/chat
 * Body: { "app": "coordinator", "sessionId": "cli-1", "message": "...", "outputFormat": "json|markdown|text|sse", "webhookUrl": "..." }
 */
export async function action({ request }: ActionFunctionArgs) {
	if (request.method !== "POST") {
		return new Response("Method Not Allowed", { status: 405 });
	}

	try {
		const body = asJsonObject(await request.json());
		const requestedFormat = isOneOf(OUTPUT_FORMATS, body.outputFormat)
			? body.outputFormat
			: undefined;

		const message = (jsonText(body.message) || "").trim();
		if (!message) {
			return Response.json({ error: "message is required" }, { status: 400 });
		}

		const accept = (request.headers.get("accept") || "").toLowerCase();
		let outputFormat: OutputFormat = requestedFormat || "json";
		if (!requestedFormat) {
			if (accept.includes("text/event-stream")) outputFormat = "sse";
			else if (accept.includes("text/markdown")) outputFormat = "markdown";
			else if (accept.includes("text/plain")) outputFormat = "text";
		}

		const out = await executeIOPipeline({
			channel: "api:chat",
			appName: jsonText(body.app) || "coordinator",
			userId: jsonText(body.userId) || "api-user",
			sessionId: jsonText(body.sessionId) || `api-${Date.now().toString(36)}`,
			message,
			outputFormat,
			outboundWebhookUrl: jsonText(body.webhookUrl),
		});

		return formatOutputResponse(out);
	} catch (err) {
		return Response.json({ error: String(err) }, { status: 502 });
	}
}
