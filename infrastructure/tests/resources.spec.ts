import type { ResourceTransformArgs } from "@pulumi/pulumi";
import { normalizeDownwardApi } from "../shared/src/transforms";
import { loadPrograms, registrations, resolveOutput, resources } from "./mock-runtime";
import { isSecret } from "@pulumi/pulumi";
import { beforeAll, describe, expect, test } from "bun:test";

let programs: Awaited<ReturnType<typeof loadPrograms>>;
beforeAll(async () => {
	programs = await loadPrograms();
});

describe("Infrastructure safeguards", () => {
	test("marks the Vault AWS secret access key as secret", async () => {
		expect(await isSecret(programs.amazon.vaultAwsSecretAccessKey)).toBe(true);
	});

	test("protects backend state resources", async () => {
		const named = await Promise.all(
			registrations.map(async (args) => ({
				args,
				urn: await resolveOutput(args.resource.urn),
			})),
		);
		const registration = (name: string, type?: string) => {
			const value = named.find(
				(entry) =>
					entry.urn.split("::").at(-1) === name &&
					(type === undefined || entry.urn.split("::").at(2)?.endsWith(type)),
			);
			if (value === undefined) {
				throw new Error(`Missing registration: ${name} (${type})`);
			}
			return value.args;
		};
		expect(registration("state-bucket").opts.protect).toBe(true);
		expect(registration("state-secrets-key", "aws:kms/key:Key").opts.protect).toBe(true);
	});
});

test("creates a rotating KMS key and exports a region-qualified secrets provider URL", async () => {
	const key = resources.find(
		(resource) =>
			resource.type === "aws:kms/key:Key" && resource.name === "state-secrets-key",
	);
	expect(key?.inputs).toMatchObject({
		customerMasterKeySpec: "SYMMETRIC_DEFAULT",
		keyUsage: "ENCRYPT_DECRYPT",
		enableKeyRotation: true,
		rotationPeriodInDays: 365,
		deletionWindowInDays: 30,
	});
	const [keyId, keyArn, providerUrl, policyArn] = await Promise.all([
		resolveOutput(programs.backend.stateSecretsKeyId),
		resolveOutput(programs.backend.stateSecretsKeyArn),
		resolveOutput(programs.backend.stateSecretsProviderUrl),
		resolveOutput(programs.backend.stateSecretsPolicyArn),
	]);
	expect(keyId).toBe("12345678-1234-1234-1234-123456789012");
	expect(keyArn).toBe(
		"arn:aws:kms:us-east-2:123456789012:key/12345678-1234-1234-1234-123456789012",
	);
	expect(providerUrl).toBe(
		"awskms://12345678-1234-1234-1234-123456789012?region=us-east-2",
	);
	expect(policyArn).toBe("arn:aws:iam::123456789012:policy/test");
	const accessPolicy = resources.find(
		(resource) =>
			resource.type === "aws:iam/policy:Policy" &&
			resource.name === "state-secrets-access",
	);
	const policy = accessPolicy?.inputs.policy;
	if (typeof policy !== "string") {
		throw new Error("Missing serialized KMS access policy.");
	}
	expect(JSON.parse(policy)).toEqual({
		Version: "2012-10-17",
		Statement: [
			{
				Sid: "UsePulumiSecretsKey",
				Effect: "Allow",
				Action: ["kms:Encrypt", "kms:Decrypt"],
				Resource: keyArn,
			},
		],
	});
});

describe("Helm resource transforms", () => {
	// oxlint-disable max-lines-per-function -- Test function is long but necessary for coverage.
	test("normalizes downward API defaults without mutating inputs or explicit versions", () => {
		const args: ResourceTransformArgs = {
			type: "kubernetes:apps/v1:Deployment",
			name: "operator",
			custom: true,
			opts: {},
			props: {
				spec: {
					template: {
						spec: {
							containers: [
								{
									name: "operator",
									env: [
										{
											name: "POD_NAME",
											valueFrom: { fieldRef: { fieldPath: "metadata.name" } },
										},
										{
											name: "POD_UID",
											valueFrom: {
												fieldRef: {
													fieldPath: "metadata.uid",
													apiVersion: "v1",
												},
											},
										},
										{ name: "NORMAL", value: "preserved" },
									],
								},
							],
						},
					},
				},
			},
		};
		const original = structuredClone(args.props);
		const result = normalizeDownwardApi(args);
		expect(
			result?.props.spec.template.spec.containers[0].env[0].valueFrom.fieldRef,
		).toEqual({
			fieldPath: "metadata.name",
			apiVersion: "v1",
		});
		expect(result?.props.spec.template.spec.containers[0].env[1]).toEqual(
			args.props.spec.template.spec.containers[0].env[1],
		);
		expect(args.props).toEqual(original);
		expect(result?.opts).toBe(args.opts);
		expect(
			normalizeDownwardApi({ ...args, type: "kubernetes:core/v1:Service" }),
		).toBeUndefined();
		expect(() => normalizeDownwardApi({ ...args, props: {} })).toThrow();
	});
});
