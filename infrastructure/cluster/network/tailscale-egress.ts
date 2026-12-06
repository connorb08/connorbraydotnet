import type { types } from "@pulumi/kubernetes";
import type { CustomResourceOptions, Resource } from "@pulumi/pulumi";
import { core } from "@pulumi/kubernetes";
import { output } from "@pulumi/pulumi";

interface TailscaleEgressArgs {
	tailnetFqdn: string;
	tags: readonly string[];
	metadata: types.input.meta.v1.ObjectMeta;
}

export function createTailscaleEgress(
	name: string,
	{ tailnetFqdn, tags, metadata }: TailscaleEgressArgs,
	operator: Resource,
	options?: CustomResourceOptions,
): core.v1.Service {
	return new core.v1.Service(
		name,
		{
			metadata: {
				...metadata,
				annotations: output(metadata.annotations ?? {}).apply((annotations) => ({
					...annotations,
					"tailscale.com/tailnet-fqdn": tailnetFqdn,
					"tailscale.com/tags": tags.join(","),
				})),
			},
			spec: {
				type: "ExternalName",
				externalName: "placeholder",
			},
		},
		{
			...options,
			ignoreChanges: [...(options?.ignoreChanges ?? []), "spec.externalName"],
			dependsOn: output(options?.dependsOn ?? []).apply((dependencies) => [
				...(Array.isArray(dependencies) ? dependencies : [dependencies]),
				operator,
			]),
		},
	);
}
