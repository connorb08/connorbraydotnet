import type { CustomResourceOptions, Input, Output, Unwrap } from "@pulumi/pulumi";
import { StackReference } from "@pulumi/pulumi";

/**
 * Deployed Pulumi project names, keyed by the name used in code.
 *
 * This module deliberately knows nothing about the *shape* of each stack's
 * outputs: stacks depend on `inf-shared`, so importing their types here would
 * create a dependency cycle. Consumers pass the producer's module type instead:
 *
 * ```ts
 * import type * as Cluster from "inf-cluster";
 * const cluster = StackRef<typeof Cluster>("cluster");
 * ```
 */
export const stackProjects = {
	authentik: "authentik",
	backend: "Backend",
	aws: "aws",
	oracle: "Oracle",
	cloudflare: "Cloudflare",
	cluster: "cluster",
} as const;

export type StackProject = keyof typeof stackProjects;

/** The resolved outputs of a stack program, given its module type. */
export type StackOutputs<Module> = Unwrap<Module>;

export const stackName = (project: StackProject, stack = "dev") =>
	`organization/${stackProjects[project]}/${stack}`;

/**
 * A `StackReference` whose outputs are typed from the producing stack's module,
 * e.g. `TypedStackReference<typeof import("inf-cluster")>`.
 */
export class TypedStackReference<Module> extends StackReference {
	public override getOutput<Key extends keyof StackOutputs<Module> & string>(
		name: Input<Key>,
	): Output<StackOutputs<Module>[Key] | undefined> {
		return super.getOutput(name);
	}

	public override requireOutput<Key extends keyof StackOutputs<Module> & string>(
		name: Input<Key>,
	): Output<StackOutputs<Module>[Key]> {
		// We know the output will match the expected type
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion
		return super.requireOutput(name) as Output<StackOutputs<Module>[Key]>;
	}
}

export const StackRef = <Module>(
	project: StackProject,
	stack?: string,
	options?: CustomResourceOptions,
) => {
	return new TypedStackReference<Module>(
		project,
		{ name: stackName(project, stack) },
		options,
	);
};
