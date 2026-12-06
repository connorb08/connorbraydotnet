import type { MockResourceArgs } from "@pulumi/pulumi/runtime";
import { resolveOutput } from "./mock-runtime";
import { isSecret, runtime } from "@pulumi/pulumi";
import { expect, test } from "bun:test";

test("configures an explicit Portainer provider from cluster stack outputs", async () => {
	const resources: MockResourceArgs[] = [];
	await runtime.setMocks(
		{
			newResource: (args) => {
				resources.push(args);
				const state = { ...args.inputs };
				if (args.type === "pulumi:pulumi:StackReference") {
					if (args.inputs.name === "organization/cluster/dev") {
						state.outputs = {
							portainerUrl: "https://portainer.example-tailnet.ts.net",
							portainerAdminPassword: "test-admin-password",
						};
						state.secretOutputNames = ["portainerAdminPassword"];
					} else {
						throw new Error(`Unexpected stack reference: ${args.inputs.name}`);
					}
				}
				return { id: args.name, state };
			},
			call: (args) => args.inputs,
		},
		"portainer",
		"test",
		false,
	);

	try {
		await runtime.runInPulumiStack(async () => {
			const app = await import("../apps/portainer/src/index");
			expect(await isSecret(app.portainerEndpoint)).toBe(false);
			expect(await resolveOutput(app.portainerEndpoint)).toBe(
				"https://portainer.example-tailnet.ts.net",
			);
			return {};
		});
	} finally {
		await runtime.disconnect();
	}

	const providers = resources.filter(
		(resource) => resource.type === "pulumi:providers:portainer",
	);
	expect(providers).toHaveLength(1);
	expect(providers[0]?.inputs).toMatchObject({
		endpoint: "https://portainer.example-tailnet.ts.net",
		apiUser: { value: "admin" },
		apiPassword: { value: "test-admin-password" },
	});
});
