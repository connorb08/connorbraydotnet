import type { Cradle } from "./container";
import type { FlowArgs } from "@pulumi/authentik";
import type { Input, Output } from "@pulumi/pulumi";
import { Flow, FlowStageBinding, getFlowOutput, PolicyBinding } from "@pulumi/authentik";

export interface BuiltFlow {
	flow: Flow;
	/** The SDK only exposes the slug (as both `id` and `flowId`); the API wants the UUID. */
	uuid: Output<string>;
	/**
	 * Binds `stage` at `order` as `<slug>-<name>`. With `skipUnless`, the stage only runs
	 * when that policy passes, checked when the stage is reached, not when the flow starts.
	 */
	bind(
		name: string,
		order: number,
		stage: Input<string>,
		skipUnless?: Input<string>,
	): void;
}

export function createFlow(
	args: FlowArgs & { slug: string },
	{ provider, root }: Pick<Cradle, "provider" | "root">,
): BuiltFlow {
	const options = { provider, parent: root };
	const flow = new Flow(args.slug, args, options);
	const uuid = getFlowOutput({ slug: flow.slug }, options).id;
	return {
		flow,
		uuid,
		bind(name, order, stage, skipUnless) {
			const binding = new FlowStageBinding(
				`${args.slug}-${name}`,
				{ target: uuid, stage, order, reEvaluatePolicies: skipUnless !== undefined },
				options,
			);
			if (skipUnless !== undefined) {
				new PolicyBinding(
					`${args.slug}-${name}`,
					{ target: binding.id, policy: skipUnless, order: 10, failureResult: true },
					options,
				);
			}
		},
	};
}
