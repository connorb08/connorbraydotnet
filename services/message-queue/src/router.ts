import type { MessageHandler } from "./types";
import type { QueueMessage } from "types";
import { HandleMessage as QueensHandler } from "./queens";

export default function RouteMessage(
	env: Env,
	ctx: ExecutionContext,
	message: Message,
): MessageHandler | null {
	// Queue bodies are produced by our own workers and always carry a queueKey.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	const data = message.body as QueueMessage<unknown>;
	const key = data.queueKey;

	switch (key) {
		case "queens":
			return () => QueensHandler(env, ctx, message);
		default:
			console.warn("Unknown queue message key:", key);
			return null;
	}
}
