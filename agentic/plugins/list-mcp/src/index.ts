import type { NextFunction, Request, Response } from "express";
import { ListStore } from "./store.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express from "express";
import crypto from "node:crypto";
import { z } from "zod";

type Permission = "read" | "write";

/** Permissions resolved by `authenticate`, keyed by request (avoids mutating `req`). */
const requestPermissions = new WeakMap<Request, Set<Permission>>();

const PORT = Number(process.env.PORT ?? "3002");
const READ_KEY = process.env.LIST_READ_KEY ?? "";
const WRITE_KEY = process.env.LIST_WRITE_KEY ?? "";
const DATA_FILE = process.env.DATA_FILE;

if (!READ_KEY && !WRITE_KEY) {
	console.error(
		"[list-mcp] FATAL: at least one of LIST_READ_KEY or LIST_WRITE_KEY must be set",
	);
	process.exit(1);
}

const store = new ListStore(DATA_FILE);

function timingSafeEquals(a: string, b: string): boolean {
	const bufA = Buffer.from(a, "utf8");
	const bufB = Buffer.from(b, "utf8");
	if (bufA.length !== bufB.length) {
		return false;
	}
	return crypto.timingSafeEqual(bufA, bufB);
}

function extractToken(req: Request): string | null {
	const secretHeader = req.header("x-list-secret");
	if (secretHeader) {
		return secretHeader.trim();
	}

	const authHeader = req.header("authorization");
	if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
		return authHeader.slice(7).trim();
	}

	return null;
}

function resolvePermissions(token: string): Set<Permission> | null {
	if (WRITE_KEY && timingSafeEquals(token, WRITE_KEY)) {
		return new Set<Permission>(["read", "write"]);
	}
	if (READ_KEY && timingSafeEquals(token, READ_KEY)) {
		return new Set<Permission>(["read"]);
	}
	return null;
}

function authenticate(req: Request, res: Response, next: NextFunction): void {
	const token = extractToken(req);
	const permissions = token ? resolvePermissions(token) : null;

	if (!permissions) {
		console.warn(
			`[list-mcp] Rejected unauthorized request to ${req.path} (missing or invalid Authorization / X-List-Secret)`,
		);
		res.status(401).json({
			jsonrpc: "2.0",
			error: {
				code: -32001,
				message: "Unauthorized: valid Bearer token or X-List-Secret header is required",
			},
			id: null,
		});
		return;
	}

	requestPermissions.set(req, permissions);
	next();
}

function createListMcpServer(permissions: Set<Permission>): McpServer {
	const server = new McpServer({
		name: "list-mcp",
		version: "1.0.0",
	});

	server.tool(
		"read_list",
		"Read all string items currently stored in the list. Requires read permission.",
		{},
		{
			readOnlyHint: true,
			destructiveHint: false,
			idempotentHint: true,
			openWorldHint: false,
		},
		async () => {
			if (!permissions.has("read")) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: JSON.stringify({
								error: "Permission denied: read permission required",
							}),
						},
					],
				};
			}

			const items = store.read();
			return {
				content: [
					{
						type: "text",
						text: JSON.stringify({ count: items.length, items }, null, 2),
					},
				],
			};
		},
	);

	server.tool(
		"add_item",
		"Add a string item to the list. Requires write permission.",
		{
			item: z.string().min(1).describe("The string item to add to the list"),
		},
		{
			readOnlyHint: false,
			destructiveHint: false,
			idempotentHint: false,
			openWorldHint: false,
		},
		async ({ item }) => {
			if (!permissions.has("write")) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: JSON.stringify({
								error: "Permission denied: write permission required",
							}),
						},
					],
				};
			}

			const result = store.add(item);
			console.log(
				`[list-mcp] Added item[${result.index}]: "${result.item}" (total=${result.count})`,
			);
			return {
				content: [
					{
						type: "text",
						text: JSON.stringify({ status: "added", ...result }, null, 2),
					},
				],
			};
		},
	);

	return server;
}

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

// Unauthenticated health probe for Kubernetes readiness/liveness
app.get("/healthz", (_req: Request, res: Response) => {
	res.status(200).json({ status: "ok", service: "list-mcp" });
});

// Streamable HTTP MCP endpoint backed by persistent in-process/file ListStore
async function handleMcpPost(req: Request, res: Response): Promise<void> {
	const server = createListMcpServer(requestPermissions.get(req) ?? new Set());
	const transport = new StreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
	});

	res.on("close", () => {
		void transport.close();
		void server.close();
	});

	try {
		await server.connect(transport);
		await transport.handleRequest(req, res, req.body);
	} catch (err) {
		console.error("[list-mcp] Error handling MCP POST:", err);
		if (!res.headersSent) {
			res.status(500).json({
				jsonrpc: "2.0",
				error: { code: -32603, message: "Internal MCP server error" },
				id: null,
			});
		}
	}
}

app.post("/mcp", authenticate, (req: Request, res: Response) => {
	void handleMcpPost(req, res);
});

app.get("/mcp", authenticate, (_req: Request, res: Response) => {
	res.status(405).json({
		jsonrpc: "2.0",
		error: {
			code: -32000,
			message: "Method not allowed: stateless Streamable HTTP MCP server",
		},
		id: null,
	});
});

app.delete("/mcp", authenticate, (_req: Request, res: Response) => {
	res.status(200).json({ status: "ok" });
});

app.listen(PORT, "0.0.0.0", () => {
	const modes = [READ_KEY ? "read" : "", WRITE_KEY ? "write" : ""]
		.filter(Boolean)
		.join("+");
	console.log(
		`[list-mcp] Listening on http://0.0.0.0:${PORT}/mcp (keys configured: ${modes})`,
	);
});
