import type { Cradle } from "./container";
import type { Output } from "@pulumi/pulumi";
import { Flow, FlowStageBinding, getFlowOutput, getStageOutput } from "@pulumi/authentik";
import { asFunction } from "awilix";

/** UUIDs of the flows every OIDC provider uses. */
export interface ProviderFlows {
	authorization: Output<string>;
	invalidation: Output<string>;
}

/**
 * Copies of the default provider authorization and invalidation flows without the
 * `%(app)s` title placeholder. Authentik embeds the raw title in the page before a stage
 * fills it in, so the stock titles flash "Redirecting to %(app)s".
 */
export const providerFlows = asFunction(({ provider, root }: Cradle): ProviderFlows => {
	const options = { provider, parent: root };
	// The SDK only exposes a flow's slug (as both `id` and `flowId`); the API wants its UUID.
	const uuidOf = (flow: Flow) => getFlowOutput({ slug: flow.slug }, options).id;
	const authorization = new Flow(
		"authorize",
		{
			slug: "authorize",
			name: "Authorize application",
			title: "Continue",
			designation: "authorization",
			authentication: "require_authenticated",
		},
		options,
	);
	const authorizationUuid = uuidOf(authorization);
	new FlowStageBinding(
		"authorize-consent",
		{
			target: authorizationUuid,
			// The blueprint's expiring consent stage, so existing consents still count.
			stage: getStageOutput({ name: "default-provider-authorization-consent" }, options)
				.id,
			order: 0,
		},
		options,
	);
	const invalidation = new Flow(
		"signed-out",
		{
			slug: "signed-out",
			name: "Logged out of application",
			title: "Signed out",
			designation: "invalidation",
			authentication: "none",
		},
		options,
	);
	return { authorization: authorizationUuid, invalidation: uuidOf(invalidation) };
}).singleton();
