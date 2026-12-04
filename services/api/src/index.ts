import { log } from "./log";
import { WorkerEntrypoint } from "cloudflare:workers";

export default class Entrypoint extends WorkerEntrypoint<Env> {
	public override async fetch(_request: Request): Promise<Response> {
		const body = JSON.stringify({
			status: "healthy",
		});

		return new Response(body, {
			status: 200,
			headers: {
				"Content-Type": "application/json",
			},
		});
	}

	public async alert(subject: string, message: string): Promise<Response> {
		try {
			// The alerts worker reports failures in its result rather than throwing.
			const result = await this.env.ALERTS.alert(subject, message);
			if (!result.ok) {
				log.error("Alert wasn't sent", { subject, error: result.error });
			}
			return Response.json(result, { status: result.ok ? 200 : 502 });
		} catch (error) {
			log.error("Couldn't reach the alerts worker", { subject, error });
			return Response.json({ ok: false, error: "Failed to send alert" }, { status: 500 });
		}
	}
}
