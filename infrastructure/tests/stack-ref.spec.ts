import type { Output } from "@pulumi/pulumi";
import { TypedStackReference } from "../shared/src/stack-ref";
import { requireRecord } from "../shared/src/transforms";
import { resolveOutput } from "./mock-runtime";
import { isSecret, output, runtime } from "@pulumi/pulumi";
import { expect, expectTypeOf, test } from "bun:test";

test("reads typed cross-project outputs while preserving secrets and optional outputs", async () => {
	await runtime.setMocks(
		{
			newResource: (args) => {
				const inputs = requireRecord(args.inputs, "Mock inputs must be a mapping.");
				if (args.type === "pulumi:pulumi:StackReference") {
					return {
						id: args.name,
						state: {
							...inputs,
							outputs: {
								awsRegion: "us-east-2",
								vaultAwsSecretAccessKey: "test-key",
							},
							secretOutputNames: ["vaultAwsSecretAccessKey"],
						},
					};
				}
				return { id: args.name, state: inputs };
			},
			call: (args) => args.inputs,
		},
		"Vault",
		"test",
		false,
	);

	try {
		await runtime.runInPulumiStack(async () => {
			const amazon = new TypedStackReference<typeof import("../cloud/amazon/src/index")>(
				"amazon",
				{
					name: "organization/Infrastructure/dev",
				},
			);
			const address = amazon.requireOutput(output("awsRegion"));
			expectTypeOf(address).toEqualTypeOf<Output<string>>();
			expectTypeOf(amazon.getOutput("ecrReadRoleArn")).toEqualTypeOf<
				Output<string | undefined>
			>();
			expect(await resolveOutput(amazon.name)).toBe("organization/Infrastructure/dev");
			expect(await resolveOutput(address)).toBe("us-east-2");
			expect(await isSecret(address)).toBe(false);
			expect(await isSecret(amazon.requireOutput("vaultAwsSecretAccessKey"))).toBe(true);
			expect(await resolveOutput(amazon.getOutput("ecrReadRoleArn"))).toBeUndefined();
			return {};
		});
	} finally {
		await runtime.disconnect();
	}
});
