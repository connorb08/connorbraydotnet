import type { Cradle } from "./container";
import type { BuiltFlow } from "./flow";
import { createFlow } from "./flow";
import {
	getPolicyExpressionOutput,
	getStageOutput,
	StageAuthenticatorValidate,
	StageIdentification,
} from "@pulumi/authentik";
import { asFunction } from "awilix";

/**
 * A copy of `default-authentication-flow` with our own title. Authentik's default blueprint
 * re-applies "Welcome to authentik!" to the stock flow, so the brand points here instead.
 *
 * The first step is our own: it takes a username or email, offers saved passkeys (the
 * browser suggests them in the username field), and links "Forgot password?" to the reset
 * flow. The other stages and their skip policies are the blueprint's own, looked up by
 * name: a passkey sign-in skips both the password and the second factor.
 */
export const signIn = asFunction((cradle: Cradle): BuiltFlow => {
	const { recovery } = cradle;
	const options = { provider: cradle.provider, parent: cradle.root };
	const stage = (name: string) => getStageOutput({ name }, options).id;
	const policy = (name: string) => getPolicyExpressionOutput({ name }, options).id;
	const flow = createFlow(
		{
			slug: "sign-in",
			name: "Sign in",
			title: "Sign in",
			designation: "authentication",
			authentication: "none",
		},
		cradle,
	);
	// Checks a passkey offered in the username field. Identification wants a validate stage
	// here, not the passkey setup stage.
	const passkey = new StageAuthenticatorValidate(
		"sign-in-passkey",
		{
			name: "sign-in-passkey",
			deviceClasses: ["webauthn"],
			webauthnUserVerification: "required",
			// It only runs when someone offers a passkey, so there's nothing to set up here.
			notConfiguredAction: "deny",
		},
		options,
	);
	const identification = new StageIdentification(
		"sign-in-identification",
		{
			name: "sign-in-identification",
			userFields: ["username", "email"],
			caseInsensitiveMatching: true,
			pretendUserExists: true,
			showMatchedUser: true,
			enableRememberMe: true,
			webauthnStage: passkey.id,
			recoveryFlow: recovery.uuid,
		},
		options,
	);
	flow.bind("identification", 10, identification.id);
	flow.bind(
		"password",
		20,
		stage("default-authentication-password"),
		policy("default-authentication-flow-password-stage"),
	);
	flow.bind(
		"mfa",
		30,
		stage("default-authentication-mfa-validation"),
		policy("default-authentication-flow-authenticator-validate-stage"),
	);
	flow.bind("login", 100, stage("default-authentication-login"));
	return flow;
}).singleton();
