import type { WorkspaceEditorContext } from "./types";
import type {
	AgentDocument,
	SkillDocument,
	WorkflowDocument,
	WorkspaceDocument,
} from "@agent-stack/resources";
import { LiveMarkdownEditor } from "../live-markdown-editor";
import {
	Checkbox,
	Field,
	Input,
	NativeSelect,
	Switch,
	Tab,
	Tabs,
	TabsList,
	TabsPanel,
	Textarea,
} from "../ui";
import { PermissionPicker } from "./permission-picker";
import { WorkflowBuilder } from "./workflow-builder";

export interface EntityFormProps {
	doc: WorkspaceDocument;
	isNew: boolean;
	context: WorkspaceEditorContext;
	onChange: (next: WorkspaceDocument) => void;
}

export function EntityForm({ doc, isNew, context, onChange }: EntityFormProps) {
	if (doc.kind === "agents") {
		return (
			<AgentFormFields
				doc={doc}
				isNew={isNew}
				context={context}
				onChange={(next) => onChange(next)}
			/>
		);
	}
	if (doc.kind === "skills") {
		return (
			<SkillFormFields
				doc={doc}
				isNew={isNew}
				context={context}
				onChange={(next) => onChange(next)}
			/>
		);
	}
	return (
		<WorkflowFormFields
			doc={doc}
			isNew={isNew}
			context={context}
			onChange={(next) => onChange(next)}
		/>
	);
}

function AgentFormFields({
	doc,
	isNew,
	context,
	onChange,
}: {
	doc: AgentDocument;
	isNew: boolean;
	context: WorkspaceEditorContext;
	onChange: (next: AgentDocument) => void;
}) {
	const m = doc.metadata;

	function patchMeta(patch: Partial<AgentDocument["metadata"]>) {
		onChange({ ...doc, metadata: { ...m, ...patch } });
	}

	function toggleListItem(field: "skills" | "sub_agents", item: string) {
		const current = m[field];
		const next = current.includes(item)
			? current.filter((x) => x !== item)
			: [...current, item];
		patchMeta({ [field]: next });
	}

	const otherAgents = context.agents.filter((a) => a !== m.name && a !== doc.id);
	const activeToolGroups = context.permissionGroups.filter((g) => !g.locked);

	return (
		<div className="stack">
			<div>
				<Field label="Name">
					<Input
						value={m.name}
						onChange={(e) => {
							const name = e.target.value;
							onChange({
								...doc,
								id: isNew ? name : doc.id,
								filename:
									isNew && name
										? `${name.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}.md`
										: doc.filename,
								metadata: { ...m, name },
							});
						}}
						placeholder="e.g. research_agent"
						required
					/>
				</Field>
			</div>

			<Field label="Description">
				<Textarea
					rows={2}
					className="entity-description"
					value={m.description}
					onChange={(e) => patchMeta({ description: e.target.value })}
					placeholder="What does this agent help with?"
				/>
			</Field>

			<Tabs defaultValue="instructions" className="entity-tabs">
				<TabsList>
					<Tab value="instructions">Instructions</Tab>
					<Tab value="permissions">
						Permissions{m.permissions.length > 0 ? ` (${m.permissions.length})` : ""}
					</Tab>
					<Tab value="skills">
						Skills &amp; delegation
						{m.skills.length + m.sub_agents.length > 0
							? ` (${m.skills.length + m.sub_agents.length})`
							: ""}
					</Tab>
					<Tab value="advanced">Advanced</Tab>
				</TabsList>

				<TabsPanel value="instructions" className="entity-tab-panel">
					<LiveMarkdownEditor
						value={doc.body}
						onChange={(body) => onChange({ ...doc, body })}
						minHeight={240}
						placeholder="Tell the agent how to behave and what tasks it should handle..."
					/>
				</TabsPanel>

				<TabsPanel value="permissions" className="entity-tab-panel">
					<p className="muted" style={{ marginTop: 0 }}>
						Tool profiles this agent always has. Workflows can add or deny profiles for a
						single step.
					</p>
					<PermissionPicker
						value={m.permissions}
						onChange={(permissions) => patchMeta({ permissions })}
						groups={activeToolGroups}
						allowDeny
					/>
				</TabsPanel>

				<TabsPanel value="skills" className="entity-tab-panel">
					<div className="editor-section">
						<h3 className="editor-section-title">Skills</h3>
						{context.skills.length === 0 ? (
							<div className="muted">No skills yet.</div>
						) : (
							<div className="chip-grid">
								{context.skills.map((sk) => (
									<Checkbox
										key={sk}
										checked={m.skills.includes(sk)}
										onCheckedChange={() => toggleListItem("skills", sk)}
									>
										{sk}
									</Checkbox>
								))}
							</div>
						)}
					</div>

					{otherAgents.length > 0 ? (
						<div className="editor-section">
							<h3 className="editor-section-title">Can delegate to</h3>
							<div className="chip-grid">
								{otherAgents.map((ag) => (
									<Checkbox
										key={ag}
										checked={m.sub_agents.includes(ag)}
										onCheckedChange={() => toggleListItem("sub_agents", ag)}
									>
										{ag}
									</Checkbox>
								))}
							</div>
						</div>
					) : null}
				</TabsPanel>

				<TabsPanel value="advanced" className="entity-tab-panel">
					<div className="stack">
						<div className="row" style={{ gap: 20 }}>
							<Switch
								checked={m.default}
								onCheckedChange={(checked) => patchMeta({ default: checked })}
							>
								Default agent
							</Switch>
							<Switch
								checked={m.include_memory}
								onCheckedChange={(checked) => patchMeta({ include_memory: checked })}
							>
								Include shared memory
							</Switch>
						</div>
						<div className="grid-2">
							<Field label="Provider override">
								<NativeSelect
									value={m.provider}
									onChange={(e) => patchMeta({ provider: e.target.value })}
								>
									<option value="">Use default provider</option>
									{context.providers.map((p) => (
										<option key={p} value={p}>
											{p}
										</option>
									))}
								</NativeSelect>
							</Field>
							<Field label="Model override">
								<Input
									value={m.model}
									onChange={(e) => patchMeta({ model: e.target.value })}
									placeholder="Leave blank for default"
								/>
							</Field>
							<Field label="Gateway token env var">
								<Input
									value={m.mcp_token_env}
									onChange={(e) => patchMeta({ mcp_token_env: e.target.value })}
									placeholder="Optional (e.g. TODO_AGENT_TOKEN)"
								/>
							</Field>
							<Field label="Custom MCP URL">
								<Input
									value={m.mcp_url}
									onChange={(e) => patchMeta({ mcp_url: e.target.value })}
									placeholder="Optional override"
								/>
							</Field>
						</div>
					</div>
				</TabsPanel>
			</Tabs>
		</div>
	);
}

function SkillFormFields({
	doc,
	isNew,
	context,
	onChange,
}: {
	doc: SkillDocument;
	isNew: boolean;
	context: WorkspaceEditorContext;
	onChange: (next: SkillDocument) => void;
}) {
	const m = doc.metadata;

	function patchMeta(patch: Partial<SkillDocument["metadata"]>) {
		onChange({ ...doc, metadata: { ...m, ...patch } });
	}

	return (
		<div className="stack">
			<div>
				<Field label="Name">
					<Input
						value={m.name}
						onChange={(e) => {
							const name = e.target.value;
							onChange({
								...doc,
								id: isNew ? name : doc.id,
								filename:
									isNew && name
										? `${name.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}.md`
										: doc.filename,
								metadata: { ...m, name },
							});
						}}
						placeholder="e.g. vikunja-triage"
						required
					/>
				</Field>
			</div>

			<Field label="Description">
				<Textarea
					rows={2}
					className="entity-description"
					value={m.description}
					onChange={(e) => patchMeta({ description: e.target.value })}
					placeholder="What does this skill add?"
				/>
			</Field>

			<Field label="Instructions" nativeLabel={false}>
				<LiveMarkdownEditor
					value={doc.body}
					onChange={(body) => onChange({ ...doc, body })}
					minHeight={240}
					placeholder="Reusable prompt instructions injected into agents using this skill..."
				/>
			</Field>

			<details className="advanced-box">
				<summary>Model override (optional)</summary>
				<div className="grid-2">
					<Field label="Provider">
						<NativeSelect
							value={m.provider}
							onChange={(e) => patchMeta({ provider: e.target.value })}
						>
							<option value="">Use default provider</option>
							{context.providers.map((p) => (
								<option key={p} value={p}>
									{p}
								</option>
							))}
						</NativeSelect>
					</Field>
					<Field label="Model">
						<Input
							value={m.model}
							onChange={(e) => patchMeta({ model: e.target.value })}
							placeholder="Optional model ID"
						/>
					</Field>
				</div>
			</details>
		</div>
	);
}

function WorkflowFormFields({
	doc,
	isNew,
	context,
	onChange,
}: {
	doc: WorkflowDocument;
	isNew: boolean;
	context: WorkspaceEditorContext;
	onChange: (next: WorkflowDocument) => void;
}) {
	const m = doc.metadata;

	function patchMeta(patch: Partial<WorkflowDocument["metadata"]>) {
		onChange({ ...doc, metadata: { ...m, ...patch } });
	}

	return (
		<div className="stack">
			<div>
				<Field label="Name">
					<Input
						value={m.name}
						onChange={(e) => {
							const name = e.target.value;
							onChange({
								...doc,
								id: isNew ? name : doc.id,
								filename:
									isNew && name
										? `${name.toLowerCase().replace(/[^a-z0-9_-]/g, "_")}.md`
										: doc.filename,
								metadata: { ...m, name },
							});
						}}
						placeholder="e.g. daily_review"
						required
					/>
				</Field>
			</div>

			<Field label="Description">
				<Textarea
					rows={2}
					className="entity-description"
					value={m.description}
					onChange={(e) => patchMeta({ description: e.target.value })}
					placeholder="What does this workflow do?"
				/>
			</Field>

			<Tabs defaultValue="pipeline" className="entity-tabs">
				<TabsList>
					<Tab value="pipeline">
						Pipeline{m.steps.length > 0 ? ` (${m.steps.length})` : ""}
					</Tab>
					<Tab value="permissions">
						Shared permissions
						{m.permissions.length > 0 ? ` (${m.permissions.length})` : ""}
					</Tab>
					<Tab value="runbook">Runbook</Tab>
					<Tab value="model">Model</Tab>
				</TabsList>

				<TabsPanel value="pipeline" className="entity-tab-panel">
					<WorkflowBuilder
						type={m.type}
						maxIterations={m.max_iterations}
						steps={m.steps}
						agents={context.agentSummaries}
						skills={context.skills}
						permissionGroups={context.permissionGroups}
						workflowPermissions={m.permissions}
						onChange={(patch) => patchMeta(patch)}
					/>
				</TabsPanel>

				<TabsPanel value="permissions" className="entity-tab-panel">
					<p className="muted" style={{ marginTop: 0 }}>
						Granted to every step of this workflow. To change access for one step only,
						use the gear button on that step in Pipeline.
					</p>
					<PermissionPicker
						value={m.permissions}
						onChange={(permissions) => patchMeta({ permissions })}
						groups={context.permissionGroups.filter((g) => !g.locked)}
						allowDeny
					/>
				</TabsPanel>

				<TabsPanel value="runbook" className="entity-tab-panel">
					<LiveMarkdownEditor
						value={doc.body}
						onChange={(body) => onChange({ ...doc, body })}
						minHeight={200}
						placeholder="Notes for operators about the whole workflow. Step-specific runbooks go on each step (gear button in Pipeline)..."
					/>
					<span className="muted">
						For people only. It is not sent to agents. Step notes are.
					</span>
				</TabsPanel>

				<TabsPanel value="model" className="entity-tab-panel">
					<div className="grid-2">
						<Field label="Provider override">
							<NativeSelect
								value={m.provider}
								onChange={(e) => patchMeta({ provider: e.target.value })}
							>
								<option value="">Use default provider</option>
								{context.providers.map((p) => (
									<option key={p} value={p}>
										{p}
									</option>
								))}
							</NativeSelect>
						</Field>
						<Field label="Model override">
							<Input
								value={m.model}
								onChange={(e) => patchMeta({ model: e.target.value })}
								placeholder="Optional model ID"
							/>
						</Field>
					</div>
					<span className="muted">
						Applies to every step unless the step's agent sets its own.
					</span>
				</TabsPanel>
			</Tabs>
		</div>
	);
}
