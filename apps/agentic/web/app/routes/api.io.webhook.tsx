import type { ActionFunctionArgs } from "react-router";
import { asJsonObject, formString, isOneOf, jsonText } from "../lib/input";
import {
	executeIOPipeline,
	formatOutputResponse,
	type OutputFormat,
} from "../lib/io/adapters.server";
import { OUTPUT_FORMATS } from "../lib/io/formats";

/**
 * Multi-channel Webhook Ingress Adapter:
 *   POST /api/io/webhook/telegram  (Telegram Bot Update JSON)
 *   POST /api/io/webhook/sms       (Twilio form-encoded -> TwiML XML, or JSON)
 *   POST /api/io/webhook/generic   ({ sender, message, app?, outputFormat? })
 */
export async function action({ request, params }: ActionFunctionArgs) {
	if (request.method !== "POST") {
		return new Response("Method Not Allowed", { status: 405 });
	}

	const channel = (params.channel || "generic").toLowerCase();
	const ct = (request.headers.get("content-type") || "").toLowerCase();

	try {
		let sender = "anonymous";
		let message = "";
		let appName = "coordinator";
		let outputFormat: OutputFormat = "json";

		if (channel === "telegram") {
			const upd = asJsonObject(await request.json());
			const msg = asJsonObject(upd.message);
			sender =
				jsonText(asJsonObject(msg.from).id) ||
				jsonText(asJsonObject(msg.chat).id) ||
				"tg-unknown";
			message = (jsonText(msg.text) || "").trim();
		} else if (channel === "sms" && !ct.includes("application/json")) {
			const form = await request.formData();
			sender = formString(form, "From", "sms-unknown");
			message = formString(form, "Body").trim();
			outputFormat = "twiml";
		} else {
			const body = asJsonObject(await request.json());
			sender = jsonText(body.sender) || jsonText(body.from) || "webhook-user";
			message = (jsonText(body.message) || jsonText(body.body) || "").trim();
			const app = jsonText(body.app);
			if (app) appName = app;
			if (isOneOf(OUTPUT_FORMATS, body.outputFormat)) outputFormat = body.outputFormat;
		}

		if (!message) {
			return Response.json({ ok: true, ignored: "empty message" });
		}

		const out = await executeIOPipeline({
			channel: `webhook:${channel}`,
			appName,
			userId: `${channel}:${sender}`,
			sessionId: `${channel}:${sender}`,
			message,
			outputFormat,
		});

		return formatOutputResponse(out);
	} catch (err) {
		return Response.json({ error: String(err) }, { status: 502 });
	}
}
