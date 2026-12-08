import type { NormalizedInput, OutputFormat, PipelineOutput } from "@agent-stack/auth";
import { runAdkTurn } from "../adk.server";
import { buildAgentAbility } from "../auth/ability.server";

export type { NormalizedInput, OutputFormat, PipelineOutput };

/**
 * Executes a normalized input turn against ADK, attaches CASL grant metadata,
 * and optionally dispatches the response to an outbound webhook destination.
 */
export async function executeIOPipeline(input: NormalizedInput): Promise<PipelineOutput> {
	const abilityCtx = buildAgentAbility(input.appName);
	const result = await runAdkTurn({
		appName: input.appName,
		userId: input.userId,
		sessionId: input.sessionId,
		message: input.message,
	});

	let webhookDelivered: boolean | undefined;
	if (input.outboundWebhookUrl) {
		try {
			const res = await fetch(input.outboundWebhookUrl, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					channel: input.channel,
					app: input.appName,
					sessionId: input.sessionId,
					content: result.reply,
					text: result.reply,
					agents: result.agents,
					artifacts: result.artifacts,
				}),
			});
			webhookDelivered = res.ok;
		} catch {
			webhookDelivered = false;
		}
	}

	return {
		input,
		result,
		grants: abilityCtx.grants.map((g) => `${g.resourceId}:${g.winningRole}`),
		webhookDelivered,
	};
}

/** Formats a PipelineOutput into the requested HTTP OutputFormat. */
export function formatOutputResponse(out: PipelineOutput): Response {
	const { outputFormat } = out.input;

	if (outputFormat === "markdown" || outputFormat === "text") {
		return new Response(out.result.reply, {
			status: 200,
			headers: {
				"Content-Type":
					outputFormat === "markdown"
						? "text/markdown; charset=utf-8"
						: "text/plain; charset=utf-8",
				"X-Session-Id": out.input.sessionId,
			},
		});
	}

	if (outputFormat === "twiml") {
		const escaped = out.result.reply
			.replace(/&/g, "&amp;")
			.replace(/</g, "&lt;")
			.replace(/>/g, "&gt;");
		const xml = `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escaped}</Message></Response>`;
		return new Response(xml, {
			status: 200,
			headers: { "Content-Type": "application/xml; charset=utf-8" },
		});
	}

	if (outputFormat === "sse") {
		const completionId = `chatcmpl_${Date.now().toString(36)}`;
		const created = Math.floor(Date.now() / 1000);
		const chunks = [
			`data: ${JSON.stringify({
				id: completionId,
				object: "chat.completion.chunk",
				created,
				model: out.input.appName,
				choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }],
			})}\n\n`,
			`data: ${JSON.stringify({
				id: completionId,
				object: "chat.completion.chunk",
				created,
				model: out.input.appName,
				choices: [
					{ index: 0, delta: { content: out.result.reply }, finish_reason: null },
				],
			})}\n\n`,
			`data: ${JSON.stringify({
				id: completionId,
				object: "chat.completion.chunk",
				created,
				model: out.input.appName,
				choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
			})}\n\n`,
			`data: [DONE]\n\n`,
		];
		return new Response(chunks.join(""), {
			status: 200,
			headers: {
				"Content-Type": "text/event-stream; charset=utf-8",
				"Cache-Control": "no-cache",
				"X-Session-Id": out.input.sessionId,
			},
		});
	}

	return Response.json(
		{
			channel: out.input.channel,
			app: out.input.appName,
			sessionId: out.input.sessionId,
			reply: out.result.reply,
			agents: out.result.agents,
			toolCalls: out.result.toolCalls,
			artifacts: out.result.artifacts,
			grants: out.grants,
			...(out.webhookDelivered !== undefined
				? { webhookDelivered: out.webhookDelivered }
				: {}),
		},
		{ headers: { "X-Session-Id": out.input.sessionId } },
	);
}
