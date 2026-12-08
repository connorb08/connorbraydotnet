import { log } from "./log";
import { WorkerEntrypoint } from "cloudflare:workers";

/** What `alert` and `alertEvent` return over RPC. They never throw. */
export type AlertResult = { ok: true; messageId: string } | { ok: false; error: string };

export type AlertLevel =
	| "Critical"
	| "Error"
	| "Warning"
	| "Information"
	| "Debug"
	| "Trace";

/** A structured alert, formatted into a readable email. */
export type AlertEvent = {
	level: AlertLevel;
	message: string;
	/** The service or site raising it. */
	source?: string;
	/** ISO 8601; defaults to now. */
	time?: string;
	error?: { name: string; message: string; stack?: string };
	fields?: Record<string, unknown>;
};

/** Email subjects are kept to one readable line. */
const MAX_SUBJECT = 200;
/** Generous for a stack trace and fields; keeps a runaway payload out of the inbox. */
const MAX_BODY = 50_000;

/** Email-to-SMS gateways that aren't sent to; texts for every alert are too noisy. */
const DISABLED_RECIPIENT_DOMAINS = new Set(["vtext.com"]);

function isDisabledRecipient(recipient: string): boolean {
	const domain = recipient.split("@").at(-1)?.toLowerCase();
	return domain !== undefined && DISABLED_RECIPIENT_DOMAINS.has(domain);
}

function clip(text: string, max: number): string {
	return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Formats an event as `[source] LEVEL: message` plus a plain-text body. */
export function formatEvent(event: AlertEvent): { subject: string; message: string } {
	const subject = `${event.source ? `[${event.source}] ` : ""}${event.level.toUpperCase()}: ${event.message}`;
	const lines = [
		`Level: ${event.level}`,
		event.source ? `Source: ${event.source}` : undefined,
		`Time: ${event.time ?? new Date().toISOString()}`,
		"",
		event.message,
		event.error ? `\n${event.error.name}: ${event.error.message}` : undefined,
		event.error?.stack ? `\n${event.error.stack}` : undefined,
		event.fields && Object.keys(event.fields).length > 0
			? `\nFields:\n${JSON.stringify(event.fields, null, 2)}`
			: undefined,
	];
	return {
		subject,
		message: lines.filter((line) => line !== undefined).join("\n"),
	};
}

export default class Entrypoint extends WorkerEntrypoint<Env> {
	public override async fetch(_request: Request): Promise<Response> {
		return Response.json({ status: "healthy" });
	}

	/** Emails `subject` and `message` to the configured recipients. */
	async alert(subject: string, message: string): Promise<AlertResult> {
		try {
			const recipients = this.env.EMAIL_RECIPIENTS.split(",")
				.map((recipient) => recipient.trim())
				.filter((recipient) => recipient && !isDisabledRecipient(recipient));
			if (recipients.length === 0) {
				return { ok: false, error: "No alert recipients configured." };
			}
			const response = await this.env.EMAIL.send({
				to: recipients,
				from: this.env.EMAIL_FROM,
				subject: clip(
					subject.replaceAll(/\s+/g, " ").trim() || "(no subject)",
					MAX_SUBJECT,
				),
				text: clip(message, MAX_BODY),
			} as EmailMessageBuilder);
			return { ok: true, messageId: response.messageId };
		} catch (error) {
			log.error("Couldn't send alert email", { subject, error });
			return { ok: false, error: error instanceof Error ? error.message : String(error) };
		}
	}

	/** Emails a structured event, formatted with `formatEvent`. */
	async alertEvent(event: AlertEvent): Promise<AlertResult> {
		const { subject, message } = formatEvent(event);
		return this.alert(subject, message);
	}
}
