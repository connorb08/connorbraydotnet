import type { ChatTurnResult } from "@agent-stack/auth";
import { asJsonObject } from "./input";

export type { ChatTurnResult };

const ADK_API_URL = (
	process.env.ADK_API_URL || "http://core-agent.agent-stack.svc.cluster.local:8080"
).replace(/\/+$/, "");

export interface AdkRunEvent {
	author?: string;
	content?: {
		role?: string;
		parts?: Array<{
			text?: string;
			functionCall?: { name?: string; args?: Record<string, unknown> };
			functionResponse?: { name?: string; response?: Record<string, unknown> };
		}>;
	};
}

export async function listAdkApps(): Promise<string[]> {
	try {
		const res = await fetch(`${ADK_API_URL}/api/list-apps`);
		if (!res.ok) return [];
		const data = (await res.json()) as unknown;
		return Array.isArray(data) ? data.map(String) : [];
	} catch {
		return [];
	}
}

export async function runAdkTurn(input: {
	appName: string;
	userId: string;
	sessionId: string;
	message: string;
}): Promise<ChatTurnResult> {
	// Ensure session exists (idempotent)
	await fetch(
		`${ADK_API_URL}/api/apps/${encodeURIComponent(input.appName)}/users/${encodeURIComponent(input.userId)}/sessions/${encodeURIComponent(input.sessionId)}`,
		{
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: "{}",
		},
	).catch(() => {});

	const res = await fetch(`${ADK_API_URL}/api/run`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({
			appName: input.appName,
			userId: input.userId,
			sessionId: input.sessionId,
			newMessage: {
				role: "user",
				parts: [{ text: input.message }],
			},
		}),
	});

	if (!res.ok) {
		const errText = await res.text();
		throw new Error(`ADK returned HTTP ${res.status}: ${errText.slice(0, 300)}`);
	}

	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- JSON boundary: /api/run returns core-agent's own event list; AdkRunEvent mirrors it and every field is optional.
	const events = (await res.json()) as AdkRunEvent[];
	const agents = new Set<string>();
	const toolCalls: ChatTurnResult["toolCalls"] = [];
	const artifacts: ChatTurnResult["artifacts"] = [];
	const texts: string[] = [];

	for (const ev of events) {
		if (ev.author && ev.author !== "user") agents.add(ev.author);
		const parts = ev.content?.parts || [];
		let hasTool = false;
		const partTexts: string[] = [];
		for (const p of parts) {
			if (p.functionCall?.name) {
				hasTool = true;
				toolCalls.push({
					author: ev.author || "agent",
					tool: p.functionCall.name,
					args: p.functionCall.args,
				});
			}
			if (p.functionResponse?.name) {
				hasTool = true;
				if (p.functionResponse.name === "save_artifact" && p.functionResponse.response) {
					const r = p.functionResponse.response;
					if (typeof r.filename === "string") {
						artifacts.push({
							filename: r.filename,
							downloadUrl: `/api/artifacts/${encodeURIComponent(input.appName)}/${encodeURIComponent(input.userId)}/${encodeURIComponent(input.sessionId)}/${encodeURIComponent(r.filename)}`,
							spaceUrl: typeof r.space_url === "string" ? r.space_url : undefined,
						});
					}
				}
			}
			if (p.text) partTexts.push(p.text);
		}
		const joined = partTexts.join("").trim();
		if (joined && !hasTool) {
			texts.push(joined);
		}
	}

	return {
		reply: texts.join("\n\n") || "(Completed with no text output)",
		agents: [...agents],
		toolCalls,
		artifacts,
	};
}

export async function proxyArtifactDownload(
	appName: string,
	userId: string,
	sessionId: string,
	filename: string,
): Promise<Response> {
	const upstream = await fetch(
		`${ADK_API_URL}/api/apps/${encodeURIComponent(appName)}/users/${encodeURIComponent(userId)}/sessions/${encodeURIComponent(sessionId)}/artifacts/${encodeURIComponent(filename)}`,
	);
	if (!upstream.ok) {
		return new Response(`Artifact not found (${upstream.status})`, {
			status: upstream.status,
		});
	}
	// ADK artifact endpoint may return JSON Part `{inlineData:{data,mimeType}}` or raw bytes
	const ct = upstream.headers.get("content-type") || "";
	if (ct.includes("application/json")) {
		const parsed = asJsonObject(await upstream.json());
		const inlineData = asJsonObject(parsed.inlineData);
		if (typeof inlineData.data === "string" && inlineData.data) {
			const buf = Buffer.from(inlineData.data, "base64");
			const mimeType = typeof inlineData.mimeType === "string" ? inlineData.mimeType : "";
			return new Response(buf, {
				headers: {
					"Content-Type": mimeType || "application/octet-stream",
					"Content-Disposition": `attachment; filename="${filename.replace(/"/g, "")}"`,
				},
			});
		}
		if (typeof parsed.text === "string") {
			return new Response(parsed.text, {
				headers: {
					"Content-Type": "text/plain; charset=utf-8",
					"Content-Disposition": `attachment; filename="${filename.replace(/"/g, "")}"`,
				},
			});
		}
	}
	return new Response(upstream.body, {
		headers: {
			"Content-Type": ct || "application/octet-stream",
			"Content-Disposition": `attachment; filename="${filename.replace(/"/g, "")}"`,
		},
	});
}
