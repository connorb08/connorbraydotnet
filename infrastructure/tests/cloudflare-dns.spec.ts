import { isSecret, output, runtime } from "@pulumi/pulumi";
import { expect, test } from "bun:test";

// oxlint-disable-next-line max-lines-per-function
test("resolves DNS from Cloudflare and Oracle and exports a zone-scoped secret token", async () => {
	const records: Record<string, unknown>[] = [];
	const tokens: Record<string, unknown>[] = [];
	const buckets: Record<string, unknown>[] = [];
	const lookups: { token: string; inputs: Record<string, unknown> }[] = [];
	await runtime.setMocks(
		{
			newResource: (args) => {
				if (args.type === "cloudflare:index/dnsRecord:DnsRecord") {
					records.push(args.inputs);
				}
				if (args.type === "cloudflare:index/r2Bucket:R2Bucket") {
					buckets.push(args.inputs);
				}
				if (args.type === "pulumi:pulumi:StackReference") {
					expect(args.inputs.name).toBe("organization/Oracle/dev");
					return {
						id: args.name,
						state: { ...args.inputs, outputs: { publicIp: "203.0.113.42" } },
					};
				}
				if (args.type === "cloudflare:index/accountToken:AccountToken") {
					tokens.push(args.inputs);
					return {
						id: args.name,
						state: { ...args.inputs, value: "test-generated-token" },
					};
				}
				return { id: args.name, state: args.inputs };
			},
			call: (args) => {
				lookups.push({ token: args.token, inputs: args.inputs });
				if (args.token === "cloudflare:index/getZone:getZone") {
					const filter = args.inputs.filter;
					return {
						...args.inputs,
						id: filter.name === "bray.sh" ? "bray-zone" : "test-zone",
						account: { id: "test-account" },
					};
				}
				if (
					args.token ===
					"cloudflare:index/getAccountApiTokenPermissionGroupsList:getAccountApiTokenPermissionGroupsList"
				) {
					const name = String(args.inputs.name);
					const ids: Record<string, string> = {
						"DNS Write": "dns-write",
						"Zone Read": "zone-read",
						"Email Sending Write": "email-sending-write",
					};
					return {
						...args.inputs,
						results: [
							{
								id: ids[name],
								name,
								scopes: [
									name === "Email Sending Write"
										? "com.cloudflare.api.account"
										: "com.cloudflare.api.account.zone",
								],
							},
						],
					};
				}
				throw new Error(`Unexpected provider lookup: ${args.token}`);
			},
		},
		"Cloudflare",
		"test",
		false,
	);
	runtime.setAllConfig({
		"Cloudflare:oracleStack": "organization/Oracle/dev",
	});
	let tokenIsSecret = false;
	let smtpTokenIsSecret = false;
	let senderDomain = "";
	const protectedBuckets: string[] = [];
	await runtime.runInPulumiStack(async () => {
		runtime.registerStackTransformation((args) => {
			if (args.type === "cloudflare:index/r2Bucket:R2Bucket" && args.opts.protect) {
				protectedBuckets.push(args.name);
			}
			return undefined;
		});
		const dns = await import("../cloud/cloudflare/index");
		tokenIsSecret = await isSecret(dns.certManagerToken);
		smtpTokenIsSecret = await isSecret(dns.emailSmtpToken);
		senderDomain = dns.emailSenderDomain;
		return {
			hostname: output(dns.authentikHostname),
			recordId: dns.authentikRecordId,
			brayRecordIds: dns.brayRecordIds,
			netbirdProxyDomain: output(dns.netbirdProxyDomain),
			netbirdProxyRecordIds: dns.netbirdProxyRecordIds,
		};
	});
	await runtime.disconnect();
	expect(tokenIsSecret).toBe(true);
	expect(smtpTokenIsSecret).toBe(true);
	expect(senderDomain).toBe("mail.bray.sh");
	expect(buckets).toEqual([
		{ accountId: "test-account", name: "gallery" },
		{ accountId: "test-account", name: "gallery-preview" },
	]);
	expect(protectedBuckets).toEqual(["gallery", "gallery-preview"]);
	expect(records).toHaveLength(5);
	expect(records).toEqual(
		expect.arrayContaining([
			{
				zoneId: "test-zone",
				name: "identity.connorbray.net",
				type: "A",
				content: "203.0.113.42",
				proxied: false,
				ttl: 300,
			},
			{
				zoneId: "bray-zone",
				name: "bray.sh",
				type: "A",
				content: "203.0.113.42",
				proxied: false,
				ttl: 300,
			},
			{
				zoneId: "bray-zone",
				name: "*.bray.sh",
				type: "CNAME",
				content: "pxy.bray.sh",
				proxied: false,
				ttl: 300,
			},
			{
				zoneId: "bray-zone",
				name: "pxy.bray.sh",
				type: "A",
				content: "203.0.113.42",
				proxied: false,
				ttl: 300,
			},
			{
				zoneId: "bray-zone",
				name: "*.pxy.bray.sh",
				type: "CNAME",
				content: "pxy.bray.sh",
				proxied: false,
				ttl: 300,
			},
		]),
	);
	expect(lookups).toContainEqual({
		token: "cloudflare:index/getZone:getZone",
		inputs: { filter: { name: "connorbray.net" } },
	});
	expect(lookups).toContainEqual({
		token: "cloudflare:index/getZone:getZone",
		inputs: { filter: { name: "bray.sh" } },
	});
	expect(lookups.filter((lookup) => lookup.inputs.scope)).toEqual([
		{
			token:
				"cloudflare:index/getAccountApiTokenPermissionGroupsList:getAccountApiTokenPermissionGroupsList",
			inputs: {
				accountId: "test-account",
				name: "DNS Write",
				scope: "com.cloudflare.api.account.zone",
			},
		},
		{
			token:
				"cloudflare:index/getAccountApiTokenPermissionGroupsList:getAccountApiTokenPermissionGroupsList",
			inputs: {
				accountId: "test-account",
				name: "Zone Read",
				scope: "com.cloudflare.api.account.zone",
			},
		},
	]);
	expect(tokens).toEqual([
		{
			name: "cert-manager-dns-test-zone",
			accountId: "test-account",
			policies: [
				{
					effect: "allow",
					permissionGroups: [{ id: "dns-write" }, { id: "zone-read" }],
					resources: JSON.stringify({
						"com.cloudflare.api.account.zone.test-zone": "*",
						"com.cloudflare.api.account.zone.bray-zone": "*",
					}),
				},
			],
		},
		{
			name: "authentik-smtp-bray-zone",
			accountId: "test-account",
			policies: [
				{
					effect: "allow",
					permissionGroups: [{ id: "email-sending-write" }],
					resources: JSON.stringify({
						"com.cloudflare.api.account.test-account": "*",
					}),
				},
			],
		},
	]);
});
