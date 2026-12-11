import type {
	ResourceKind,
	StorageDriverInfo,
	TopLevelDocument,
	WorkspaceBackendDescriptor,
	WorkspaceDocument,
	WorkspaceEntityKind,
} from "@agent-stack/resources";

export type WorkspaceEditorMode = "form" | "markdown" | "json";

export type WorkspaceSection = "agents" | "skills" | "workflows" | "memory";

export type WorkspaceStudioTab =
	| WorkspaceEntityKind
	| "SOUL.md"
	| "MEMORY.md"
	| "storage";

export interface ResourcePermissionGroup {
	resourceId: string;
	kind: ResourceKind;
	description: string;
	locked: boolean;
	roles: string[];
}

export interface WorkspaceAgentSummary {
	name: string;
	description: string;
	permissions: string[];
	skills: string[];
}

export interface WorkspaceEditorContext {
	providers: string[];
	skills: string[];
	skillPermissions: Record<string, string[]>;
	agents: string[];
	agentSummaries: WorkspaceAgentSummary[];
	permissionGroups: ResourcePermissionGroup[];
}

export interface WorkspaceStudioLoaderData {
	section: WorkspaceSection;
	soul: TopLevelDocument;
	memory: TopLevelDocument;
	agents: Extract<WorkspaceDocument, { kind: "agents" }>[];
	skills: Extract<WorkspaceDocument, { kind: "skills" }>[];
	workflows: Extract<WorkspaceDocument, { kind: "workflows" }>[];
	providers: string[];
	permissionGroups: ResourcePermissionGroup[];
	backend: WorkspaceBackendDescriptor;
	storageDrivers: readonly StorageDriverInfo[];
}
