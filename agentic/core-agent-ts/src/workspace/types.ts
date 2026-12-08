export type {
	AgentSpec,
	ProviderSpec,
	ProvidersFile,
	ResourceFile,
	ResourceSpec,
	RoleSpec,
	SkillSpec,
	WorkflowSpec,
} from "@agent-stack/resources";

export interface ResolvedGrant {
	resource: string;
	role: string;
	type: string;
	priority: number;
	tools: string[];
}
