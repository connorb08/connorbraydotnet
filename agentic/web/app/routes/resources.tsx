import type { ActionFunctionArgs } from "react-router";
import {
	Alert,
	Badge,
	Button,
	Card,
	Field,
	Input,
	NativeSelect,
	PageHeader,
	StatusBanner,
} from "../components/ui";
import { checkAgentPermission } from "../lib/auth/ability.server";
import { entryString, formString, requireOneOf } from "../lib/input";
import { compileGatewayPolicy, pushPolicyToK8sConfigMap } from "../lib/policy.server";
import { vault } from "../lib/secrets.server";
import {
	BUILTIN_RESOURCES,
	listMarkdownEntries,
	loadResourceRegistry,
	loadResources,
	saveCustomResources,
} from "../lib/workspace.server";
import {
	McpResource,
	type CaslAction,
	type ProfileSpec,
	type ResourceAuth,
	type ResourceKeySpec,
	type ToolConstraint,
} from "@agent-stack/resources";
import { useState } from "react";
import { PiPlusBold } from "react-icons/pi";
import { Form, useActionData, useLoaderData, useNavigation } from "react-router";

/** Same rule the registry enforces at load time (tools / deny_tools / tool_auth names). */
const TOOL_NAME_RE = /^[A-Za-z0-9_.\-/]+$/;
const SECRET_NAME_RE = /^[A-Z0-9_]+$/;
const CASL_ACTIONS: readonly CaslAction[] = [
	"read",
	"write",
	"invoke",
	"delete",
	"manage",
];
/** Kinds a user-defined resource can have (`builtin` is reserved for BUILTIN_RESOURCES). */
const CUSTOM_RESOURCE_KINDS = ["mcp", "bucket", "custom"] as const;

/** Human label for how a key is sent upstream (e.g. `bearer`, `header X-Api-Key`). */
function describeScheme(auth: ResourceAuth): string {
	switch (auth.type) {
		case "bearer_secret":
			return auth.headerName && auth.headerName.toLowerCase() !== "authorization"
				? `bearer via ${auth.headerName}`
				: "bearer";
		case "header_secret":
			return `header ${auth.headerName}${auth.prefix ? ` (prefix "${auth.prefix.trim()}")` : ""}`;
		case "basic_secret":
			return auth.username ? `basic (${auth.username})` : "basic";
		default:
			return "no auth";
	}
}

/** JSON-safe view of a ResourceAuth plus its Vault status. */
function authView(auth: ResourceAuth) {
	if (auth.type === "none") {
		return {
			keyName: auth.keyName,
			secretRef: undefined as string | undefined,
			authType: auth.type as ResourceAuth["type"],
			scheme: describeScheme(auth),
			configured: true,
		};
	}
	return {
		keyName: auth.keyName,
		secretRef: auth.secretRef as string | undefined,
		authType: auth.type as ResourceAuth["type"],
		scheme: describeScheme(auth),
		configured: vault.getSecretStatus(auth.secretRef).configured,
	};
}

function summariseConstraint(tool: string, c: ToolConstraint) {
	return {
		/** `*` = profile-wide `constraints` (applies to every tool in the profile). */
		tool,
		allowedArgs: Object.keys(c.allowed_args || {}),
		deniedArgs: Object.keys(c.denied_args || {}),
		cel: Boolean(c.cel),
	};
}

export async function loader() {
	const registry = loadResourceRegistry();
	const specs = loadResources();
	const compiled = compileGatewayPolicy();
	const agentNames = listMarkdownEntries("agents").map((a) => a.name);

	const resourceCards = [...registry.values()].map((res) => {
		const rawKeys = specs[res.id]?.keys || {};
		const keys = Object.entries(res.keys).map(([name, auth]) =>
			Object.assign({ name, description: rawKeys[name]?.description }, authView(auth)),
		);

		const profiles = Object.values(res.roles)
			.toSorted((a, b) => a.priority - b.priority || a.name.localeCompare(b.name))
			.map((r) => {
				const effective = res.resolveTools([r.name]);
				const status = res.getAuthStatus(r.name, vault);
				const toolAuth = Object.entries(res.resolveToolAuthMap(r.name))
					.map(([tool, auth]) => Object.assign({ tool }, authView(auth)))
					.toSorted((a, b) => a.tool.localeCompare(b.tool));
				const resolved = res.resolveConstraints(r.name);
				const checks = [
					...(resolved.constraints
						? [summariseConstraint("*", resolved.constraints)]
						: []),
					...Object.entries(resolved.toolConstraints)
						.toSorted(([a], [b]) => a.localeCompare(b))
						.map(([tool, c]) => summariseConstraint(tool, c)),
				];
				return {
					name: r.name,
					priority: r.priority,
					inherits: r.inherits,
					allTools: effective.includes("*"),
					tools: effective.filter((t) => t !== "*"),
					deniedTools: res.resolveDenyTools([r.name]),
					key: {
						keyName: status.keyName,
						secretRef: status.secretRef,
						authType: status.authType,
						configured: status.configured,
					},
					toolAuth,
					checks,
				};
			});

		return {
			id: res.id,
			kind: res.kind,
			locked: res.locked,
			description: res.description,
			url: res instanceof McpResource ? res.url : undefined,
			keys,
			profiles,
		};
	});

	return { resourceCards, compiled, agentNames };
}

/** Comma / whitespace separated tool list; empty input means no tools (least privilege). */
function parseToolList(raw: FormDataEntryValue | null): string[] {
	return [
		...new Set(
			entryString(raw)
				.split(/[\s,]+/)
				.map((s) => s.trim())
				.filter(Boolean),
		),
	];
}

/** Accepts `MY_KEY`, `${MY_KEY}`, `$MY_KEY` or `Bearer ${MY_KEY}` and returns `MY_KEY`. */
function parseSecretName(raw: FormDataEntryValue | null): string {
	let v = entryString(raw).trim();
	v = v.replace(/^bearer\s+/i, "").trim();
	const wrapped = v.match(/^\$\{\s*([^}]*?)\s*\}$/);
	if (wrapped) v = wrapped[1];
	else if (v.startsWith("$")) v = v.slice(1);
	return v.trim().toUpperCase();
}

export async function action({ request }: ActionFunctionArgs) {
	const form = await request.formData();
	const intent = formString(form, "intent");

	try {
		if (intent === "test-casl") {
			const agentName = formString(form, "agentName");
			const actionName = requireOneOf(
				CASL_ACTIONS,
				formString(form, "actionName", "read"),
				"action",
			);
			const resourceId = formString(form, "resourceId");
			const tool = formString(form, "tool").trim() || undefined;
			const check = checkAgentPermission({
				agentName,
				action: actionName,
				resourceId,
				tool,
			});
			// When a tool is given, show the key that tool would actually use (tool_auth aware).
			const res = loadResourceRegistry().get(resourceId);
			const toolAuthStatus =
				tool && check.winningRole && res
					? res.getAuthStatus(check.winningRole, vault, tool)
					: undefined;
			return { caslResult: { ...check, tool, toolAuthStatus } };
		}

		const resources = loadResources();

		if (intent === "add-resource") {
			const name = formString(form, "name")
				.trim()
				.toLowerCase()
				.replace(/[^a-z0-9-]/g, "-");
			const kind = requireOneOf(
				CUSTOM_RESOURCE_KINDS,
				formString(form, "kind", "mcp"),
				"resource kind",
			);
			const url = formString(form, "url").trim();
			const description = formString(form, "description").trim();
			const readSecret = parseSecretName(form.get("readSecret"));
			const writeSecret = parseSecretName(form.get("writeSecret"));
			const readTools = parseToolList(form.get("readTools"));
			const writeTools = parseToolList(form.get("writeTools"));
			const writeDenyTools = parseToolList(form.get("writeDenyTools"));

			if (!name) return { error: "Resource name is required" };
			if (kind === "mcp" && !url) return { error: "MCP tools require a URL" };
			if (BUILTIN_RESOURCES[name]) return { error: `'${name}' is a built-in resource` };
			for (const secret of [readSecret, writeSecret]) {
				if (secret && !SECRET_NAME_RE.test(secret)) {
					return {
						// Don't echo the value back: it may be a pasted token.
						error:
							"Key secrets must be Vault secret names like MY_READ_KEY (letters, digits, underscores), not the token itself.",
					};
				}
			}
			for (const tool of [...readTools, ...writeTools, ...writeDenyTools]) {
				if (tool !== "*" && !TOOL_NAME_RE.test(tool)) {
					return { error: `Invalid tool name '${tool}'` };
				}
			}

			const keys: Record<string, ResourceKeySpec> = {};
			if (readSecret) keys.read = { secret: readSecret };
			if (writeSecret) keys.write = { secret: writeSecret };

			const read: ProfileSpec = {
				priority: 10,
				...(keys.read ? { key: "read" } : {}),
				tools: readTools,
			};
			// Without its own key, `write` inherits the `read` key via `inherits`.
			const write: ProfileSpec = {
				priority: 20,
				inherits: ["read"],
				...(keys.write ? { key: "write" } : {}),
				tools: writeTools,
				...(writeDenyTools.length ? { deny_tools: writeDenyTools } : {}),
			};

			resources[name] = {
				type: kind,
				...(url ? { url } : {}),
				...(description ? { description } : {}),
				...(Object.keys(keys).length ? { keys } : {}),
				profiles: { read, write },
			};
			saveCustomResources(resources);
			const compiled = compileGatewayPolicy();
			await pushPolicyToK8sConfigMap(compiled.yaml);
			return { ok: true, message: `Added '${name}'` };
		}

		if (intent === "delete-resource") {
			const name = formString(form, "name");
			if (BUILTIN_RESOURCES[name])
				return { error: `Built-in resource '${name}' cannot be removed` };
			delete resources[name];
			saveCustomResources(resources);
			const compiled = compileGatewayPolicy();
			await pushPolicyToK8sConfigMap(compiled.yaml);
			return { ok: true, message: `Removed '${name}'` };
		}

		return { error: "Unknown action" };
	} catch (err) {
		return { error: String(err) };
	}
}

type ResourceCardData = Awaited<ReturnType<typeof loader>>["resourceCards"][number];
type ProfileData = ResourceCardData["profiles"][number];

function ToolList({ tools }: { tools: string[] }) {
	return <span className="res-tools">{tools.join(", ")}</span>;
}

function ProfileKeyBadge({ k }: { k: ProfileData["key"] }) {
	if (k.authType === "none") {
		return (
			<Badge variant="neutral" title="Calls the upstream without credentials">
				no key
			</Badge>
		);
	}
	return (
		<Badge
			variant={k.configured ? "success" : "warning"}
			title={`${k.secretRef}${k.configured ? "" : " (not set in Vault)"}`}
		>
			key: {k.keyName || k.secretRef}
		</Badge>
	);
}

function ProfileRow({ p }: { p: ProfileData }) {
	// Group per-tool key overrides by the key they use: "uses key X for: a, b".
	const overrides = new Map<string, { configured: boolean; tools: string[] }>();
	for (const ta of p.toolAuth) {
		const label =
			ta.authType === "none" ? "none" : ta.keyName || ta.secretRef || "inline";
		const entry = overrides.get(label) || { configured: true, tools: [] };
		entry.tools.push(ta.tool);
		entry.configured = entry.configured && ta.configured;
		overrides.set(label, entry);
	}

	return (
		<div className="perm-group res-profile">
			<div className="row" style={{ gap: 6 }}>
				<span className="perm-group-name">{p.name}</span>
				<span className="muted">priority {p.priority}</span>
				{p.inherits.map((parent) => (
					<Badge key={parent} variant="neutral">
						inherits {parent}
					</Badge>
				))}
				<span style={{ flex: 1 }} />
				<ProfileKeyBadge k={p.key} />
			</div>

			<div className="res-line">
				<span className="res-line-label">tools</span>
				{p.allTools ? (
					<Badge variant="accent">all tools</Badge>
				) : p.tools.length ? (
					<ToolList tools={p.tools} />
				) : (
					<span className="res-empty">no tools</span>
				)}
			</div>

			{p.deniedTools.length ? (
				<div className="res-line res-line-danger">
					<span className="res-line-label">blocked</span>
					<ToolList tools={p.deniedTools} />
				</div>
			) : null}

			{[...overrides.entries()].map(([label, o]) => (
				<div key={label} className="res-line">
					<span className="res-line-label">
						{label === "none" ? (
							"no key for"
						) : (
							<>
								uses key <code>{label}</code> for
							</>
						)}
					</span>
					<ToolList tools={o.tools} />
					{!o.configured ? <span className="res-warn"> (secret missing)</span> : null}
				</div>
			))}

			{p.checks.length ? (
				<div
					className="res-line"
					title={p.checks
						.map((c) =>
							[
								c.tool === "*" ? "all tools" : c.tool,
								c.allowedArgs.length ? `allowed: ${c.allowedArgs.join(", ")}` : "",
								c.deniedArgs.length ? `denied: ${c.deniedArgs.join(", ")}` : "",
								c.cel ? "CEL" : "",
							]
								.filter(Boolean)
								.join(" · "),
						)
						.join("\n")}
				>
					<span className="res-line-label">
						{p.checks.length} argument check{p.checks.length === 1 ? "" : "s"}
					</span>
					<ToolList
						tools={p.checks.map((c) => (c.tool === "*" ? "all tools" : c.tool))}
					/>
				</div>
			) : null}
		</div>
	);
}

function ResourceCardBody({ res }: { res: ResourceCardData }) {
	return (
		<div className="stack-sm">
			{res.url ? (
				<div className="muted">
					<code>{res.url}</code>
				</div>
			) : null}

			<div className="row" style={{ gap: 6, margin: "4px 0" }}>
				<span className="res-label">Keys</span>
				{res.keys.length ? (
					res.keys.map((k) => (
						<Badge
							key={k.name}
							variant={
								k.authType === "none" ? "neutral" : k.configured ? "success" : "warning"
							}
							title={[
								k.description,
								k.scheme,
								k.authType === "none"
									? ""
									: k.configured
										? "secret set"
										: "secret not set in Vault",
							]
								.filter(Boolean)
								.join(" · ")}
						>
							{k.name}
							{k.secretRef ? ` · ${k.secretRef}` : ""}
							{k.authType !== "none" && k.authType !== "bearer_secret"
								? ` · ${k.scheme}`
								: ""}
						</Badge>
					))
				) : (
					<span className="muted">none defined</span>
				)}
			</div>

			{res.profiles.map((p) => (
				<ProfileRow key={p.name} p={p} />
			))}
		</div>
	);
}

export default function ResourcesPage() {
	const { resourceCards, compiled, agentNames } = useLoaderData<typeof loader>();
	const actionData = useActionData<typeof action>();
	const nav = useNavigation();
	const busy = nav.state === "submitting";
	const [showAdd, setShowAdd] = useState(false);
	const caslResult =
		actionData && "caslResult" in actionData ? actionData.caslResult : undefined;

	return (
		<div className="page page-narrow">
			<PageHeader
				title="Tools & Access"
				subtitle="MCP servers with named API keys and least-privilege profiles. Each agent chooses its own profile per tool."
				actions={
					<Button
						type="button"
						variant="primary"
						size="sm"
						onClick={() => setShowAdd((v) => !v)}
					>
						<PiPlusBold size={13} />
						Add tool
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
					title="Connect a new MCP server or resource"
					description="Creates a read and a write profile. Tools start empty: list only what each profile needs."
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
						<input type="hidden" name="intent" value="add-resource" />
						<div className="grid-2">
							<Field label="Name">
								<Input name="name" placeholder="e.g. calendar, notes, github" required />
							</Field>
							<Field label="Type">
								<NativeSelect name="kind" defaultValue="mcp">
									<option value="mcp">MCP Server</option>
									<option value="bucket">Storage Bucket</option>
									<option value="custom">Custom</option>
								</NativeSelect>
							</Field>
							<Field label="Server URL">
								<Input name="url" placeholder="https://example.ts.net/mcp" />
							</Field>
							<Field label="Description">
								<Input name="description" placeholder="Short description" />
							</Field>
							<Field label="Read tools">
								<Input name="readTools" placeholder="read_list, search  (or * for all)" />
							</Field>
							<Field label="Write tools (adds to read)">
								<Input
									name="writeTools"
									placeholder="add_item, update_item  (or * for all)"
								/>
							</Field>
							<Field label="Read key: secret name (optional)">
								<Input name="readSecret" placeholder="MY_READ_KEY" />
							</Field>
							<Field label="Write key: secret name (optional, defaults to read key)">
								<Input name="writeSecret" placeholder="MY_WRITE_KEY" />
							</Field>
							<Field label="Blocked tools for write (optional)">
								<Input name="writeDenyTools" placeholder="delete_item, purge" />
							</Field>
						</div>
						<div className="muted">
							Secret names refer to entries on the Secrets page (or environment
							variables), never the token itself. Leave tools empty to grant none.
						</div>
						<div className="row" style={{ justifyContent: "flex-end" }}>
							<Button type="button" variant="ghost" onClick={() => setShowAdd(false)}>
								Cancel
							</Button>
							<Button type="submit" variant="primary" loading={busy}>
								Save tool
							</Button>
						</div>
					</Form>
				</Card>
			) : null}

			<div className="grid-2" style={{ marginBottom: 18 }}>
				{resourceCards
					.filter((r) => !r.locked)
					.map((res) => (
						<Card
							key={res.id}
							title={
								<span className="row" style={{ gap: 8 }}>
									<span>{res.id}</span>
									<Badge variant="accent">{res.kind.toUpperCase()}</Badge>
								</span>
							}
							description={res.description}
							actions={
								<Form method="post">
									<input type="hidden" name="intent" value="delete-resource" />
									<input type="hidden" name="name" value={res.id} />
									<Button type="submit" variant="ghost" size="sm">
										Remove
									</Button>
								</Form>
							}
						>
							<ResourceCardBody res={res} />
						</Card>
					))}

				{resourceCards
					.filter((r) => r.locked)
					.map((res) => (
						<Card
							key={res.id}
							style={{ opacity: 0.65 }}
							title={
								<span className="row" style={{ gap: 8 }}>
									<span>{res.id}</span>
									<Badge variant="neutral">Disabled</Badge>
								</span>
							}
							description={res.description}
						>
							<div className="muted">
								Built-in tool — disabled for now. Permissions will be handled separately
								from API token profiles.
							</div>
						</Card>
					))}
			</div>

			<details className="advanced-box" style={{ marginBottom: 12 }}>
				<summary>How access works</summary>
				<ul className="help-list">
					<li>
						<strong>Keys</strong> (<code>keys:</code>) name the upstream credentials for a
						tool. Each points at a secret name (<code>secret: MY_READ_KEY</code>) stored
						on the Secrets page, never the token itself.
					</li>
					<li>
						<strong>Profiles</strong> (<code>profiles:</code>) are access levels you grant
						as <code>resource:profile</code> (e.g. <code>todo:read</code>).{" "}
						<code>key</code> picks the credential, and <code>inherits</code> pulls in a
						parent's tools, key and checks. If an agent holds several profiles, the
						highest <code>priority</code> wins.
					</li>
					<li>
						<strong>Tools default to none.</strong> A profile without <code>tools</code>{" "}
						grants nothing. To grant every tool, write <code>["*"]</code> explicitly.
					</li>
					<li>
						<strong>
							<code>deny_tools</code>
						</strong>{" "}
						are always blocked, even under <code>*</code> or when inherited.
					</li>
					<li>
						<strong>
							<code>tool_auth</code>
						</strong>{" "}
						(<code>tool: keyName</code>) makes one tool call the upstream with a different
						key.
					</li>
					<li>
						<strong>Argument checks</strong> (<code>constraints</code> /{" "}
						<code>tool_constraints</code>) restrict tool arguments with{" "}
						<code>allowed_args</code>, <code>denied_args</code> or a raw <code>cel</code>{" "}
						expression, enforced at the gateway.
					</li>
					<li>
						<code>!resource:profile</code> in an agent, skill or workflow's permissions
						removes that profile's tools, even if they are granted elsewhere.
					</li>
				</ul>
				<div className="muted" style={{ marginTop: 10 }}>
					Full reference: <code>docs/AUTH.md</code>. Edit{" "}
					<code>workspace/resources.yaml</code> for anything this form doesn't cover.
				</div>
			</details>

			<details className="advanced-box">
				<summary>
					Advanced: Permission checker &amp; gateway config ({compiled.ruleCount} rules)
				</summary>
				<div className="stack">
					<Form method="post" className="row">
						<input type="hidden" name="intent" value="test-casl" />
						<NativeSelect name="agentName" defaultValue={agentNames[0] || "coordinator"}>
							{agentNames.map((a) => (
								<option key={a} value={a}>
									{a}
								</option>
							))}
						</NativeSelect>
						<NativeSelect name="actionName" defaultValue="invoke">
							<option value="read">read</option>
							<option value="write">write</option>
							<option value="invoke">invoke</option>
						</NativeSelect>
						<NativeSelect
							name="resourceId"
							defaultValue={resourceCards[0]?.id || "memory"}
						>
							{resourceCards.map((r) => (
								<option key={r.id} value={r.id}>
									{r.id}
								</option>
							))}
						</NativeSelect>
						<Input
							name="tool"
							placeholder="Tool name (optional)"
							style={{ width: 170 }}
						/>
						<Button type="submit" variant="secondary" size="sm">
							Check
						</Button>
					</Form>

					{caslResult ? (
						<Alert variant={caslResult.allowed ? "success" : "danger"}>
							<div>
								{caslResult.allowed ? "Allowed" : "Denied"} — {caslResult.reason}
							</div>
							{caslResult.winningRole ? (
								<CheckAuthLine
									profile={caslResult.winningRole}
									status={caslResult.toolAuthStatus || caslResult.authStatus}
									tool={caslResult.toolAuthStatus ? caslResult.tool : undefined}
								/>
							) : null}
						</Alert>
					) : null}

					<pre className="code">{compiled.yaml}</pre>
				</div>
			</details>
		</div>
	);
}

function CheckAuthLine({
	profile,
	status,
	tool,
}: {
	profile: string;
	status?: {
		authType: string;
		keyName?: string;
		secretRef?: string;
		configured: boolean;
	};
	tool?: string;
}) {
	let keyText = "no key";
	if (status && status.authType !== "none") {
		const name = status.keyName
			? `${status.keyName} (${status.secretRef})`
			: status.secretRef;
		keyText = `key ${name}${status.configured ? "" : ", secret not set"}`;
	}
	return (
		<div style={{ marginTop: 4, fontSize: 12.5 }}>
			Winning profile <code>{profile}</code> · {tool ? `${tool} uses ` : ""}
			{keyText}
		</div>
	);
}
