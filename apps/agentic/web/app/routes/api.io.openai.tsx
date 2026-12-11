import type { ActionFunctionArgs } from "react-router";
import { listAdkApps } from "../lib/adk.server";
import { asJsonObject, isJsonObject, jsonText } from "../lib/input";
import { executeIOPipeline, formatOutputResponse } from "../lib/io/adapters.server";

/** GET /api/io/openai -> OpenAI-compatible model list (every ADK agent/workflow). */
export async function loader() {
	const apps = await listAdkApps();
	const now = Math.floor(Date.now() / 1000);
	return Response.json({
		object: "list",
		data: (apps.length ? apps : ["coordinator"]).map((id) => ({
			id,
			object: "model",
			created: now,
			owned_by: "agent-stack",
		})),
	});
}

/**
 * POST /api/io/openai -> OpenAI Chat Completions compatible adapter
 * (supports both JSON and `stream: true` SSE for Open WebUI / LibreChat / SDKs).
 */
export async function action({ request }: ActionFunctionArgs) {
	if (request.method !== "POST") {
		return new Response("Method Not Allowed", { status: 405 });
	}

	try {
		const body = asJsonObject(await request.json());
		const req = {
			model: jsonText(body.model),
			stream: Boolean(body.stream),
			user: jsonText(body.user),
		};

		const messages = Array.isArray(body.messages)
			? body.messages.filter(isJsonObject)
			: [];
		const userMsgs = messages
			.map((m) => ({ role: m.role, content: jsonText(m.content) }))
			.filter((m) => m.role === "user" && m.content);
		const latest = userMsgs[userMsgs.length - 1]?.content?.trim() || "";
		if (!latest) {
			return Response.json(
				{ error: { message: "No user message found" } },
				{ status: 400 },
			);
		}

		const appName = req.model && req.model !== "agent-router" ? req.model : "coordinator";
		const sessionId =
			request.headers.get("x-session-id") ||
			(req.user ? `openai:${req.user}` : `openai-${Date.now().toString(36)}`);

		const out = await executeIOPipeline({
			channel: "api:openai",
			appName,
			userId: req.user || "openai-user",
			sessionId,
			message: latest,
			outputFormat: req.stream ? "sse" : "json",
		});

		if (req.stream) {
			return formatOutputResponse(out);
		}

		return Response.json({
			id: `chatcmpl_${Date.now().toString(36)}`,
			object: "chat.completion",
			created: Math.floor(Date.now() / 1000),
			model: appName,
			choices: [
				{
					index: 0,
					message: { role: "assistant", content: out.result.reply },
					finish_reason: "stop",
				},
			],
			usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
		});
	} catch (err) {
		return Response.json({ error: { message: String(err) } }, { status: 502 });
	}
}
