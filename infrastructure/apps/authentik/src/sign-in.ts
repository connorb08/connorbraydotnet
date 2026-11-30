import type { Cradle } from "./container";
import type { Output } from "@pulumi/pulumi";
import {
	Flow,
	FlowStageBinding,
	getFlowOutput,
	getPolicyExpressionOutput,
	getStageOutput,
	PolicyBinding,
} from "@pulumi/authentik";
import { asFunction } from "awilix";

export interface SignIn {
	flow: Flow;
	uuid: Output<string>;
}

/**
 * A copy of `default-authentication-flow` with our own title. Authentik's default blueprint
 * re-applies "Welcome to authentik!" to the stock flow, so the brand points here instead.
 * The stages and their skip policies are the blueprint's own, looked up by name.
 */
export const signIn = asFunction(({ provider, root }: Cradle) => {
	const options = { provider, parent: root };
	const stage = (name: string) => getStageOutput({ name }, options).id;
	const policy = (name: string) => getPolicyExpressionOutput({ name }, options).id;
	const flow = new Flow(
		"sign-in",
		{
			slug: "sign-in",
			name: "Sign in",
			title: "Sign in",
			designation: "authentication",
			authentication: "none",
		},
		options,
	);
	// The SDK only exposes the slug (as both `id` and `flowId`); the API wants the flow's UUID.
	const flowUuid = getFlowOutput({ slug: flow.slug }, options).id;
	const bind = (
		name: string,
		order: number,
		stageName: string,
		optionalPolicy?: string,
	) => {
		const binding = new FlowStageBinding(
			`sign-in-${name}`,
			{
				target: flowUuid,
				stage: stage(stageName),
				order,
				reEvaluatePolicies: optionalPolicy !== undefined,
			},
			options,
		);
		if (optionalPolicy) {
			new PolicyBinding(
				`sign-in-${name}`,
				{
					target: binding.id,
					policy: policy(optionalPolicy),
					order: 10,
					failureResult: true,
				},
				options,
			);
		}
		return binding;
	};
	bind("identification", 10, "default-authentication-identification");
	bind(
		"password",
		20,
		"default-authentication-password",
		"default-authentication-flow-password-stage",
	);
	bind(
		"mfa",
		30,
		"default-authentication-mfa-validation",
		"default-authentication-flow-authenticator-validate-stage",
	);
	bind("login", 100, "default-authentication-login");
	return { flow, uuid: flowUuid };
}).singleton();
