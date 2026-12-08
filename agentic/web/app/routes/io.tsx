import type { ActionFunctionArgs } from "react-router";
import {
	Alert,
	Button,
	Card,
	Field,
	Input,
	NativeSelect,
	PageHeader,
} from "../components/ui";
import { listAdkApps } from "../lib/adk.server";
import { formString, oneOf } from "../lib/input";
import { executeIOPipeline, type OutputFormat } from "../lib/io/adapters.server";
import { OUTPUT_FORMATS } from "../lib/io/formats";
import { useState } from "react";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";

export async function loader() {
	const apps = await listAdkApps();
	return {
		apps: apps.length
			? apps
			: ["coordinator", "todo_agent", "planner_agent", "daily_review"],
	};
}

export async function action({ request }: ActionFunctionArgs) {
	const form = await request.formData();
	const appName = formString(form, "appName", "coordinator");
	const channel = formString(form, "channel", "api:chat");
	const outputFormat = oneOf(OUTPUT_FORMATS, form.get("outputFormat"), "json");
	const webhookUrl = formString(form, "webhookUrl").trim() || undefined;
	const message = formString(form, "message").trim();

	if (!message) return { error: "Message is required" };

	try {
		const out = await executeIOPipeline({
			channel,
			appName,
			userId: "io-tester",
			sessionId: `io-${Date.now().toString(36)}`,
			message,
			outputFormat,
			outboundWebhookUrl: webhookUrl,
		});
		return { ok: true, out };
	} catch (err) {
		return { error: String(err) };
	}
}

export default function IOPage() {
	const { apps } = useLoaderData<typeof loader>();
	const actionData = useActionData<typeof action>();
	const nav = useNavigation();
	const busy = nav.state === "submitting";
	const [format, setFormat] = useState<OutputFormat>("json");

	return (
		<div className="page page-narrow">
			<PageHeader
				title="API & Webhooks"
				subtitle="Call your agents over HTTP, OpenAI-compatible clients, Telegram, or SMS."
			/>

			<Card title="Endpoints">
				<div className="table-wrap">
					<table>
						<tbody>
							<tr>
								<td>Chat API</td>
								<td>
									<code>POST /api/io/chat</code>
								</td>
							</tr>
							<tr>
								<td>OpenAI-compatible</td>
								<td>
									<code>POST /api/io/openai</code>
								</td>
							</tr>
							<tr>
								<td>Telegram webhook</td>
								<td>
									<code>POST /api/io/webhook/telegram</code>
								</td>
							</tr>
							<tr>
								<td>SMS (Twilio) webhook</td>
								<td>
									<code>POST /api/io/webhook/sms</code>
								</td>
							</tr>
							<tr>
								<td>Generic webhook</td>
								<td>
									<code>POST /api/io/webhook/generic</code>
								</td>
							</tr>
						</tbody>
					</table>
				</div>
			</Card>

			<Card title="Quick test">
				{actionData && "error" in actionData && actionData.error ? (
					<Alert variant="danger" title="Error" className="status-alert">
						{actionData.error}
					</Alert>
				) : null}

				<Form method="post" className="stack">
					<div className="grid-2">
						<Field label="Agent">
							<NativeSelect name="appName" defaultValue={apps[0] || "coordinator"}>
								{apps.map((a) => (
									<option key={a} value={a}>
										{a}
									</option>
								))}
							</NativeSelect>
						</Field>
						<Field label="Format">
							<NativeSelect
								name="outputFormat"
								value={format}
								onChange={(e) => setFormat(oneOf(OUTPUT_FORMATS, e.target.value, "json"))}
							>
								<option value="json">JSON</option>
								<option value="markdown">Markdown</option>
								<option value="text">Plain text</option>
								<option value="sse">SSE stream</option>
							</NativeSelect>
						</Field>
					</div>
					<Field label="Message">
						<Input name="message" placeholder="Say hello in one sentence." required />
					</Field>
					<details className="advanced-box">
						<summary>Optional channel &amp; outbound webhook</summary>
						<div className="grid-2">
							<Field label="Channel">
								<NativeSelect name="channel" defaultValue="api:chat">
									<option value="api:chat">REST Chat</option>
									<option value="api:openai">OpenAI-compatible</option>
									<option value="webhook:telegram">Telegram</option>
									<option value="webhook:sms">SMS</option>
								</NativeSelect>
							</Field>
							<Field label="Outbound webhook URL">
								<Input name="webhookUrl" placeholder="https://ntfy.sh/my-topic" />
							</Field>
						</div>
					</details>
					<div className="row" style={{ justifyContent: "flex-end" }}>
						<Button type="submit" variant="primary" loading={busy}>
							Send test
						</Button>
					</div>
				</Form>

				{actionData && "ok" in actionData && actionData.ok && actionData.out ? (
					<div className="editor-section">
						<pre className="code">{JSON.stringify(actionData.out, null, 2)}</pre>
					</div>
				) : null}
			</Card>
		</div>
	);
}
