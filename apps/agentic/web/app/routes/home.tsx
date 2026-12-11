import type { ActionFunctionArgs } from "react-router";
import { Alert, Badge, Button, NativeSelect } from "../components/ui";
import { listAdkApps, runAdkTurn, type ChatTurnResult } from "../lib/adk.server";
import { formString } from "../lib/input";
import { loadProviders } from "../lib/workspace.server";
import { useEffect, useRef, useState } from "react";
import {
	PiDownloadSimpleBold,
	PiPaperPlaneTiltFill,
	PiPlusBold,
	PiRobotBold,
	PiSparkleFill,
	PiWrenchBold,
} from "react-icons/pi";
import {
	Form,
	useActionData,
	useLoaderData,
	useNavigation,
	useSubmit,
} from "react-router";

interface ChatEntry {
	role: "user" | "assistant";
	text: string;
	meta?: ChatTurnResult;
}

const STARTERS = [
	{
		title: "Daily briefing",
		prompt: "List my Vikunja projects and save a daily briefing artifact",
	},
	{
		title: "Save to memory",
		prompt: "Remember that my main work project is WORK.",
	},
	{
		title: "Check shared list",
		prompt: "What is currently on my shared list?",
	},
];

export async function loader() {
	const [apps, providers] = await Promise.all([
		listAdkApps(),
		Promise.resolve(loadProviders()),
	]);
	return {
		apps:
			apps.length > 0
				? apps
				: ["coordinator", "todo_agent", "planner_agent", "daily_review"],
		defaultProvider: providers.default_provider,
	};
}

export async function action({ request }: ActionFunctionArgs) {
	const form = await request.formData();
	const appName = formString(form, "appName", "coordinator");
	const sessionId = formString(form, "sessionId", "web-default");
	const message = formString(form, "message").trim();
	if (!message) {
		return { error: "Message is required" };
	}
	try {
		const result = await runAdkTurn({
			appName,
			userId: "web-user",
			sessionId,
			message,
		});
		return { ok: true, prompt: message, result };
	} catch (err) {
		return { error: String(err), prompt: message };
	}
}

export default function HomePage() {
	const { apps, defaultProvider } = useLoaderData<typeof loader>();
	const actionData = useActionData<typeof action>();
	const nav = useNavigation();
	const submit = useSubmit();
	const busy = nav.state === "submitting";

	const [selectedApp, setSelectedApp] = useState(apps[0] || "coordinator");
	const [sessionId, setSessionId] = useState(() => `web-${Date.now().toString(36)}`);
	const [draft, setDraft] = useState("");
	const [history, setHistory] = useState<ChatEntry[]>([]);

	const bottomRef = useRef<HTMLDivElement>(null);
	const formRef = useRef<HTMLFormElement>(null);

	// Append each new action result once, during render rather than in an effect.
	const [handledAction, setHandledAction] = useState<typeof actionData>(undefined);
	if (actionData !== handledAction) {
		setHandledAction(actionData);
		if (actionData && "ok" in actionData && actionData.ok && actionData.result) {
			const { prompt, result } = actionData;
			setHistory((prev) => [
				...prev,
				{ role: "user", text: prompt },
				{ role: "assistant", text: result.reply, meta: result },
			]);
			setDraft("");
		}
	}

	// Scroll to the newest message, and to the typing indicator while a turn runs.
	useEffect(() => {
		bottomRef.current?.scrollIntoView({ behavior: "smooth" });
		// oxlint-disable-next-line react/exhaustive-effect-dependencies -- history/busy are re-run triggers, not values read.
	}, [history, busy]);

	function startNewChat() {
		setSessionId(`web-${Date.now().toString(36)}`);
		setHistory([]);
		setDraft("");
	}

	function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
		if (e.key === "Enter" && !e.shiftKey) {
			e.preventDefault();
			if (draft.trim() && !busy && formRef.current) {
				void submit(formRef.current);
			}
		}
	}

	return (
		<div className="chat-shell">
			<header className="chat-topbar">
				<div className="chat-agent-picker">
					<PiRobotBold size={16} style={{ color: "var(--accent-fg)" }} />
					<NativeSelect
						className="chat-agent-select"
						aria-label="Select agent"
						value={selectedApp}
						onChange={(e) => {
							setSelectedApp(e.target.value);
							setSessionId(`web-${Date.now().toString(36)}`);
							setHistory([]);
						}}
					>
						{apps.map((a) => (
							<option key={a} value={a}>
								{a}
							</option>
						))}
					</NativeSelect>
					<span className="muted" style={{ marginLeft: 4 }}>
						{defaultProvider}
					</span>
				</div>

				<Button type="button" variant="secondary" size="sm" onClick={startNewChat}>
					<PiPlusBold size={13} />
					New chat
				</Button>
			</header>

			<div className="chat-scroll">
				<div className="chat-column">
					{actionData && "error" in actionData && actionData.error ? (
						<Alert variant="danger" title="Something went wrong">
							{actionData.error}
						</Alert>
					) : null}

					{history.length === 0 ? (
						<div className="chat-welcome">
							<div className="chat-welcome-icon">
								<PiSparkleFill size={22} />
							</div>
							<h1>What can I help with?</h1>
							<p>
								Chatting with <strong>{selectedApp}</strong>. Pick a starter below or type
								anything.
							</p>

							<div className="starter-grid">
								{STARTERS.map((s) => (
									<button
										key={s.title}
										type="button"
										className="starter-card"
										onClick={() => setDraft(s.prompt)}
									>
										<div
											style={{
												fontWeight: 600,
												color: "var(--fg-default)",
												marginBottom: 4,
											}}
										>
											{s.title}
										</div>
										<div>{s.prompt}</div>
									</button>
								))}
							</div>
						</div>
					) : (
						history.map((m, idx) => (
							<div key={idx} className={`chat-msg ${m.role}`}>
								<div className="chat-bubble">{m.text}</div>

								{m.meta &&
								(m.meta.agents.length > 0 ||
									m.meta.toolCalls.length > 0 ||
									m.meta.artifacts.length > 0) ? (
									<div className="chat-meta">
										{m.meta.agents.length > 0 || m.meta.toolCalls.length > 0 ? (
											<details className="chat-activity">
												<summary>
													<PiWrenchBold size={12} />
													<span>
														{m.meta.agents.join(" → ")}
														{m.meta.toolCalls.length > 0
															? ` · ${m.meta.toolCalls.length} tool call${m.meta.toolCalls.length === 1 ? "" : "s"}`
															: ""}
													</span>
												</summary>
												<div className="chat-activity-body">
													{m.meta.agents.map((ag) => (
														<Badge key={ag} variant="accent">
															{ag}
														</Badge>
													))}
													{m.meta.toolCalls.map((tc, i) => (
														<Badge key={i} variant="neutral">
															{tc.tool}
														</Badge>
													))}
												</div>
											</details>
										) : null}

										{m.meta.artifacts.map((art, i) => (
											<a key={i} className="artifact-pill" href={art.downloadUrl}>
												<PiDownloadSimpleBold size={13} />
												<span>{art.filename}</span>
											</a>
										))}
									</div>
								) : null}
							</div>
						))
					)}

					{busy ? (
						<div className="chat-msg assistant">
							<div className="chat-bubble muted">Thinking…</div>
						</div>
					) : null}

					<div ref={bottomRef} />
				</div>
			</div>

			<div className="chat-composer-wrap">
				<Form ref={formRef} method="post" className="chat-composer">
					<input type="hidden" name="appName" value={selectedApp} />
					<input type="hidden" name="sessionId" value={sessionId} />
					<textarea
						className="chat-textarea"
						name="message"
						rows={1}
						placeholder={`Message ${selectedApp}…`}
						value={draft}
						onChange={(e) => setDraft(e.target.value)}
						onKeyDown={handleKeyDown}
						disabled={busy}
					/>
					<Button
						type="submit"
						variant="primary"
						size="sm"
						loading={busy}
						disabled={!draft.trim()}
						aria-label="Send message"
					>
						<PiPaperPlaneTiltFill size={14} />
					</Button>
				</Form>
				<div className="chat-hint">Press Enter to send · Shift+Enter for a new line</div>
			</div>
		</div>
	);
}
