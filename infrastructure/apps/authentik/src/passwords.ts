import type { Cradle } from "./container";
import type { Output } from "@pulumi/pulumi";
import { PolicyPassword, StagePromptField } from "@pulumi/authentik";
import { asFunction } from "awilix";

export interface Passwords {
	/** `password` and `password_repeat`; Authentik checks that the two match. */
	fields: Output<string>[];
	/** Validation policy for prompts that set a password. */
	strength: Output<string>;
}

/**
 * The fields and rules for choosing a password, shared by sign-up and password reset:
 * at least 12 characters, not easily guessed, and not seen in a known data breach
 * (Have I Been Pwned, which only ever receives the first five characters of a hash).
 */
export const passwords = asFunction(({ provider, root }: Cradle): Passwords => {
	const options = { provider, parent: root };
	const field = (name: string, fieldKey: string, label: string, order: number) =>
		new StagePromptField(
			name,
			{
				name,
				fieldKey,
				label,
				type: "password",
				required: true,
				order,
				placeholder: label,
			},
			options,
		).id;
	const strength = new PolicyPassword(
		"password-strength",
		{
			name: "password-strength",
			passwordField: "password",
			errorMessage:
				"Choose a password of at least 12 characters that isn't easy to guess or known from a data breach.",
			checkStaticRules: true,
			lengthMin: 12,
			amountDigits: 0,
			amountLowercase: 0,
			amountUppercase: 0,
			amountSymbols: 0,
			checkZxcvbn: true,
			zxcvbnScoreThreshold: 2,
			checkHaveIBeenPwned: true,
			hibpAllowedCount: 0,
		},
		options,
	);
	return {
		fields: [
			field("new-password", "password", "Password", 100),
			field("new-password-repeat", "password_repeat", "Password (again)", 101),
		],
		strength: strength.id,
	};
}).singleton();
