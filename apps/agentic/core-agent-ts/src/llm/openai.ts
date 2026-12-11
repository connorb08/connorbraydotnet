import type { Config } from "../config/config.ts";
import {
	BaseLlm,
	Gemini,
	type BaseLlmConnection,
	type LlmRequest,
	type LlmResponse,
} from "@google/adk";
import {
	FinishReason,
	type Content,
	type Part,
	type Schema,
	type Tool,
} from "@google/genai";

/**
 * Creates an ADK BaseLlm backed by either an OpenAI-compatible HTTP endpoint
 * (OpenAI, OpenRouter, Gemini OpenAI-compat, local Ollama) or the native
 * Google Gemini SDK when LLM_PROVIDER=gemini.
 */
export function createModel(cfg: Config): BaseLlm {
	if (cfg.llmProvider === "gemini") {
		return new Gemini({
			model: cfg.llmModel,
			apiKey: cfg.llmApiKey || undefined,
		});
	}
	return new OpenAICompatModel(
		cfg.llmBaseUrl,
		cfg.llmApiKey,
		cfg.llmModel,
		cfg.httpTimeoutMs,
	);
}

// --- OpenAI Chat Completions wire types ---

interface OaiRequest {
	model: string;
	messages: OaiMessage[];
	tools?: OaiTool[];
	temperature?: number;
	max_tokens?: number;
	stream?: boolean;
}

interface OaiMessage {
	role: string;
	content?: string;
	tool_call_id?: string;
	name?: string;
	tool_calls?: OaiToolCall[];
}

interface OaiTool {
	type: "function";
	function: {
		name: string;
		description?: string;
		parameters?: unknown;
	};
}

interface OaiToolCall {
	index?: number;
	id?: string;
	type?: string;
	function: {
		name?: string;
		arguments?: string;
	};
}

interface OaiResponse {
	choices?: Array<{
		message?: {
			role?: string;
			content?: string | null;
			tool_calls?: OaiToolCall[];
		};
		finish_reason?: string | null;
	}>;
	usage?: {
		prompt_tokens?: number;
		completion_tokens?: number;
		total_tokens?: number;
	};
}

interface OaiStreamChunk {
	choices?: Array<{
		delta?: {
			role?: string;
			content?: string | null;
			tool_calls?: OaiToolCall[];
		};
		finish_reason?: string | null;
	}>;
}

/**
 * Implements Google ADK's BaseLlm against any OpenAI Chat Completions
 * compatible API (/chat/completions).
 */
export class OpenAICompatModel extends BaseLlm {
	static override readonly supportedModels: Array<string | RegExp> = [/.*/];

	private readonly baseUrl: string;
	private readonly apiKey: string;
	private readonly timeoutMs: number;

	constructor(baseUrl: string, apiKey: string, modelName: string, timeoutMs = 90_000) {
		super({ model: modelName });
		this.baseUrl = baseUrl.replace(/\/+$/, "");
		this.apiKey = apiKey;
		this.timeoutMs = timeoutMs;
	}

	override async *generateContentAsync(
		llmRequest: LlmRequest,
		stream = false,
		abortSignal?: AbortSignal,
	): AsyncGenerator<LlmResponse, void> {
		const payload = this.buildChatRequest(llmRequest, stream);
		const endpoint = `${this.baseUrl}/chat/completions`;

		const headers: Record<string, string> = {
			"Content-Type": "application/json",
		};
		if (this.apiKey) {
			headers["Authorization"] = `Bearer ${this.apiKey}`;
		}

		const controller = new AbortController();
		const timer = setTimeout(
			() =>
				controller.abort(new Error(`LLM request timed out after ${this.timeoutMs}ms`)),
			this.timeoutMs,
		);
		const onAbort = () => controller.abort(abortSignal?.reason);
		abortSignal?.addEventListener("abort", onAbort, { once: true });

		let resp: Response;
		try {
			resp = await fetch(endpoint, {
				method: "POST",
				headers,
				body: JSON.stringify(payload),
				signal: controller.signal,
			});
		} catch (err) {
			clearTimeout(timer);
			abortSignal?.removeEventListener("abort", onAbort);
			throw new Error(
				`call upstream llm ${endpoint}: ${err instanceof Error ? err.message : String(err)}`,
				{ cause: err },
			);
		}

		try {
			if (!resp.ok) {
				const errBody = (await resp.text()).slice(0, 4096).trim();
				throw new Error(`upstream llm returned HTTP ${resp.status}: ${errBody}`);
			}

			if (stream) {
				yield* this.consumeStream(resp);
			} else {
				yield await this.consumeJson(resp);
			}
		} finally {
			clearTimeout(timer);
			abortSignal?.removeEventListener("abort", onAbort);
		}
	}

	override async connect(_llmRequest: LlmRequest): Promise<BaseLlmConnection> {
		throw new Error("OpenAICompatModel does not support bidirectional live connections");
	}

	buildChatRequest(req: LlmRequest, stream: boolean): OaiRequest {
		const modelName = req.model && req.model.trim() !== "" ? req.model : this.model;
		const messages: OaiMessage[] = [];

		// System instruction from ADK agent config
		const sysInstruction = req.config?.systemInstruction;
		if (sysInstruction) {
			const sysText = extractSystemInstructionText(sysInstruction);
			if (sysText) {
				messages.push({ role: "system", content: sysText });
			}
		}

		// Track synthesized tool call IDs so tool responses correlate cleanly
		let callCounter = 0;
		const pendingCallIds = new Map<string, string[]>();

		for (const content of req.contents ?? []) {
			if (!content) continue;

			const textParts: string[] = [];
			const toolCalls: OaiToolCall[] = [];
			const toolResponses: OaiMessage[] = [];

			for (const part of content.parts ?? []) {
				if (!part) continue;

				if (typeof part.text === "string" && part.text.length > 0) {
					textParts.push(part.text);
				}

				if (part.functionCall) {
					const fnName = part.functionCall.name ?? "";
					let callId = part.functionCall.id ?? "";
					if (!callId) {
						callCounter++;
						callId = `call_${callCounter}`;
					}
					const queue = pendingCallIds.get(fnName) ?? [];
					queue.push(callId);
					pendingCallIds.set(fnName, queue);

					let argsJson = "{}";
					try {
						const serialized = JSON.stringify(part.functionCall.args ?? {});
						if (serialized && serialized !== "null") {
							argsJson = serialized;
						}
					} catch {
						argsJson = "{}";
					}

					toolCalls.push({
						id: callId,
						type: "function",
						function: {
							name: fnName,
							arguments: argsJson,
						},
					});
				}

				if (part.functionResponse) {
					const fnName = part.functionResponse.name ?? "";
					let callId = part.functionResponse.id ?? "";
					if (!callId) {
						const queued = pendingCallIds.get(fnName)?.shift();
						if (queued !== undefined) {
							callId = queued;
						} else {
							callCounter++;
							callId = `call_${callCounter}`;
						}
					}

					let respJson: string;
					try {
						respJson = JSON.stringify(part.functionResponse.response ?? {});
					} catch {
						respJson = '{"error":"failed to serialize tool response"}';
					}

					toolResponses.push({
						role: "tool",
						tool_call_id: callId,
						name: fnName,
						content: respJson,
					});
				}
			}

			if (toolResponses.length > 0) {
				messages.push(...toolResponses);
			}

			if (textParts.length > 0 || toolCalls.length > 0) {
				let role = mapRole(content.role ?? "user");
				if (toolCalls.length > 0) {
					role = "assistant";
				}
				const msg: OaiMessage = { role };
				if (textParts.length > 0) {
					msg.content = textParts.join("\n");
				}
				if (toolCalls.length > 0) {
					msg.tool_calls = toolCalls;
				}
				messages.push(msg);
			}
		}

		const out: OaiRequest = {
			model: modelName,
			messages,
			stream,
		};

		if (req.config) {
			if (typeof req.config.temperature === "number") {
				out.temperature = req.config.temperature;
			}
			if (
				typeof req.config.maxOutputTokens === "number" &&
				req.config.maxOutputTokens > 0
			) {
				out.max_tokens = req.config.maxOutputTokens;
			}
			const tools = convertTools(req.config.tools?.filter(hasFunctionDeclarations));
			if (tools.length > 0) {
				out.tools = tools;
			}
		}

		return out;
	}

	private async consumeJson(resp: Response): Promise<LlmResponse> {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- untyped JSON from the OpenAI-compatible wire API; fields are optional-chained below.
		const parsed = (await resp.json()) as OaiResponse;
		if (!parsed.choices || parsed.choices.length === 0) {
			throw new Error("upstream llm returned zero choices");
		}

		const choice = parsed.choices[0];
		const parts: Part[] = [];
		if (choice.message?.content) {
			parts.push({ text: choice.message.content });
		}
		for (const tc of choice.message?.tool_calls ?? []) {
			parts.push({
				functionCall: {
					id: tc.id,
					name: tc.function?.name ?? "",
					args: parseJsonArgs(tc.function?.arguments ?? ""),
				},
			});
		}

		const llmResp: LlmResponse = {
			content: {
				role: "model",
				parts,
			},
			turnComplete: true,
			finishReason: mapFinishReason(choice.finish_reason ?? ""),
		};

		if (parsed.usage) {
			llmResp.usageMetadata = {
				promptTokenCount: parsed.usage.prompt_tokens,
				candidatesTokenCount: parsed.usage.completion_tokens,
				totalTokenCount: parsed.usage.total_tokens,
			};
		}

		return llmResp;
	}

	private async *consumeStream(resp: Response): AsyncGenerator<LlmResponse, void> {
		if (!resp.body) {
			throw new Error("upstream llm stream returned empty body");
		}

		const reader = resp.body.getReader();
		const decoder = new TextDecoder();
		let buffer = "";
		let fullText = "";

		const accTools = new Map<number, { id: string; name: string; args: string }>();
		const toolOrder: number[] = [];
		let finishReason = "";

		const processLine = (rawLine: string): LlmResponse | "DONE" | null => {
			const line = rawLine.trim();
			if (!line || line.startsWith(":") || !line.startsWith("data:")) {
				return null;
			}
			const data = line.slice("data:".length).trim();
			if (data === "[DONE]") {
				return "DONE";
			}

			let chunk: OaiStreamChunk;
			try {
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- untyped SSE JSON from the OpenAI-compatible wire API; fields are optional-chained below.
				chunk = JSON.parse(data) as OaiStreamChunk;
			} catch {
				return null;
			}
			if (!chunk.choices || chunk.choices.length === 0) {
				return null;
			}

			const choice = chunk.choices[0];
			if (choice.finish_reason) {
				finishReason = choice.finish_reason;
			}

			const deltaToolCalls = choice.delta?.tool_calls ?? [];
			for (let i = 0; i < deltaToolCalls.length; i++) {
				const tc = deltaToolCalls[i];
				const idx = typeof tc.index === "number" ? tc.index : i;
				let acc = accTools.get(idx);
				if (!acc) {
					acc = { id: "", name: "", args: "" };
					accTools.set(idx, acc);
					toolOrder.push(idx);
				}
				if (tc.id) acc.id = tc.id;
				if (tc.function?.name) acc.name = tc.function.name;
				if (tc.function?.arguments) acc.args += tc.function.arguments;
			}

			if (choice.delta?.content) {
				fullText += choice.delta.content;
				return {
					content: {
						role: "model",
						parts: [{ text: choice.delta.content }],
					},
					partial: true,
				};
			}
			return null;
		};

		try {
			let done = false;
			while (!done) {
				// oxlint-disable-next-line no-await-in-loop -- stream chunks must be read in order
				const { value, done: readerDone } = await reader.read();
				if (readerDone) break;

				buffer += decoder.decode(value, { stream: true });
				let newlineIdx = buffer.indexOf("\n");
				while (newlineIdx !== -1) {
					const line = buffer.slice(0, newlineIdx);
					buffer = buffer.slice(newlineIdx + 1);
					const result = processLine(line);
					if (result === "DONE") {
						done = true;
						break;
					}
					if (result) {
						yield result;
					}
					newlineIdx = buffer.indexOf("\n");
				}
			}

			if (!done && buffer.trim()) {
				const result = processLine(buffer);
				if (result && result !== "DONE") {
					yield result;
				}
			}
		} finally {
			reader.releaseLock();
		}

		const finalParts: Part[] = [];
		if (fullText.length > 0) {
			finalParts.push({ text: fullText });
		}
		for (const idx of toolOrder) {
			const acc = accTools.get(idx);
			if (!acc) continue;
			finalParts.push({
				functionCall: {
					id: acc.id,
					name: acc.name,
					args: parseJsonArgs(acc.args),
				},
			});
		}

		yield {
			content: {
				role: "model",
				parts: finalParts,
			},
			partial: false,
			turnComplete: true,
			finishReason: mapFinishReason(finishReason),
		};
	}
}

export function convertTools(tools?: Tool[]): OaiTool[] {
	const result: OaiTool[] = [];
	if (!tools) return result;

	for (const t of tools) {
		if (!t?.functionDeclarations) continue;
		for (const fn of t.functionDeclarations) {
			if (!fn?.name) continue;
			let params: unknown;
			if (fn.parametersJsonSchema) {
				params = fn.parametersJsonSchema;
			} else if (fn.parameters) {
				params = convertGenaiSchema(fn.parameters);
			} else {
				params = { type: "object", properties: {} };
			}
			result.push({
				type: "function",
				function: {
					name: fn.name,
					description: fn.description,
					parameters: params,
				},
			});
		}
	}
	return result;
}

export function convertGenaiSchema(s: Schema): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	if (s.type) {
		out.type = s.type.toLowerCase();
	}
	if (s.description) {
		out.description = s.description;
	}
	if (s.enum && s.enum.length > 0) {
		out.enum = s.enum;
	}
	if (s.properties && Object.keys(s.properties).length > 0) {
		const props: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(s.properties)) {
			props[k] = convertGenaiSchema(v);
		}
		out.properties = props;
	}
	if (s.required && s.required.length > 0) {
		out.required = s.required;
	}
	if (s.items) {
		out.items = convertGenaiSchema(s.items);
	}
	return out;
}

function extractSystemInstructionText(sys: unknown): string {
	if (typeof sys === "string") {
		return sys;
	}
	if (Array.isArray(sys)) {
		return sys
			.map((item) => extractSystemInstructionText(item))
			.filter(Boolean)
			.join("\n");
	}
	if (sys && typeof sys === "object") {
		const c = sys as Content & { text?: string };
		if (typeof c.text === "string") return c.text;
		if (Array.isArray(c.parts)) {
			return c.parts
				.map((p) => (p && typeof p.text === "string" ? p.text : ""))
				.filter(Boolean)
				.join("\n");
		}
	}
	return "";
}

type AdkToolUnion = NonNullable<NonNullable<LlmRequest["config"]>["tools"]>[number];
type AdkTool = Exclude<AdkToolUnion, { callTool: unknown }>;

function hasFunctionDeclarations(t: AdkToolUnion): t is AdkTool {
	return typeof t === "object" && t !== null && "functionDeclarations" in t;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonArgs(raw: string): Record<string, unknown> {
	const trimmed = raw.trim();
	if (!trimmed) return {};
	try {
		const parsed: unknown = JSON.parse(trimmed);
		if (isPlainObject(parsed)) {
			return parsed;
		}
		return { raw: trimmed };
	} catch {
		return { raw: trimmed };
	}
}

function mapRole(role: string): string {
	switch (role.toLowerCase()) {
		case "model":
		case "assistant":
			return "assistant";
		case "system":
			return "system";
		default:
			return "user";
	}
}

/**
 * @google/adk depends on its own @google/genai major, so its FinishReason enum is
 * nominally distinct from ours even though the string values are identical.
 */
function toAdkFinishReason(reason: FinishReason): LlmResponse["finishReason"] {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- same string enum value across @google/genai majors; ADK does not re-export its copy.
	return reason as unknown as LlmResponse["finishReason"];
}

function mapFinishReason(reason: string): LlmResponse["finishReason"] {
	switch (reason.toLowerCase()) {
		case "stop":
		case "tool_calls":
			return toAdkFinishReason(FinishReason.STOP);
		case "length":
			return toAdkFinishReason(FinishReason.MAX_TOKENS);
		case "content_filter":
			return toAdkFinishReason(FinishReason.SAFETY);
		default:
			return toAdkFinishReason(FinishReason.STOP);
	}
}
