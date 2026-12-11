import { loadWorkspaceSpecsForAuth } from "./auth/ability.server";
import { vault } from "./secrets.server";
import { loadProviders, loadResourceRegistry } from "./workspace.server";
import {
	compileGatewayPolicy as compileSharedGatewayPolicy,
	type CompiledPolicyResult,
} from "@agent-stack/auth";
import fs from "node:fs";

export type { CompiledPolicyResult };

export function compileGatewayPolicy(): CompiledPolicyResult {
	const registry = loadResourceRegistry();
	const providers = loadProviders();
	const { agents, skills, workflows } = loadWorkspaceSpecsForAuth();

	return compileSharedGatewayPolicy({
		registry,
		providers,
		agents,
		skills,
		workflows,
		secrets: vault,
	});
}

export async function pushPolicyToK8sConfigMap(
	policyYaml: string,
): Promise<{ synced: boolean; note: string }> {
	const saTokenPath = "/var/run/secrets/kubernetes.io/serviceaccount/token";
	const k8sHost = process.env.KUBERNETES_SERVICE_HOST;
	const k8sPort = process.env.KUBERNETES_SERVICE_PORT || "443";
	const ns = process.env.K8S_NAMESPACE || "agent-stack";

	if (!k8sHost || !fs.existsSync(saTokenPath)) {
		return { synced: false, note: "Compiled locally (not running in Kubernetes)" };
	}

	try {
		const token = fs.readFileSync(saTokenPath, "utf8").trim();
		const url = `https://${k8sHost}:${k8sPort}/api/v1/namespaces/${ns}/configmaps/agentgateway-config-template`;
		const res = await fetch(url, {
			method: "PATCH",
			headers: {
				Authorization: `Bearer ${token}`,
				"Content-Type": "application/strategic-merge-patch+json",
			},
			body: JSON.stringify({ data: { "agentgateway-config.yaml": policyYaml } }),
		});
		if (!res.ok) {
			return { synced: false, note: `ConfigMap patch failed (${res.status})` };
		}
		return {
			synced: true,
			note: "Updated agentgateway-config-template ConfigMap in Kubernetes",
		};
	} catch (err) {
		return { synced: false, note: `ConfigMap sync error: ${String(err)}` };
	}
}
