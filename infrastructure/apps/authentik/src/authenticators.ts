import type { Cradle } from "./container";
import type { Output } from "@pulumi/pulumi";
import { createFlow } from "./flow";
import {
	StageAuthenticatorStatic,
	StageAuthenticatorTotp,
	StageAuthenticatorWebauthn,
} from "@pulumi/authentik";
import { asFunction } from "awilix";

/** Stage UUIDs of the second factors people can set up. */
export interface Authenticators {
	/** Passkeys: phones, laptops and security keys. They also sign in without a password. */
	passkey: Output<string>;
	/** Six-digit codes from an authenticator app. */
	totp: Output<string>;
	/** Single-use backup codes, for when the other factors are lost. */
	backupCodes: Output<string>;
}

/**
 * Setup stages for each kind of second factor, each with a flow that runs it so people can
 * add one from their account settings (MFA devices) at any time.
 */
export const authenticators = asFunction((cradle: Cradle): Authenticators => {
	const options = { provider: cradle.provider, parent: cradle.root };
	const setupFlow = (slug: string, title: string) =>
		createFlow(
			{
				slug,
				name: title,
				title,
				designation: "stage_configuration",
				authentication: "require_authenticated",
			},
			cradle,
		);

	const passkeyFlow = setupFlow("add-passkey", "Add a passkey");
	const passkey = new StageAuthenticatorWebauthn(
		"passkey",
		{
			name: "passkey",
			friendlyName: "Passkey",
			configureFlow: passkeyFlow.uuid,
			// Discoverable credentials are what let a passkey sign in without a username.
			residentKeyRequirement: "required",
			userVerification: "required",
		},
		options,
	);
	passkeyFlow.bind("setup", 0, passkey.id);

	const totpFlow = setupFlow("add-authenticator-app", "Add an authenticator app");
	const totp = new StageAuthenticatorTotp(
		"authenticator-app",
		{
			name: "authenticator-app",
			friendlyName: "Authenticator app",
			configureFlow: totpFlow.uuid,
			digits: "6",
		},
		options,
	);
	totpFlow.bind("setup", 0, totp.id);

	const backupFlow = setupFlow("add-backup-codes", "Create backup codes");
	const backupCodes = new StageAuthenticatorStatic(
		"backup-codes",
		{
			name: "backup-codes",
			friendlyName: "Backup codes",
			configureFlow: backupFlow.uuid,
			tokenCount: 10,
			tokenLength: 12,
		},
		options,
	);
	backupFlow.bind("setup", 0, backupCodes.id);

	return { passkey: passkey.id, totp: totp.id, backupCodes: backupCodes.id };
}).singleton();
