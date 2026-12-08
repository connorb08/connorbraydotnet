/** Well-defined shared contracts between `web` control plane and `core-agent` / `core-agent-ts`. */

export type OutputFormat = "json" | "markdown" | "text" | "sse" | "twiml";

export interface ChatTurnResult {
	reply: string;
	agents: string[];
	toolCalls: Array<{ author: string; tool: string; args?: Record<string, unknown> }>;
	artifacts: Array<{ filename: string; downloadUrl: string; spaceUrl?: string }>;
}

export interface NormalizedInput {
	channel: string;
	appName: string;
	userId: string;
	sessionId: string;
	message: string;
	outputFormat: OutputFormat;
	outboundWebhookUrl?: string;
}

export interface PipelineOutput {
	input: NormalizedInput;
	result: ChatTurnResult;
	grants: string[];
	webhookDelivered?: boolean;
}
