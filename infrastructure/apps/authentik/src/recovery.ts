import type { StackConfig } from "./config";
import type { Cradle } from "./container";
import type { BuiltFlow } from "./flow";
import type { StageEmailArgs } from "@pulumi/authentik";
import { createFlow } from "./flow";
import {
	getStageOutput,
	StageEmail,
	StageIdentification,
	StagePrompt,
	StageUserWrite,
} from "@pulumi/authentik";
import { interpolate } from "@pulumi/pulumi";
import { asFunction } from "awilix";

/** SMTP settings for Cloudflare Email Service: implicit TLS on 465, token as password. */
export function smtpSettings({ email }: StackConfig): StageEmailArgs {
	return {
		useGlobalSettings: false,
		host: "smtp.mx.cloudflare.net",
		port: 465,
		useSsl: true,
		useTls: false,
		username: "api_token",
		password: email.smtpToken,
		// Authentik validates this as a bare address; a display name ("Name <addr>") is rejected.
		fromAddress: interpolate`identity@${email.senderDomain}`,
		timeout: 10,
	};
}

/**
 * "Forgot password?": find the account, email it a link, check a second factor if the
 * account has one (so an inbox alone isn't enough), then choose a new password.
 * Unknown usernames and addresses get the same "check your email" reply as real ones.
 */
export const recovery = asFunction((cradle: Cradle): BuiltFlow => {
	const { config, passwords } = cradle;
	const options = { provider: cradle.provider, parent: cradle.root };
	const stage = (name: string) => getStageOutput({ name }, options).id;
	const flow = createFlow(
		{
			slug: "reset-password",
			name: "Reset password",
			title: "Reset your password",
			designation: "recovery",
			authentication: "require_unauthenticated",
		},
		cradle,
	);
	const identification = new StageIdentification(
		"reset-password-identification",
		{
			name: "reset-password-identification",
			userFields: ["username", "email"],
			caseInsensitiveMatching: true,
			pretendUserExists: true,
			showMatchedUser: false,
		},
		options,
	);
	const email = new StageEmail(
		"reset-password-email",
		{
			...smtpSettings(config),
			name: "reset-password-email",
			subject: "Reset your password",
			template: "email/password_reset.html",
			tokenExpiry: "minutes=30",
			activateUserOnSuccess: true,
			recoveryMaxAttempts: 5,
			recoveryCacheTimeout: "minutes=5",
		},
		options,
	);
	const prompt = new StagePrompt(
		"reset-password-prompt",
		{
			name: "reset-password-prompt",
			fields: passwords.fields,
			validationPolicies: [passwords.strength],
		},
		options,
	);
	const write = new StageUserWrite(
		"reset-password-write",
		{ name: "reset-password-write", userCreationMode: "never_create" },
		options,
	);
	flow.bind("identification", 10, identification.id);
	flow.bind("email", 20, email.id);
	flow.bind("mfa", 30, stage("default-authentication-mfa-validation"));
	flow.bind("prompt", 40, prompt.id);
	flow.bind("write", 50, write.id);
	flow.bind("login", 100, stage("default-authentication-login"));
	return flow;
}).singleton();
