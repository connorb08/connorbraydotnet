import type { WorkspaceLoader } from "../workspace/loader.ts";
import type { Content } from "@google/genai";
import { partBytes } from "../artifacts/store.ts";
import {
	AdkBuilderStore,
	getAdkDevtoolsVersion,
	navigateToAgentNode,
	renderAgentGraphAsDot,
	serializeAppInfo,
	serveAdkDevUiRequest,
} from "./adk_ui.ts";
import {
	Runner,
	StreamingMode,
	getFunctionCalls,
	getFunctionResponses,
	type BaseArtifactService,
	type BaseMemoryService,
	type BaseSessionService,
} from "@google/adk";

export interface ServerDeps {
	loader: WorkspaceLoader;
	sessionService: BaseSessionService;
	memoryService?: BaseMemoryService;
	artifactService?: BaseArtifactService;
	host?: string;
	port?: number;
}

interface RunRequestBody {
	appName?: string;
	app_name?: string;
	userId?: string;
	user_id?: string;
	sessionId?: string;
	session_id?: string;
	newMessage?: Content;
	new_message?: Content;
	streaming?: boolean;
	stateDelta?: Record<string, unknown>;
	state_delta?: Record<string, unknown>;
}

const CORS_HEADERS: Record<string, string> = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
	"Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function jsonResponse(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			"Content-Type": "application/json; charset=utf-8",
			...CORS_HEADERS,
		},
	});
}

function textResponse(
	text: string,
	status = 200,
	contentType = "text/plain; charset=utf-8",
): Response {
	return new Response(text, {
		status,
		headers: {
			"Content-Type": contentType,
			...CORS_HEADERS,
		},
	});
}

function errorResponse(message: string, status = 400): Response {
	return jsonResponse({ error: message }, status);
}

/**
 * Creates the Fetch API request handler for ADK-compatible REST endpoints (`/api/*` & root)
 * and Google's official Angular ADK Dev UI (`/dev-ui/`, with `/ui/` & `/` redirecting there).
 */
export function createFetchHandler(
	deps: Omit<ServerDeps, "host" | "port">,
): (req: Request) => Promise<Response> {
	const { loader, sessionService, memoryService, artifactService } = deps;
	const builderStore = new AdkBuilderStore();
	let telemetryEnabled = false;

	return async function fetch(req: Request): Promise<Response> {
		if (req.method === "OPTIONS") {
			return new Response(null, { status: 204, headers: CORS_HEADERS });
		}

		const url = new URL(req.url);
		const pathname = url.pathname;

		try {
			// Health checks
			if (req.method === "GET" && (pathname === "/healthz" || pathname === "/health")) {
				return jsonResponse({ status: "ok", apps: builderStore.listApps(loader) });
			}

			// Google ADK Dev UI static assets (/dev-ui/*) + redirects from / and /ui/
			if (req.method === "GET" || req.method === "HEAD") {
				const uiRes = serveAdkDevUiRequest(pathname, url, CORS_HEADERS);
				if (uiRes) return uiRes;
			}

			// Normalize optional `/api` prefix so both `/api/list-apps` and `/list-apps` work
			const apiPath = pathname.startsWith("/api/")
				? pathname.slice("/api".length)
				: pathname;

			// Telemetry preference (prevents ADK Dev UI consent dialog from re-opening on every reload)
			if (apiPath === "/config/telemetry") {
				if (req.method === "GET") {
					return jsonResponse({ telemetry: telemetryEnabled });
				}
				if (req.method === "POST") {
					const body = await safeJson(req);
					if (isObject(body) && typeof body.telemetry === "boolean") {
						telemetryEnabled = body.telemetry;
					}
					return jsonResponse({ telemetry: telemetryEnabled });
				}
			}

			// GET /version
			if (req.method === "GET" && apiPath === "/version") {
				return jsonResponse({ version: getAdkDevtoolsVersion() });
			}

			// GET /list-apps (includes workspace apps + unsaved Builder drafts)
			if (req.method === "GET" && apiPath === "/list-apps") {
				return jsonResponse(builderStore.listApps(loader));
			}

			// -------------------------------------------------------------------
			// ADK Visual Agent Builder endpoints (/dev/apps/:appName/builder*)
			// -------------------------------------------------------------------
			const builderGetMatch = apiPath.match(/^\/dev\/apps\/([^/]+)\/builder\/?$/);
			if (builderGetMatch && req.method === "GET") {
				const appName = decodeURIComponent(builderGetMatch[1]);
				const tmp = url.searchParams.get("tmp") === "true";
				const filePath = url.searchParams.get("file_path") ?? undefined;
				const yamlText = builderStore.getBuilderYaml(loader, appName, { tmp, filePath });
				if (yamlText === null) {
					return errorResponse(`builder config not found for ${appName}`, 404);
				}
				return textResponse(yamlText, 200, "text/plain; charset=utf-8");
			}

			const builderSaveMatch = apiPath.match(/^\/dev\/apps\/([^/]+)\/builder\/save\/?$/);
			if (builderSaveMatch && req.method === "POST") {
				const appName = decodeURIComponent(builderSaveMatch[1]);
				const tmp = url.searchParams.get("tmp") === "true";
				const formData = await req.formData();
				await builderStore.saveFromFormData(loader, appName, formData, tmp);
				return jsonResponse(true);
			}

			const builderCancelMatch = apiPath.match(
				/^\/dev\/apps\/([^/]+)\/builder\/cancel\/?$/,
			);
			if (builderCancelMatch && req.method === "POST") {
				const appName = decodeURIComponent(builderCancelMatch[1]);
				builderStore.cancel(appName);
				return jsonResponse(true);
			}

			// -------------------------------------------------------------------
			// ADK App Info & Graphviz DOT endpoints
			// -------------------------------------------------------------------
			const buildGraphMatch = apiPath.match(/^\/dev\/apps\/([^/]+)\/build_graph\/?$/);
			if (buildGraphMatch && req.method === "GET") {
				const appName = decodeURIComponent(buildGraphMatch[1]);
				const rootAgent = builderStore.loadAgentOrDraft(loader, appName);
				return jsonResponse(serializeAppInfo(appName, rootAgent));
			}

			const buildGraphImageMatch = apiPath.match(
				/^\/dev\/apps\/([^/]+)\/build_graph_image\/?$/,
			);
			if (buildGraphImageMatch && req.method === "GET") {
				const appName = decodeURIComponent(buildGraphImageMatch[1]);
				const rootAgent = builderStore.loadAgentOrDraft(loader, appName);
				const darkMode = url.searchParams.get("dark_mode") === "true";
				const nodePath = url.searchParams.get("node") ?? "";
				const target = nodePath ? navigateToAgentNode(rootAgent, nodePath) : rootAgent;
				if (!target) {
					return errorResponse(`Node not found: ${nodePath}`, 404);
				}
				const dotSrc = renderAgentGraphAsDot(target, { darkMode });
				return jsonResponse({
					[nodePath]: { dotSrc },
					dotSrc,
				});
			}

			// Event execution graph: GET /apps/:app/users/:user/sessions/:session/events/:event/graph
			const eventGraphMatch = apiPath.match(
				/^\/apps\/([^/]+)\/users\/([^/]+)\/sessions\/([^/]+)\/events\/([^/]+)\/graph\/?$/,
			);
			if (eventGraphMatch && req.method === "GET") {
				const appName = decodeURIComponent(eventGraphMatch[1]);
				const userId = decodeURIComponent(eventGraphMatch[2]);
				const sessionId = decodeURIComponent(eventGraphMatch[3]);
				const eventId = decodeURIComponent(eventGraphMatch[4]);

				const session = await sessionService.getSession({ appName, userId, sessionId });
				if (!session) return errorResponse(`Session not found: ${sessionId}`, 404);
				const event = (session.events || []).find((e) => e.id === eventId);
				if (!event) return errorResponse(`Event not found: ${eventId}`, 404);

				const rootAgent = builderStore.loadAgentOrDraft(loader, appName);
				const highlights: Array<[string, string]> = [];
				const fnCalls = getFunctionCalls(event);
				const fnResponses = getFunctionResponses(event);
				if (fnCalls.length > 0) {
					for (const fc of fnCalls) {
						if (fc.name) highlights.push([event.author || "", fc.name]);
					}
				} else if (fnResponses.length > 0) {
					for (const fr of fnResponses) {
						if (fr.name) highlights.push([fr.name, event.author || ""]);
					}
				} else if (event.author) {
					highlights.push([event.author, ""]);
				}

				const dotSrc = renderAgentGraphAsDot(rootAgent, { highlights });
				return jsonResponse({ dotSrc });
			}

			// Debug traces & Evals stubs (keep ADK Dev UI tabs error-free)
			if (
				req.method === "GET" &&
				(/^\/(?:dev\/apps\/[^/]+\/)?debug\/trace\/session\/[^/]+\/?$/.test(apiPath) ||
					/^\/(?:dev\/)?apps\/[^/]+\/(?:eval_sets|eval_results|eval_metrics)\/?$/.test(
						apiPath,
					))
			) {
				return jsonResponse([]);
			}

			if (
				req.method === "GET" &&
				/^\/(?:dev\/apps\/[^/]+\/)?debug\/trace\/[^/]+\/?$/.test(apiPath)
			) {
				return errorResponse("Trace not found", 404);
			}

			// POST /run & POST /run_sse
			if (req.method === "POST" && (apiPath === "/run" || apiPath === "/run_sse")) {
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- client JSON body (ADK run API shape); required fields are checked below.
				const body = (await req.json()) as RunRequestBody;
				const appName = body.appName ?? body.app_name ?? loader.rootAgentName();
				const userId = body.userId ?? body.user_id ?? "user";
				const sessionId = body.sessionId ?? body.session_id;
				const newMessage = body.newMessage ?? body.new_message;
				const stateDelta = body.stateDelta ?? body.state_delta;

				if (!appName) return errorResponse("appName is required", 400);
				if (!sessionId) return errorResponse("sessionId is required", 400);
				if (!newMessage) return errorResponse("newMessage is required", 400);

				// Graceful response when ADK UI's optional Builder Assistant sidebar connects
				if (appName === "__adk_agent_builder_assistant") {
					const infoEvent = {
						id: crypto.randomUUID(),
						author: appName,
						timestamp: Date.now() / 1000,
						content: {
							role: "model",
							parts: [
								{
									text: "Visual Agent Builder canvas is active. Edit nodes, instructions, sub-agents, and models directly on the canvas and click Save to write changes to your workspace Markdown files.",
								},
							],
						},
					};
					if (apiPath === "/run_sse") {
						return new Response(`data: ${JSON.stringify(infoEvent)}\n\n`, {
							status: 200,
							headers: {
								"Content-Type": "text/event-stream; charset=utf-8",
								"Cache-Control": "no-cache",
								...CORS_HEADERS,
							},
						});
					}
					return jsonResponse([infoEvent]);
				}

				const agent = builderStore.loadAgentOrDraft(loader, appName);
				const runner = new Runner({
					appName,
					agent,
					sessionService,
					memoryService,
					artifactService,
					autoCreateSession: true,
				});

				if (apiPath === "/run_sse") {
					const streamingMode = body.streaming ? StreamingMode.SSE : StreamingMode.NONE;
					const encoder = new TextEncoder();
					const stream = new ReadableStream({
						async start(controller) {
							try {
								for await (const event of runner.runAsync({
									userId,
									sessionId,
									newMessage,
									stateDelta,
									runConfig: { streamingMode },
								})) {
									controller.enqueue(
										encoder.encode(`data: ${JSON.stringify(event)}\n\n`),
									);
								}
							} catch (err) {
								const errPayload = {
									error: err instanceof Error ? err.message : String(err),
								};
								controller.enqueue(
									encoder.encode(`data: ${JSON.stringify(errPayload)}\n\n`),
								);
							} finally {
								controller.close();
							}
						},
					});
					return new Response(stream, {
						status: 200,
						headers: {
							"Content-Type": "text/event-stream; charset=utf-8",
							"Cache-Control": "no-cache",
							Connection: "keep-alive",
							...CORS_HEADERS,
						},
					});
				}

				const events = [];
				for await (const event of runner.runAsync({
					userId,
					sessionId,
					newMessage,
					stateDelta,
				})) {
					events.push(event);
				}
				return jsonResponse(events);
			}

			// Session routes: /apps/:app/users/:user/sessions...
			const sessionListMatch = apiPath.match(
				/^\/apps\/([^/]+)\/users\/([^/]+)\/sessions\/?$/,
			);
			if (sessionListMatch) {
				const appName = decodeURIComponent(sessionListMatch[1]);
				const userId = decodeURIComponent(sessionListMatch[2]);

				if (req.method === "GET") {
					const resp = await sessionService.listSessions({ appName, userId });
					return jsonResponse(resp.sessions);
				}
				if (req.method === "POST") {
					// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- client JSON body (ADK session API shape), passed through to the session service.
					const body = (await safeJson(req)) as {
						state?: Record<string, unknown>;
						sessionId?: string;
					} | null;
					const session = await sessionService.createSession({
						appName,
						userId,
						sessionId: body?.sessionId,
						state: body?.state,
					});
					return jsonResponse(session);
				}
			}

			const sessionItemMatch = apiPath.match(
				/^\/apps\/([^/]+)\/users\/([^/]+)\/sessions\/([^/]+)\/?$/,
			);
			if (sessionItemMatch) {
				const appName = decodeURIComponent(sessionItemMatch[1]);
				const userId = decodeURIComponent(sessionItemMatch[2]);
				const sessionId = decodeURIComponent(sessionItemMatch[3]);

				if (req.method === "GET") {
					const session = await sessionService.getSession({ appName, userId, sessionId });
					if (!session) return errorResponse("session not found", 404);
					return jsonResponse(session);
				}
				if (req.method === "POST") {
					const existing = await sessionService.getSession({
						appName,
						userId,
						sessionId,
					});
					if (existing) return jsonResponse(existing);
					// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- client JSON body (ADK session API shape), passed through to the session service.
					const body = (await safeJson(req)) as {
						state?: Record<string, unknown>;
					} | null;
					const session = await sessionService.createSession({
						appName,
						userId,
						sessionId,
						state: body?.state,
					});
					return jsonResponse(session);
				}
				if (req.method === "DELETE") {
					await sessionService.deleteSession({ appName, userId, sessionId });
					return new Response(null, { status: 204, headers: CORS_HEADERS });
				}
			}

			// List artifacts: GET /apps/:app/users/:user/sessions/:session/artifacts
			const artifactListMatch = apiPath.match(
				/^\/apps\/([^/]+)\/users\/([^/]+)\/sessions\/([^/]+)\/artifacts\/?$/,
			);
			if (artifactListMatch && req.method === "GET") {
				if (!artifactService) return jsonResponse([]);
				const appName = decodeURIComponent(artifactListMatch[1]);
				const userId = decodeURIComponent(artifactListMatch[2]);
				const sessionId = decodeURIComponent(artifactListMatch[3]);
				const keys = await artifactService.listArtifactKeys({
					appName,
					userId,
					sessionId,
				});
				return jsonResponse(keys);
			}

			// Artifact versions: GET /apps/:app/users/:user/sessions/:session/artifacts/:name/versions
			const artifactVersionsMatch = apiPath.match(
				/^\/apps\/([^/]+)\/users\/([^/]+)\/sessions\/([^/]+)\/artifacts\/([^/]+)\/versions\/?$/,
			);
			if (artifactVersionsMatch && req.method === "GET") {
				if (!artifactService) return jsonResponse([]);
				const appName = decodeURIComponent(artifactVersionsMatch[1]);
				const userId = decodeURIComponent(artifactVersionsMatch[2]);
				const sessionId = decodeURIComponent(artifactVersionsMatch[3]);
				const filename = decodeURIComponent(artifactVersionsMatch[4]);
				const versions = await artifactService.listVersions({
					appName,
					userId,
					sessionId,
					filename,
				});
				return jsonResponse(versions);
			}

			// Artifact specific version (JSON Part for ADK Dev UI):
			// GET /apps/:app/users/:user/sessions/:session/artifacts/:name/versions/:version
			const artifactVersionItemMatch = apiPath.match(
				/^\/apps\/([^/]+)\/users\/([^/]+)\/sessions\/([^/]+)\/artifacts\/([^/]+)\/versions\/([^/]+)\/?$/,
			);
			if (artifactVersionItemMatch && req.method === "GET") {
				if (!artifactService) return errorResponse("artifact service not enabled", 404);
				const appName = decodeURIComponent(artifactVersionItemMatch[1]);
				const userId = decodeURIComponent(artifactVersionItemMatch[2]);
				const sessionId = decodeURIComponent(artifactVersionItemMatch[3]);
				const filename = decodeURIComponent(artifactVersionItemMatch[4]);
				const version = Number.parseInt(artifactVersionItemMatch[5], 10);
				const part = await artifactService.loadArtifact({
					appName,
					userId,
					sessionId,
					filename,
					version: Number.isFinite(version) ? version : undefined,
				});
				if (!part) return errorResponse("artifact not found", 404);
				return jsonResponse(part);
			}

			// Download artifact: GET /apps/:app/users/:user/sessions/:session/artifacts/:name
			const artifactItemMatch = apiPath.match(
				/^\/apps\/([^/]+)\/users\/([^/]+)\/sessions\/([^/]+)\/artifacts\/([^/]+)$/,
			);
			if (artifactItemMatch && req.method === "GET") {
				if (!artifactService) return errorResponse("artifact service not enabled", 404);
				const appName = decodeURIComponent(artifactItemMatch[1]);
				const userId = decodeURIComponent(artifactItemMatch[2]);
				const sessionId = decodeURIComponent(artifactItemMatch[3]);
				const filename = decodeURIComponent(artifactItemMatch[4]);
				const versionParam = url.searchParams.get("version");
				const version =
					versionParam !== null ? Number.parseInt(versionParam, 10) : undefined;

				const part = await artifactService.loadArtifact({
					appName,
					userId,
					sessionId,
					filename,
					version: Number.isFinite(version) ? version : undefined,
				});
				if (!part) return errorResponse("artifact not found", 404);

				const { data, mimeType } = partBytes(part);
				if (!data) return errorResponse("artifact has no content", 404);

				return new Response(Buffer.from(data), {
					status: 200,
					headers: {
						"Content-Type": mimeType || "application/octet-stream",
						"Content-Disposition": `inline; filename="${filename.replace(/"/g, "")}"`,
						...CORS_HEADERS,
					},
				});
			}

			return errorResponse("not found", 404);
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			const status = message.includes("not found") ? 404 : 500;
			return errorResponse(message, status);
		}
	};
}

/**
 * Starts the Bun HTTP server exposing ADK-compatible REST endpoints (`/api/*` & root)
 * and Google's official ADK Dev UI at `/dev-ui/` (with `/ui/` redirecting there).
 */
export function startServer(deps: ServerDeps): ReturnType<typeof Bun.serve> {
	const host = deps.host ?? "0.0.0.0";
	const port = deps.port ?? 8080;
	return Bun.serve({
		hostname: host,
		port,
		fetch: createFetchHandler(deps),
	});
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

async function safeJson(req: Request): Promise<unknown> {
	try {
		const text = await req.text();
		if (!text.trim()) return null;
		return JSON.parse(text);
	} catch {
		return null;
	}
}
