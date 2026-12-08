import type { ResourcePermissionGroup, WorkspaceAgentSummary } from "./types";
import { LiveMarkdownEditor } from "../live-markdown-editor";
import { Badge, Checkbox, Tab, Tabs, TabsList, TabsPanel } from "../ui";
import { PermissionPicker } from "./permission-picker";
import {
	emptyWorkflowStep,
	hasStepOverrides,
	type PermissionRef,
	type WorkflowExecutionType,
	type WorkflowStep,
} from "@agent-stack/resources";
import { useId, useMemo, useState } from "react";
import {
	PiArrowDownBold,
	PiArrowUpBold,
	PiArrowsClockwiseBold,
	PiArrowsSplitBold,
	PiGearSixBold,
	PiListNumbersBold,
	PiMinusBold,
	PiNotePencilBold,
	PiPlusBold,
	PiPuzzlePieceBold,
	PiRobotBold,
	PiShieldCheckBold,
	PiWarningBold,
	PiXBold,
} from "react-icons/pi";

export interface WorkflowBuilderProps {
	type: WorkflowExecutionType;
	maxIterations?: number;
	steps: WorkflowStep[];
	agents: WorkspaceAgentSummary[];
	/** All skills in the workspace (for step-scoped skills). */
	skills: string[];
	/** Permission groups for the step permission picker. */
	permissionGroups: ResourcePermissionGroup[];
	/** Workflow-wide permissions every step inherits (shown read-only per step). */
	workflowPermissions: PermissionRef[];
	onChange: (patch: {
		type?: WorkflowExecutionType;
		max_iterations?: number;
		steps?: WorkflowStep[];
	}) => void;
}

interface ModeCardOption {
	value: WorkflowExecutionType;
	title: string;
	description: string;
	icon: React.ReactNode;
}

const EXECUTION_MODES: ModeCardOption[] = [
	{
		value: "sequential",
		title: "Sequential",
		description: "Runs agents one after another, passing context forward.",
		icon: <PiListNumbersBold size={16} />,
	},
	{
		value: "parallel",
		title: "Parallel",
		description: "Runs all step agents concurrently and merges outputs.",
		icon: <PiArrowsSplitBold size={16} />,
	},
	{
		value: "loop",
		title: "Loop",
		description: "Repeats the step sequence up to N iterations until complete.",
		icon: <PiArrowsClockwiseBold size={16} />,
	},
];

export function WorkflowBuilder({
	type,
	maxIterations,
	steps,
	agents,
	skills,
	permissionGroups,
	workflowPermissions,
	onChange,
}: WorkflowBuilderProps) {
	const modeGroupName = useId();
	const [insertAfterIdx, setInsertAfterIdx] = useState<number | null>(null);
	// Index of the step whose settings panel is open (one at a time keeps the list scannable).
	const [notesOpenIdx, setNotesOpenIdx] = useState<number | null>(null);

	const agentMap = useMemo(() => {
		const map = new Map<string, WorkspaceAgentSummary>();
		for (const agent of agents) {
			map.set(agent.name, agent);
		}
		return map;
	}, [agents]);

	const effectiveMaxIterations = Math.max(1, Math.min(50, maxIterations ?? 3));

	function handleSelectMode(nextMode: WorkflowExecutionType) {
		if (nextMode === "loop" && maxIterations === undefined) {
			onChange({ type: nextMode, max_iterations: 3 });
		} else {
			onChange({ type: nextMode });
		}
	}

	function handleIterationsChange(next: number) {
		const clamped = Math.max(
			1,
			Math.min(50, Number.isFinite(next) ? Math.round(next) : 1),
		);
		onChange({ max_iterations: clamped });
	}

	function appendStep(agentName: string) {
		if (!agentName) return;
		onChange({ steps: [...steps, emptyWorkflowStep(agentName)] });
	}

	function insertStepAfter(afterIdx: number, agentName: string) {
		if (!agentName) return;
		const copy = [...steps];
		copy.splice(afterIdx + 1, 0, emptyWorkflowStep(agentName));
		onChange({ steps: copy });
		setInsertAfterIdx(null);
		if (notesOpenIdx !== null && notesOpenIdx > afterIdx)
			setNotesOpenIdx(notesOpenIdx + 1);
	}

	function moveStep(idx: number, delta: -1 | 1) {
		const target = idx + delta;
		if (target < 0 || target >= steps.length) return;
		const copy = [...steps];
		const [moved] = copy.splice(idx, 1);
		copy.splice(target, 0, moved);
		onChange({ steps: copy });
		setInsertAfterIdx(null);
		if (notesOpenIdx === idx) setNotesOpenIdx(target);
		else if (notesOpenIdx === target) setNotesOpenIdx(idx);
	}

	function patchStep(idx: number, patch: Partial<Omit<WorkflowStep, "agent">>) {
		onChange({
			steps: steps.map((step, i) => (i === idx ? { ...step, ...patch } : step)),
		});
	}

	function removeStep(idx: number) {
		onChange({ steps: steps.filter((_, i) => i !== idx) });
		if (insertAfterIdx === idx) {
			setInsertAfterIdx(null);
		} else if (insertAfterIdx !== null && insertAfterIdx > idx) {
			setInsertAfterIdx(insertAfterIdx - 1);
		}
		if (notesOpenIdx === idx) {
			setNotesOpenIdx(null);
		} else if (notesOpenIdx !== null && notesOpenIdx > idx) {
			setNotesOpenIdx(notesOpenIdx - 1);
		}
	}

	const missingCount = steps.filter((step) => !agentMap.has(step.agent)).length;

	return (
		<div className="wf-builder">
			{/* Execution Mode Picker Cards */}
			<div>
				<div className="wf-section-header">
					<h3 className="editor-section-title" style={{ margin: 0 }}>
						Execution Mode
					</h3>
				</div>
				<div
					className="wf-mode-grid"
					role="radiogroup"
					aria-label="Workflow execution mode"
				>
					{EXECUTION_MODES.map((mode) => {
						const active = type === mode.value;
						return (
							<label
								key={mode.value}
								className={`wf-mode-card ${active ? "active" : ""}`}
							>
								<input
									type="radio"
									className="wf-mode-radio"
									name={modeGroupName}
									value={mode.value}
									checked={active}
									onChange={() => handleSelectMode(mode.value)}
								/>
								<span className="wf-mode-card-top">
									<span className="wf-mode-icon">{mode.icon}</span>
									<span className="wf-mode-title">{mode.title}</span>
								</span>
								<span className="wf-mode-desc">{mode.description}</span>
							</label>
						);
					})}
				</div>

				{type === "loop" ? (
					<div className="wf-loop-bar">
						<div className="wf-loop-bar-label">
							<PiArrowsClockwiseBold size={14} className="wf-loop-bar-icon" />
							<div>
								<div className="wf-loop-bar-title">Max iterations</div>
								<div className="muted">
									Upper limit on how many passes the sequence runs before stopping.
								</div>
							</div>
						</div>
						<div className="wf-stepper">
							<button
								type="button"
								className="wf-stepper-btn"
								onClick={() => handleIterationsChange(effectiveMaxIterations - 1)}
								disabled={effectiveMaxIterations <= 1}
								aria-label="Decrease max iterations"
							>
								<PiMinusBold size={11} />
							</button>
							<input
								type="number"
								min={1}
								max={50}
								className="wf-stepper-input"
								aria-label="Max iterations"
								value={effectiveMaxIterations}
								onChange={(e) => handleIterationsChange(Number(e.target.value) || 1)}
							/>
							<button
								type="button"
								className="wf-stepper-btn"
								onClick={() => handleIterationsChange(effectiveMaxIterations + 1)}
								disabled={effectiveMaxIterations >= 50}
								aria-label="Increase max iterations"
							>
								<PiPlusBold size={11} />
							</button>
						</div>
					</div>
				) : null}
			</div>

			{/* Visual Pipeline Stepper / Flow Canvas */}
			<div className="editor-section">
				<div className="wf-section-header">
					<div className="row" style={{ gap: 8 }}>
						<h3 className="editor-section-title" style={{ margin: 0 }}>
							Pipeline Flow
						</h3>
						<Badge variant="neutral">
							{steps.length} {steps.length === 1 ? "step" : "steps"}
						</Badge>
						{missingCount > 0 ? (
							<Badge variant="warning">
								<PiWarningBold size={11} style={{ marginRight: 4 }} />
								{missingCount} missing {missingCount === 1 ? "agent" : "agents"}
							</Badge>
						) : null}
					</div>
					<span className="muted">
						{type === "sequential"
							? "Context flows top to bottom"
							: type === "parallel"
								? "All branches run simultaneously"
								: `Loops up to ${effectiveMaxIterations}×`}
					</span>
				</div>

				<div
					className={`wf-canvas ${type === "parallel" && steps.length > 1 ? "is-parallel" : ""}`}
				>
					{steps.length === 0 ? (
						<div className="wf-empty">
							<PiRobotBold size={20} style={{ color: "var(--fg-muted)" }} />
							<div className="wf-empty-title">No agent steps yet</div>
							<div className="muted">
								Click an agent chip below to add the first step to this workflow.
							</div>
						</div>
					) : (
						<>
							{type === "parallel" ? (
								<div className="wf-parallel-banner">
									<PiArrowsSplitBold size={13} />
									<span>
										⇉ Concurrent lane — all {steps.length} agents execute in parallel
									</span>
								</div>
							) : null}

							<div className="wf-steps">
								{steps.map((step, idx) => {
									const stepName = step.agent;
									const summary = agentMap.get(stepName);
									const isMissing = !summary;
									const isInsertingHere = insertAfterIdx === idx;
									const isNotesOpen = notesOpenIdx === idx;
									const hasNotes = step.notes.trim().length > 0;
									const hasOverrides = hasStepOverrides(step);

									return (
										<div key={`${stepName}-${idx}`} className="wf-step-unit">
											<div className={`wf-step-card ${isMissing ? "missing" : ""}`}>
												<div className="wf-step-index" title={`Step ${idx + 1}`}>
													{idx + 1}
												</div>

												<div className="wf-step-main">
													<div className="wf-step-header">
														<span className="wf-step-name">{stepName}</span>
														{isMissing ? (
															<Badge variant="warning">
																<PiWarningBold size={11} style={{ marginRight: 4 }} />
																Missing from workspace
															</Badge>
														) : null}
														{type === "parallel" ? (
															<span className="wf-branch-tag">⇉ branch {idx + 1}</span>
														) : null}
														<StepOverrideBadges step={step} />
													</div>

													<div className="wf-step-desc">
														{isMissing
															? "This agent no longer exists in the workspace. Remove or replace this step."
															: summary.description || "No description provided."}
													</div>

													{hasNotes && !isNotesOpen ? (
														<button
															type="button"
															className="wf-step-notes-preview"
															onClick={() => setNotesOpenIdx(idx)}
															title="Edit step settings"
														>
															{step.notes.trim().split("\n")[0]}
														</button>
													) : null}
												</div>

												<div className="wf-step-controls">
													<button
														type="button"
														className="wf-ctrl-btn"
														disabled={idx === 0}
														onClick={() => moveStep(idx, -1)}
														title="Move step up"
														aria-label={`Move step ${idx + 1} up`}
													>
														<PiArrowUpBold size={12} />
													</button>
													<button
														type="button"
														className="wf-ctrl-btn"
														disabled={idx === steps.length - 1}
														onClick={() => moveStep(idx, 1)}
														title="Move step down"
														aria-label={`Move step ${idx + 1} down`}
													>
														<PiArrowDownBold size={12} />
													</button>
													<button
														type="button"
														className={`wf-ctrl-btn ${isNotesOpen || hasOverrides ? "active" : ""}`}
														onClick={() => setNotesOpenIdx(isNotesOpen ? null : idx)}
														title="Step settings: notes, permissions, skills"
														aria-label={`Settings for step ${idx + 1}`}
														aria-expanded={isNotesOpen}
													>
														<PiGearSixBold size={12} />
													</button>
													<button
														type="button"
														className={`wf-ctrl-btn ${isInsertingHere ? "active" : ""}`}
														onClick={() =>
															setInsertAfterIdx(isInsertingHere ? null : idx)
														}
														title="Insert step below"
														aria-label={`Insert step after step ${idx + 1}`}
													>
														<PiPlusBold size={12} />
													</button>
													<button
														type="button"
														className="wf-ctrl-btn danger"
														onClick={() => removeStep(idx)}
														title="Remove step"
														aria-label={`Remove step ${idx + 1}`}
													>
														<PiXBold size={12} />
													</button>
												</div>
											</div>

											{isNotesOpen ? (
												<StepSettingsPanel
													idx={idx}
													step={step}
													summary={summary}
													skills={skills}
													permissionGroups={permissionGroups}
													workflowPermissions={workflowPermissions}
													onPatch={(patch) => patchStep(idx, patch)}
													onClose={() => setNotesOpenIdx(null)}
												/>
											) : null}

											{isInsertingHere ? (
												<div className="wf-insert-drawer">
													<div className="row-between">
														<span className="wf-insert-label">
															Insert agent after step #{idx + 1}:
														</span>
														<button
															type="button"
															className="wf-insert-cancel"
															onClick={() => setInsertAfterIdx(null)}
														>
															Cancel
														</button>
													</div>
													{agents.length === 0 ? (
														<span className="muted">
															No agents available in workspace.
														</span>
													) : (
														<div className="wf-picker-chips">
															{agents.map((ag) => (
																<button
																	key={ag.name}
																	type="button"
																	className="wf-agent-chip"
																	onClick={() => insertStepAfter(idx, ag.name)}
																	title={ag.description || ag.name}
																>
																	<PiPlusBold size={11} />
																	<span>{ag.name}</span>
																</button>
															))}
														</div>
													)}
												</div>
											) : null}

											{idx < steps.length - 1 ? (
												<div className="wf-connector" aria-hidden="true">
													{type === "parallel" ? (
														<span className="wf-connector-pill parallel">
															⇉ concurrent
														</span>
													) : (
														<>
															<span className="wf-connector-stem" />
															<span className="wf-connector-pill">↓ then</span>
															<span className="wf-connector-stem" />
														</>
													)}
												</div>
											) : null}
										</div>
									);
								})}
							</div>

							{type === "loop" ? (
								<div className="wf-loop-footer">
									<PiArrowsClockwiseBold size={13} />
									<span>
										↺ Repeats up to {effectiveMaxIterations}×{" "}
										{steps.length > 1 ? `(step ${steps.length} → step 1)` : ""}
									</span>
								</div>
							) : null}
						</>
					)}
				</div>

				{/* + Add agent step picker bar */}
				<div className="wf-add-bar">
					<div className="wf-add-bar-label">
						<PiPlusBold size={12} />
						<span>Add agent step</span>
					</div>
					{agents.length === 0 ? (
						<span className="muted">
							No agents defined yet. Create an agent in Workspace → Agents first.
						</span>
					) : (
						<div className="wf-picker-chips">
							{agents.map((ag) => (
								<button
									key={ag.name}
									type="button"
									className="wf-agent-chip"
									onClick={() => appendStep(ag.name)}
									title={ag.description ? `${ag.name} — ${ag.description}` : ag.name}
								>
									<PiPlusBold size={11} className="wf-agent-chip-plus" />
									<span>{ag.name}</span>
								</button>
							))}
						</div>
					)}
				</div>
			</div>
		</div>
	);
}

function StepOverrideBadges({ step }: { step: WorkflowStep }) {
	const grants = step.permissions.filter((p) => !p.startsWith("!")).length;
	const denies = step.permissions.length - grants;
	return (
		<>
			{step.notes.trim() ? (
				<Badge variant="neutral">
					<PiNotePencilBold size={11} style={{ marginRight: 4 }} />
					notes
				</Badge>
			) : null}
			{grants > 0 ? (
				<Badge variant="accent">
					<PiShieldCheckBold size={11} style={{ marginRight: 4 }} />+{grants}{" "}
					{grants === 1 ? "permission" : "permissions"}
				</Badge>
			) : null}
			{denies > 0 ? (
				<Badge variant="danger">
					<PiShieldCheckBold size={11} style={{ marginRight: 4 }} />
					{denies} {denies === 1 ? "deny" : "denies"}
				</Badge>
			) : null}
			{step.skills.length > 0 ? (
				<Badge variant="accent">
					<PiPuzzlePieceBold size={11} style={{ marginRight: 4 }} />+{step.skills.length}{" "}
					{step.skills.length === 1 ? "skill" : "skills"}
				</Badge>
			) : null}
		</>
	);
}

function PermissionBadges({ perms, empty }: { perms: string[]; empty: string }) {
	if (perms.length === 0) return <span className="muted">{empty}</span>;
	return (
		<div className="wf-step-perms">
			{perms.map((perm) => (
				<Badge key={perm} variant={perm.startsWith("!") ? "danger" : "neutral"}>
					{perm}
				</Badge>
			))}
		</div>
	);
}

/** Per-step settings: everything here applies only while the agent runs as this step. */
function StepSettingsPanel({
	idx,
	step,
	summary,
	skills,
	permissionGroups,
	workflowPermissions,
	onPatch,
	onClose,
}: {
	idx: number;
	step: WorkflowStep;
	summary: WorkspaceAgentSummary | undefined;
	skills: string[];
	permissionGroups: ResourcePermissionGroup[];
	workflowPermissions: PermissionRef[];
	onPatch: (patch: Partial<Omit<WorkflowStep, "agent">>) => void;
	onClose: () => void;
}) {
	const agentSkills = new Set(summary?.skills ?? []);
	const editableGroups = permissionGroups.filter((g) => !g.locked);

	function toggleSkill(skill: string) {
		onPatch({
			skills: step.skills.includes(skill)
				? step.skills.filter((s) => s !== skill)
				: [...step.skills, skill],
		});
	}

	return (
		<div className="wf-step-notes-drawer">
			<div className="row-between">
				<span className="wf-insert-label">
					Step {idx + 1} settings for <code>{step.agent}</code>
				</span>
				<button type="button" className="wf-insert-cancel" onClick={onClose}>
					Done
				</button>
			</div>

			<Tabs defaultValue="notes" className="wf-step-tabs">
				<TabsList>
					<Tab value="notes">
						<PiNotePencilBold size={12} /> Notes
					</Tab>
					<Tab value="permissions">
						<PiShieldCheckBold size={12} /> Permissions
						{step.permissions.length > 0 ? ` (${step.permissions.length})` : ""}
					</Tab>
					<Tab value="skills">
						<PiPuzzlePieceBold size={12} /> Skills
						{step.skills.length > 0 ? ` (${step.skills.length})` : ""}
					</Tab>
				</TabsList>

				<TabsPanel value="notes" className="wf-step-tab-panel">
					<LiveMarkdownEditor
						value={step.notes}
						onChange={(notes) => onPatch({ notes })}
						minHeight={110}
						placeholder={`Instructions for ${step.agent} at this step only: expected inputs, what to produce, hand-off to the next step...`}
					/>
					<span className="muted">
						Added to {step.agent}'s instructions for this step only.
					</span>
				</TabsPanel>

				<TabsPanel value="permissions" className="wf-step-tab-panel">
					<div className="wf-inherited">
						<div className="wf-inherited-row">
							<span className="wf-inherited-label">From agent</span>
							<PermissionBadges perms={summary?.permissions ?? []} empty="None" />
						</div>
						<div className="wf-inherited-row">
							<span className="wf-inherited-label">From workflow</span>
							<PermissionBadges perms={workflowPermissions} empty="None" />
						</div>
					</div>
					<PermissionPicker
						value={step.permissions}
						onChange={(permissions) => onPatch({ permissions })}
						groups={editableGroups}
						allowDeny
					/>
					<span className="muted">
						Click a profile to grant it for this step, and click again to deny it. Denies
						apply to this step only. Grants also reach the agent's gateway token, which is
						shared by every place the agent runs.
					</span>
				</TabsPanel>

				<TabsPanel value="skills" className="wf-step-tab-panel">
					{skills.length === 0 ? (
						<span className="muted">No skills in this workspace yet.</span>
					) : (
						<div className="chip-grid">
							{skills.map((sk) =>
								agentSkills.has(sk) ? (
									<Checkbox key={sk} checked disabled>
										{sk} <span className="muted">(agent)</span>
									</Checkbox>
								) : (
									<Checkbox
										key={sk}
										checked={step.skills.includes(sk)}
										onCheckedChange={() => toggleSkill(sk)}
									>
										{sk}
									</Checkbox>
								),
							)}
						</div>
					)}
					<span className="muted">
						Extra skills for this step: their instructions and permissions are added on
						top of the agent's own skills.
					</span>
				</TabsPanel>
			</Tabs>
		</div>
	);
}
