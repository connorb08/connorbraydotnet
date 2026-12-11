import type { ActionFunctionArgs } from "react-router";
import {
	Badge,
	Button,
	Card,
	Field,
	Input,
	NativeSelect,
	PageHeader,
	StatusBanner,
} from "../components/ui";
import { formString } from "../lib/input";
import { compileGatewayPolicy, pushPolicyToK8sConfigMap } from "../lib/policy.server";
import { loadProviders, saveProviders, type ProviderSpec } from "../lib/workspace.server";
import { useState } from "react";
import { PiPlusBold } from "react-icons/pi";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";

export async function loader() {
	return { providersFile: loadProviders() };
}

export async function action({ request }: ActionFunctionArgs) {
	const form = await request.formData();
	const intent = formString(form, "intent");

	try {
		const pf = loadProviders();

		if (intent === "set-default") {
			const def = formString(form, "default_provider");
			if (!pf.providers[def]) return { error: `Unknown provider '${def}'` };
			pf.default_provider = def;
			saveProviders(pf);
			return { ok: true, message: `Default provider set to '${def}'` };
		}

		if (intent === "save-provider") {
			const name = formString(form, "name")
				.trim()
				.toLowerCase()
				.replace(/[^a-z0-9_-]/g, "-");
			const type = formString(form, "type", "openai") === "gemini" ? "gemini" : "openai";
			const base_url = formString(form, "base_url").trim();
			const api_key_secret = formString(form, "api_key_secret").trim();
			const default_model = formString(form, "default_model").trim();
			const description = formString(form, "description").trim();

			if (!name || !default_model) {
				return { error: "Provider name and default model are required" };
			}

			pf.providers[name] = { type, base_url, api_key_secret, default_model, description };
			saveProviders(pf);
			const compiled = compileGatewayPolicy();
			await pushPolicyToK8sConfigMap(compiled.yaml);
			return { ok: true, message: `Saved provider '${name}'` };
		}

		if (intent === "delete-provider") {
			const name = formString(form, "name");
			delete pf.providers[name];
			if (pf.default_provider === name) {
				pf.default_provider = Object.keys(pf.providers)[0] || "openrouter";
			}
			saveProviders(pf);
			return { ok: true, message: `Removed provider '${name}'` };
		}

		return { error: "Unknown action" };
	} catch (err) {
		return { error: String(err) };
	}
}

export default function ProvidersPage() {
	const { providersFile } = useLoaderData<typeof loader>();
	const actionData = useActionData<typeof action>();
	const nav = useNavigation();
	const busy = nav.state === "submitting";

	const [showForm, setShowForm] = useState(false);
	const [editing, setEditing] = useState<{ name: string; spec: ProviderSpec } | null>(
		null,
	);

	function openNew() {
		setEditing(null);
		setShowForm(true);
	}

	function openEdit(name: string, spec: ProviderSpec) {
		setEditing({ name, spec });
		setShowForm(true);
	}

	function closeForm() {
		setShowForm(false);
		setEditing(null);
	}

	return (
		<div className="page page-narrow">
			<PageHeader
				title="Models"
				subtitle="Configure AI providers and pick which model your agents use by default."
				actions={
					<Button type="button" variant="primary" size="sm" onClick={openNew}>
						<PiPlusBold size={13} />
						Add provider
					</Button>
				}
			/>

			<StatusBanner
				ok={actionData && "ok" in actionData ? actionData.ok : undefined}
				message={actionData && "message" in actionData ? actionData.message : undefined}
				error={actionData && "error" in actionData ? actionData.error : undefined}
			/>

			{showForm ? (
				<Card
					title={editing ? `Edit ${editing.name}` : "Add provider"}
					actions={
						<Button type="button" variant="ghost" size="sm" onClick={closeForm}>
							Cancel
						</Button>
					}
				>
					<Form key={editing?.name || "new"} method="post" className="stack">
						<input type="hidden" name="intent" value="save-provider" />
						<div className="grid-2">
							<Field label="Name">
								<Input
									name="name"
									defaultValue={editing?.name || ""}
									placeholder="e.g. openrouter, openai, ollama"
									required
								/>
							</Field>
							<Field label="Default model">
								<Input
									name="default_model"
									defaultValue={editing?.spec.default_model || ""}
									placeholder="e.g. openai/gpt-4o-mini"
									required
								/>
							</Field>
							<Field label="API format">
								<NativeSelect name="type" defaultValue={editing?.spec.type || "openai"}>
									<option value="openai">OpenAI-compatible</option>
									<option value="gemini">Google Gemini</option>
								</NativeSelect>
							</Field>
							<Field label="API key env var">
								<Input
									name="api_key_secret"
									defaultValue={editing?.spec.api_key_secret || ""}
									placeholder="e.g. OPENROUTER_API_KEY"
								/>
							</Field>
							<Field label="Base URL">
								<Input
									name="base_url"
									defaultValue={editing?.spec.base_url || ""}
									placeholder="https://openrouter.ai/api/v1"
								/>
							</Field>
							<Field label="Note (optional)">
								<Input
									name="description"
									defaultValue={editing?.spec.description || ""}
									placeholder="Short description"
								/>
							</Field>
						</div>
						<div className="row" style={{ justifyContent: "flex-end" }}>
							<Button type="button" variant="ghost" onClick={closeForm}>
								Cancel
							</Button>
							<Button type="submit" variant="primary" loading={busy}>
								Save provider
							</Button>
						</div>
					</Form>
				</Card>
			) : null}

			<div className="stack">
				{Object.entries(providersFile.providers).map(([name, p]) => {
					const isDefault = providersFile.default_provider === name;
					return (
						<Card key={name} compact>
							<div className="row-between">
								<div>
									<div className="row" style={{ gap: 8 }}>
										<strong style={{ fontSize: 15, color: "var(--fg-default)" }}>
											{name}
										</strong>
										{isDefault ? <Badge variant="success">Default</Badge> : null}
										<Badge variant="neutral">{p.type}</Badge>
									</div>
									<div className="muted" style={{ marginTop: 4 }}>
										Model: <code>{p.default_model}</code>
										{p.base_url ? (
											<>
												{" · "}
												<span>{p.base_url}</span>
											</>
										) : null}
									</div>
								</div>

								<div className="row">
									{!isDefault ? (
										<Form method="post">
											<input type="hidden" name="intent" value="set-default" />
											<input type="hidden" name="default_provider" value={name} />
											<Button type="submit" variant="secondary" size="sm">
												Make default
											</Button>
										</Form>
									) : null}
									<Button
										type="button"
										variant="ghost"
										size="sm"
										onClick={() => openEdit(name, p)}
									>
										Edit
									</Button>
									<Form method="post">
										<input type="hidden" name="intent" value="delete-provider" />
										<input type="hidden" name="name" value={name} />
										<Button type="submit" variant="ghost" size="sm">
											Remove
										</Button>
									</Form>
								</div>
							</div>
						</Card>
					);
				})}
			</div>
		</div>
	);
}
