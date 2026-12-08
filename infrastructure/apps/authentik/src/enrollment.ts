import type { Cradle } from "./container";
import type { BuiltFlow } from "./flow";
import { createFlow } from "./flow";
import {
	getStageOutput,
	PolicyExpression,
	StageAuthenticatorValidate,
	StageInvitation,
	StagePrompt,
	StagePromptField,
	StageUserWrite,
} from "@pulumi/authentik";
import { asFunction } from "awilix";

/**
 * Sign-up by invitation only, at `/if/flow/join/?itoken=<invitation>`. Whoever creates the
 * invitation picks the username in its fixed data (`username: <name>`); the person sees it
 * but can't change it, then gives their name, email and a password, and sets up a passkey
 * or authenticator app before they're in. Apps are given by adding them to `<App> Users` /
 * `<App> Admins` in Authentik.
 */
export const enrollment = asFunction((cradle: Cradle): BuiltFlow => {
	const { authenticators, passwords } = cradle;
	const options = { provider: cradle.provider, parent: cradle.root };
	const flow = createFlow(
		{
			slug: "join",
			name: "Join",
			title: "Create your account",
			designation: "enrollment",
			authentication: "require_unauthenticated",
		},
		cradle,
	);
	const invitation = new StageInvitation(
		"join-invitation",
		{ name: "join-invitation", continueFlowWithoutInvitation: false },
		options,
	);
	const field = (
		name: string,
		args: {
			fieldKey: string;
			label: string;
			type: string;
			order: number;
			subText?: string;
		},
	) =>
		new StagePromptField(
			name,
			{ name, required: true, placeholder: args.label, ...args },
			options,
		).id;
	// The invitation's fixed data fills `prompt_data`, which a read-only field displays and
	// keeps: Authentik replaces whatever a read-only field submits with that value.
	const username = field("join-username", {
		fieldKey: "username",
		label: "Username",
		type: "text_read_only",
		order: 0,
		subText: "Chosen for you by whoever sent the invitation.",
	});
	const hasUsername = new PolicyExpression(
		"join-invitation-has-username",
		{
			name: "join-invitation-has-username",
			expression: [
				'prompt_data = request.context.get("prompt_data") or {}',
				'if str(prompt_data.get("username") or "").strip():',
				"    return True",
				'ak_message("This invitation has no username. Ask for a new invitation.")',
				"return False",
			].join("\n"),
		},
		options,
	);
	const details = new StagePrompt(
		"join-details",
		{
			name: "join-details",
			fields: [
				username,
				field("join-name", { fieldKey: "name", label: "Name", type: "text", order: 10 }),
				field("join-email", {
					fieldKey: "email",
					label: "Email",
					type: "email",
					order: 20,
					subText: "Used to reset your password.",
				}),
				...passwords.fields,
			],
			validationPolicies: [hasUsername.id, passwords.strength],
		},
		options,
	);
	const write = new StageUserWrite(
		"join-write",
		{
			name: "join-write",
			userCreationMode: "always_create",
			userType: "internal",
			createUsersAsInactive: false,
		},
		options,
	);
	const secondFactor = new StageAuthenticatorValidate(
		"join-second-factor",
		{
			name: "join-second-factor",
			deviceClasses: ["webauthn", "totp", "static"],
			// New accounts have no second factor yet, so this offers to set one up.
			notConfiguredAction: "configure",
			configurationStages: [authenticators.passkey, authenticators.totp],
		},
		options,
	);
	flow.bind("invitation", 0, invitation.id);
	flow.bind("details", 10, details.id);
	flow.bind("write", 20, write.id);
	flow.bind("second-factor", 30, secondFactor.id);
	flow.bind(
		"login",
		100,
		getStageOutput({ name: "default-authentication-login" }, options).id,
	);
	return flow;
}).singleton();
