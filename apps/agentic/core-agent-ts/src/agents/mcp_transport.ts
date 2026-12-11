import { MCPToolset, type StreamableHTTPConnectionParams } from "@google/adk";

/**
 * Creates an ADK MCPToolset bound to agentgateway with a dedicated Bearer token
 * for least-privilege tool discovery and execution.
 *
 * agentgateway validates this token in CEL RBAC rules and swaps it on egress
 * for the real upstream MCP API secret.
 */
export function createScopedMCPToolset(
	gatewayUrl: string,
	bearerToken: string,
	timeoutMs = 30_000,
): MCPToolset {
	if (!gatewayUrl) {
		throw new Error("gatewayUrl is required");
	}
	const effectiveTimeoutMs = timeoutMs > 0 ? timeoutMs : 30_000;
	const headers: Record<string, string> = {};
	if (bearerToken) {
		headers["Authorization"] = `Bearer ${bearerToken}`;
	}

	const connectionParams: StreamableHTTPConnectionParams = {
		type: "StreamableHTTPConnectionParams",
		url: gatewayUrl,
		timeout: Math.ceil(effectiveTimeoutMs / 1000),
		transportOptions: {
			requestInit: {
				headers,
			},
		},
	};

	return new MCPToolset(connectionParams);
}
