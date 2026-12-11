import type {
	AgentSpec,
	ProvidersFile,
	ProviderSpec,
	ResolvedModel,
	SkillSpec,
} from "./workspace-types";
import type { SecretsProvider } from "@agent-stack/secrets";
import fs from "node:fs";
import YAML from "yaml";

export interface FallbackLLMConfig {
	llmProvider: string;
	llmBaseURL: string;
	llmAPIKey: string;
	llmModel: string;
}

export function loadProviders(
	filePath: string,
	fallback: FallbackLLMConfig,
): ProvidersFile {
	const defaultPf: ProvidersFile = {
		default_provider: "default",
		providers: {
			default: {
				type: fallback.llmProvider === "gemini" ? "gemini" : "openai",
				base_url: fallback.llmBaseURL.replace(/\/+$/, ""),
				api_key_secret: "LLM_API_KEY",
				default_model: fallback.llmModel,
			},
		},
	};

	if (!filePath || !fs.existsSync(filePath)) return defaultPf;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- YAML boundary: providers.yaml is user-authored; missing/empty providers fall back to defaults below.
	const parsed = YAML.parse(
		fs.readFileSync(filePath, "utf8"),
	) as Partial<ProvidersFile> | null;
	if (!parsed?.providers || Object.keys(parsed.providers).length === 0) return defaultPf;

	const providers: Record<string, ProviderSpec> = {};
	for (const [name, p] of Object.entries(parsed.providers)) {
		providers[name] = {
			type: p.type === "gemini" ? "gemini" : "openai",
			base_url: (p.base_url || "").trim().replace(/\/+$/, ""),
			api_key_secret: (p.api_key_secret || "").trim(),
			default_model: (p.default_model || "").trim(),
			description: p.description,
		};
	}

	return {
		default_provider:
			parsed.default_provider || Object.keys(providers)[0] || "openrouter",
		providers,
	};
}

/**
 * Multi-LLM cascade resolution:
 *   workflow override -> agent -> skill -> providers.yaml default -> env fallback
 */
export function resolveModelForAgent(opts: {
	spec: AgentSpec;
	skills: Record<string, SkillSpec>;
	wfProvider?: string;
	wfModel?: string;
	providers: ProvidersFile;
	fallback: FallbackLLMConfig;
	secrets: SecretsProvider;
}): ResolvedModel {
	let providerName = (opts.wfProvider || "").trim();
	let modelName = (opts.wfModel || "").trim();

	if (!providerName) providerName = (opts.spec.provider || "").trim();
	if (!modelName) modelName = (opts.spec.model || "").trim();

	for (const skName of opts.spec.skills || []) {
		const sk = opts.skills[skName];
		if (!sk) continue;
		if (!providerName && sk.provider?.trim()) providerName = sk.provider.trim();
		if (!modelName && sk.model?.trim()) modelName = sk.model.trim();
	}

	if (!providerName) providerName = opts.providers.default_provider;

	const pSpec = opts.providers.providers[providerName];
	if (!pSpec) {
		throw new Error(
			`Unknown LLM provider "${providerName}" (check workspace/providers.yaml)`,
		);
	}

	if (!modelName) modelName = pSpec.default_model || opts.fallback.llmModel;

	let apiKey = pSpec.api_key_secret
		? opts.secrets.resolveSecret(pSpec.api_key_secret) || ""
		: "";
	if (
		!apiKey &&
		(providerName === "default" ||
			providerName === opts.providers.default_provider ||
			pSpec.api_key_secret === "OPENROUTER_API_KEY")
	) {
		apiKey = opts.fallback.llmAPIKey;
	}

	return {
		providerName,
		providerType: pSpec.type,
		baseURL: pSpec.base_url || opts.fallback.llmBaseURL,
		apiKey,
		modelName,
	};
}
