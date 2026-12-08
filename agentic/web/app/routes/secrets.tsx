import type { ActionFunctionArgs } from "react-router";
import {
	Badge,
	Button,
	Card,
	EmptyState,
	Field,
	Input,
	NativeSelect,
	PageHeader,
	StatusBanner,
} from "../components/ui";
import { formString, requireOneOf } from "../lib/input";
import {
	deleteSecret,
	listSecrets,
	setSecret,
	type SecretScope,
} from "../lib/secrets.server";
import { useState } from "react";
import { PiPlusBold } from "react-icons/pi";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";

const SECRET_SCOPES: readonly SecretScope[] = ["llm", "mcp", "space", "git", "agent"];

export async function loader() {
	return { secrets: listSecrets() };
}

export async function action({ request }: ActionFunctionArgs) {
	const form = await request.formData();
	const intent = formString(form, "intent");

	try {
		if (intent === "set") {
			const key = formString(form, "key");
			const value = formString(form, "value");
			const scope = requireOneOf(
				SECRET_SCOPES,
				formString(form, "scope", "llm"),
				"secret scope",
			);
			const description = formString(form, "description");
			await setSecret({ key, value, scope, description });
			return { ok: true, message: `Saved ${key.toUpperCase()}` };
		}

		if (intent === "delete") {
			const key = formString(form, "key");
			await deleteSecret(key);
			return { ok: true, message: `Deleted ${key}` };
		}

		return { error: "Unknown action" };
	} catch (err) {
		return { error: String(err) };
	}
}

export default function SecretsPage() {
	const { secrets } = useLoaderData<typeof loader>();
	const actionData = useActionData<typeof action>();
	const nav = useNavigation();
	const busy = nav.state === "submitting";
	const [showAdd, setShowAdd] = useState(false);

	return (
		<div className="page page-narrow">
			<PageHeader
				title="Secrets"
				subtitle="Encrypted API keys and tokens. Values are write-only and never sent back to the browser."
				actions={
					<Button
						type="button"
						variant="primary"
						size="sm"
						onClick={() => setShowAdd((v) => !v)}
					>
						<PiPlusBold size={13} />
						Add secret
					</Button>
				}
			/>

			<StatusBanner
				ok={actionData && "ok" in actionData ? actionData.ok : undefined}
				message={actionData && "message" in actionData ? actionData.message : undefined}
				error={actionData && "error" in actionData ? actionData.error : undefined}
			/>

			{showAdd ? (
				<Card
					title="Add or update a secret"
					actions={
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={() => setShowAdd(false)}
						>
							Cancel
						</Button>
					}
				>
					<Form method="post" className="stack">
						<input type="hidden" name="intent" value="set" />
						<div className="grid-2">
							<Field label="Key name">
								<Input name="key" placeholder="e.g. OPENAI_API_KEY" required />
							</Field>
							<Field label="Category">
								<NativeSelect name="scope" defaultValue="llm">
									<option value="llm">LLM Provider</option>
									<option value="mcp">MCP Tool</option>
									<option value="space">Cloudflare R2 Storage</option>
									<option value="git">Git Sync</option>
									<option value="agent">Agent</option>
								</NativeSelect>
							</Field>
							<Field label="Secret value">
								<Input
									name="value"
									type="password"
									placeholder="Paste key or token"
									required
								/>
							</Field>
							<Field label="Note (optional)">
								<Input name="description" placeholder="Optional note" />
							</Field>
						</div>
						<div className="row" style={{ justifyContent: "flex-end" }}>
							<Button type="button" variant="ghost" onClick={() => setShowAdd(false)}>
								Cancel
							</Button>
							<Button type="submit" variant="primary" loading={busy}>
								Save secret
							</Button>
						</div>
					</Form>
				</Card>
			) : null}

			<Card>
				{secrets.length === 0 ? (
					<EmptyState
						title="No vault secrets yet"
						description="Keys from your .env file are already active. Add secrets here to manage or rotate them from the UI."
						action={
							<Button
								type="button"
								variant="secondary"
								size="sm"
								onClick={() => setShowAdd(true)}
							>
								Add your first secret
							</Button>
						}
					/>
				) : (
					<div className="table-wrap">
						<table>
							<thead>
								<tr>
									<th>Key</th>
									<th>Category</th>
									<th>Value</th>
									<th aria-label="Actions" />
								</tr>
							</thead>
							<tbody>
								{secrets.map((s) => (
									<tr key={s.key}>
										<td>
											<code>{s.key}</code>
											{s.description ? (
												<div className="muted">{s.description}</div>
											) : null}
										</td>
										<td>
											<Badge variant="neutral">{s.scope}</Badge>
										</td>
										<td>
											<code>{s.maskedValue}</code>
										</td>
										{/* oxlint-disable-next-line jsx-a11y/control-has-associated-label -- labelled by the Delete button inside; Form > Button nesting is deeper than the rule looks. */}
										<td style={{ textAlign: "right" }}>
											<Form method="post">
												<input type="hidden" name="intent" value="delete" />
												<input type="hidden" name="key" value={s.key} />
												<Button type="submit" variant="ghost" size="sm">
													Delete
												</Button>
											</Form>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</Card>
		</div>
	);
}
