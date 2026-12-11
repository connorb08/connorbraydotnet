import type {
	ResourcePermissionGroup,
	WorkspaceEditorContext,
	WorkspaceSection,
	WorkspaceStudioLoaderData,
} from "../components/workspace/types";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { LiveMarkdownEditor } from "../components/live-markdown-editor";
import {
	Badge,
	Button,
	Card,
	EmptyState,
	Input,
	PageHeader,
	StatusBanner,
} from "../components/ui";
import { DocumentEditor } from "../components/workspace/document-editor";
import { formString, isOneOf, requireOneOf } from "../lib/input";
import { compileGatewayPolicy, pushPolicyToK8sConfigMap } from "../lib/policy.server";
import {
	SUPPORTED_STORAGE_DRIVERS,
	deleteWorkspaceDocument,
	getWorkspaceBackend,
	listWorkspaceDocuments,
	loadProviders,
	loadResourceRegistry,
	readTopLevelDocument,
	saveWorkspaceDocument,
	writeTopLevelDocument,
} from "../lib/workspace.server";
import {
	createEmptyDocument,
	parseDocumentFromJson,
	type TopLevelDocumentKind,
	type WorkspaceDocument,
	type WorkspaceEntityKind,
} from "@agent-stack/resources";
import { useMemo, useState } from "react";
import { PiPlusBold } from "react-icons/pi";
import {
	Form,
	redirect,
	useActionData,
	useLoaderData,
	useNavigation,
} from "react-router";

const VALID_SECTIONS: readonly WorkspaceSection[] = [
	"agents",
	"skills",
	"workflows",
	"memory",
];
const ENTITY_KINDS: readonly WorkspaceEntityKind[] = ["agents", "skills", "workflows"];
const TOP_LEVEL_FILES: readonly TopLevelDocumentKind[] = ["SOUL.md", "MEMORY.md"];

const SECTION_META: Record<
	WorkspaceSection,
	{ title: string; subtitle: string; singular?: string }
> = {
	agents: {
		title: "Agents",
		subtitle:
			"Configure specialized agents, instructions, tool profiles, and delegation.",
		singular: "agent",
	},
	skills: {
		title: "Skills",
		subtitle: "Reusable instruction modules that can be attached to any agent.",
		singular: "skill",
	},
	workflows: {
		title: "Workflows",
		subtitle:
			"Compose multi-agent pipelines that run sequentially, concurrently, or in a loop.",
		singular: "workflow",
	},
	memory: {
		title: "Persona & Memory",
		subtitle:
			"Global persona rules prepended to every agent and persistent facts shared across chats.",
	},
};

export async function loader({
	params,
}: LoaderFunctionArgs): Promise<WorkspaceStudioLoaderData> {
	const rawSection = params.section;
	if (!isOneOf(VALID_SECTIONS, rawSection)) {
		throw redirect("/workspace/agents");
	}

	const registry = loadResourceRegistry();
	const permissionGroups: ResourcePermissionGroup[] = [...registry.values()]
		.toSorted((a, b) => a.id.localeCompare(b.id))
		.map((res) => ({
			resourceId: res.id,
			kind: res.kind,
			description: res.description,
			locked: res.locked,
			roles: Object.keys(res.roles).toSorted(),
		}));

	const [soul, memory, agents, skills, workflows] = await Promise.all([
		readTopLevelDocument("SOUL.md"),
		readTopLevelDocument("MEMORY.md"),
		listWorkspaceDocuments("agents"),
		listWorkspaceDocuments("skills"),
		listWorkspaceDocuments("workflows"),
	]);

	return {
		section: rawSection,
		soul,
		memory,
		agents,
		skills,
		workflows,
		providers: Object.keys(loadProviders().providers).toSorted(),
		permissionGroups,
		backend: getWorkspaceBackend().describe(),
		storageDrivers: SUPPORTED_STORAGE_DRIVERS,
	};
}

export async function action({ request }: ActionFunctionArgs) {
	const form = await request.formData();
	const intent = formString(form, "intent");

	try {
		if (intent === "save-top") {
			const file = requireOneOf(TOP_LEVEL_FILES, form.get("file"), "top-level file");
			const content = formString(form, "content");
			await writeTopLevelDocument(file, content);
			return {
				ok: true,
				message: `Saved ${file}`,
			};
		}

		if (intent === "save-document") {
			const kind = requireOneOf(ENTITY_KINDS, form.get("kind"), "document kind");
			const rawJson = formString(form, "documentJson");
			const doc = parseDocumentFromJson(kind, rawJson);
			const saved = await saveWorkspaceDocument(doc);
			const compiled = compileGatewayPolicy();
			await pushPolicyToK8sConfigMap(compiled.yaml);
			return {
				ok: true,
				savedId: saved.id,
				savedKind: saved.kind,
				message: `Saved ${saved.metadata.name || saved.id}`,
			};
		}

		if (intent === "delete-document") {
			const kind = requireOneOf(ENTITY_KINDS, form.get("kind"), "document kind");
			const id = formString(form, "id");
			await deleteWorkspaceDocument(kind, id);
			const compiled = compileGatewayPolicy();
			await pushPolicyToK8sConfigMap(compiled.yaml);
			return {
				ok: true,
				deletedId: id,
				deletedKind: kind,
				message: `Deleted ${id}`,
			};
		}

		return { error: `Unknown action: ${intent}` };
	} catch (err) {
		return { error: err instanceof Error ? err.message : String(err) };
	}
}

export default function WorkspacePage() {
	const data = useLoaderData<typeof loader>();
	const actionData = useActionData<typeof action>();
	const nav = useNavigation();
	const busy = nav.state === "submitting";

	const section = data.section;
	const [activeSection, setActiveSection] = useState<WorkspaceSection>(section);
	const [search, setSearch] = useState("");
	const [creatingNew, setCreatingNew] = useState(false);
	const [selectedIds, setSelectedIds] = useState<
		Record<WorkspaceEntityKind, string | null>
	>({
		agents: data.agents[0]?.id ?? null,
		skills: data.skills[0]?.id ?? null,
		workflows: data.workflows[0]?.id ?? null,
	});

	const [soulContent, setSoulContent] = useState(data.soul.content);
	const [memoryContent, setMemoryContent] = useState(data.memory.content);

	if (activeSection !== section) {
		setActiveSection(section);
		setSearch("");
		setCreatingNew(false);
	}

	// Sync local state with new loader/action data during render rather than in effects.
	const [loadedSoul, setLoadedSoul] = useState(data.soul.content);
	if (data.soul.content !== loadedSoul) {
		setLoadedSoul(data.soul.content);
		setSoulContent(data.soul.content);
	}

	const [loadedMemory, setLoadedMemory] = useState(data.memory.content);
	if (data.memory.content !== loadedMemory) {
		setLoadedMemory(data.memory.content);
		setMemoryContent(data.memory.content);
	}

	const [handledAction, setHandledAction] = useState<typeof actionData>(undefined);
	if (actionData !== handledAction) {
		setHandledAction(actionData);
		if (
			actionData &&
			"savedId" in actionData &&
			actionData.savedId &&
			actionData.savedKind
		) {
			const kind = actionData.savedKind;
			const savedId = actionData.savedId;
			setSelectedIds((prev) => ({ ...prev, [kind]: savedId }));
			setCreatingNew(false);
		} else if (actionData && "deletedId" in actionData && actionData.deletedId) {
			setCreatingNew(false);
		}
	}

	const isEntitySection =
		section === "agents" || section === "skills" || section === "workflows";

	const entityList: WorkspaceDocument[] = useMemo(() => {
		if (section === "agents") return data.agents;
		if (section === "skills") return data.skills;
		if (section === "workflows") return data.workflows;
		return [];
	}, [section, data.agents, data.skills, data.workflows]);

	const filteredList = useMemo(() => {
		const q = search.trim().toLowerCase();
		if (!q) return entityList;
		return entityList.filter(
			(item) =>
				item.id.toLowerCase().includes(q) ||
				item.metadata.name.toLowerCase().includes(q) ||
				item.metadata.description.toLowerCase().includes(q),
		);
	}, [entityList, search]);

	const effectiveSelectedId = useMemo(() => {
		if (!isEntitySection || creatingNew) return null;
		const candidate = selectedIds[section];
		if (candidate && entityList.some((item) => item.id === candidate)) {
			return candidate;
		}
		return entityList[0]?.id ?? null;
	}, [isEntitySection, creatingNew, selectedIds, section, entityList]);

	const editorContext: WorkspaceEditorContext = useMemo(() => {
		const skillPermissions: Record<string, string[]> = {};
		for (const s of data.skills) {
			const key = s.metadata.name || s.id;
			skillPermissions[key] = s.metadata.permissions;
		}
		return {
			providers: data.providers,
			skills: data.skills.map((s) => s.metadata.name || s.id),
			skillPermissions,
			agents: data.agents.map((a) => a.metadata.name || a.id),
			agentSummaries: data.agents.map((a) => ({
				name: a.metadata.name || a.id,
				description: a.metadata.description,
				permissions: a.metadata.permissions,
				skills: a.metadata.skills,
			})),
			permissionGroups: data.permissionGroups,
		};
	}, [data.providers, data.skills, data.agents, data.permissionGroups]);

	const selectedDoc = useMemo(() => {
		if (!isEntitySection) return null;
		if (creatingNew) {
			return createEmptyDocument(section);
		}
		return entityList.find((item) => item.id === effectiveSelectedId) ?? null;
	}, [isEntitySection, creatingNew, section, entityList, effectiveSelectedId]);

	const meta = SECTION_META[section];

	return (
		<div className="page">
			<PageHeader
				title={meta.title}
				badge={
					isEntitySection ? (
						<Badge variant="neutral">{entityList.length}</Badge>
					) : undefined
				}
				subtitle={meta.subtitle}
			/>

			<StatusBanner
				ok={actionData && "ok" in actionData ? actionData.ok : undefined}
				message={actionData && "message" in actionData ? actionData.message : undefined}
				error={actionData && "error" in actionData ? actionData.error : undefined}
			/>

			{isEntitySection ? (
				<div className="studio-layout">
					<aside className="studio-sidebar">
						<div className="row-between">
							<Input
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								placeholder={`Search ${section}…`}
								style={{ flex: 1 }}
							/>
							<Button
								type="button"
								variant="primary"
								size="sm"
								onClick={() => {
									setCreatingNew(true);
								}}
							>
								<PiPlusBold size={13} />
								New
							</Button>
						</div>

						<div className="studio-list">
							{filteredList.length === 0 ? (
								<div className="muted" style={{ padding: "12px 6px" }}>
									No matching {section}.
								</div>
							) : (
								filteredList.map((item) => {
									const isSelected = !creatingNew && item.id === effectiveSelectedId;
									return (
										<button
											key={item.id}
											type="button"
											className={`studio-item ${isSelected ? "selected" : ""}`}
											onClick={() => {
												setCreatingNew(false);
												setSelectedIds((prev) => ({ ...prev, [section]: item.id }));
											}}
										>
											<div className="studio-item-title">
												<span>{item.metadata.name || item.id}</span>
												{item.kind === "agents" && item.metadata.default ? (
													<Badge variant="success">default</Badge>
												) : null}
												{item.kind === "workflows" ? (
													<Badge variant="accent">{item.metadata.type}</Badge>
												) : null}
											</div>
											<div className="studio-item-meta">
												{item.metadata.description || item.filename}
											</div>
										</button>
									);
								})
							)}
						</div>
					</aside>

					<div>
						{selectedDoc ? (
							<DocumentEditor
								key={
									creatingNew ? `new-${section}` : `${selectedDoc.kind}-${selectedDoc.id}`
								}
								initialDoc={selectedDoc}
								isNew={creatingNew}
								context={editorContext}
								onCancelNew={() => {
									setCreatingNew(false);
								}}
							/>
						) : (
							<Card>
								<EmptyState
									title={`No ${section} yet`}
									description={`Create your first ${meta.singular || section.slice(0, -1)} to get started.`}
									action={
										<Button
											type="button"
											variant="primary"
											onClick={() => {
												setCreatingNew(true);
											}}
										>
											Create {meta.singular || section.slice(0, -1)}
										</Button>
									}
								/>
							</Card>
						)}
					</div>
				</div>
			) : (
				<div className="stack">
					<Card
						title="Global Persona (SOUL.md)"
						description="Shared rules and tone prepended to every agent."
					>
						<Form method="post" className="stack">
							<input type="hidden" name="intent" value="save-top" />
							<input type="hidden" name="file" value="SOUL.md" />
							<LiveMarkdownEditor
								name="content"
								value={soulContent}
								onChange={setSoulContent}
								minHeight={220}
								placeholder="Define global tone, behavioral rules, and persona guidelines..."
							/>
							<div className="row" style={{ justifyContent: "flex-end" }}>
								<Button type="submit" variant="primary" loading={busy}>
									Save Persona
								</Button>
							</div>
						</Form>
					</Card>

					<Card
						title="Long-Term Memory (MEMORY.md)"
						description="Facts and preferences remembered across conversations."
					>
						<Form method="post" className="stack">
							<input type="hidden" name="intent" value="save-top" />
							<input type="hidden" name="file" value="MEMORY.md" />
							<LiveMarkdownEditor
								name="content"
								value={memoryContent}
								onChange={setMemoryContent}
								minHeight={220}
								placeholder="Shared long-term facts, project notes, and user preferences..."
							/>
							<div className="row" style={{ justifyContent: "flex-end" }}>
								<Button type="submit" variant="primary" loading={busy}>
									Save Memory
								</Button>
							</div>
						</Form>
					</Card>
				</div>
			)}
		</div>
	);
}
