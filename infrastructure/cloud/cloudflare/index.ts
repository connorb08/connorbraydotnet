import type * as Oracle from "inf-oracle";
import {
	AccountToken,
	DnsRecord,
	getAccountApiTokenPermissionGroupsList,
	getZone,
	R2Bucket,
} from "@pulumi/cloudflare";
import { Config, secret } from "@pulumi/pulumi";
import { TypedStackReference } from "inf-shared/stack-ref";
import { isIPv4 } from "node:net";

const config = new Config();
const oracle = new TypedStackReference<typeof Oracle>("oracle", {
	name: config.require("oracleStack"),
});
const originIpv4 = oracle.requireOutput("publicIp").apply((value: unknown) => {
	if (typeof value !== "string" || !isIPv4(value)) {
		throw new Error("Cloudflare: Oracle stack publicIp must be an IPv4 address.");
	}
	return value;
});
const domainName = config.get("domainName") ?? "connorbray.net";
export const brayDomainName = "bray.sh";
export const netbirdProxyDomain = `pxy.${brayDomainName}`;
export const authentikHostname =
	config.get("authentikHostname") ?? `identity.${domainName}`;
const [zone, brayZone] = await Promise.all([
	getZone({ filter: { name: domainName } }),
	getZone({ filter: { name: brayDomainName } }),
]);
if (!zone.id || !zone.account.id || !brayZone.id || !brayZone.account.id) {
	throw new Error("Cloudflare: zone lookup must return a zone ID and account ID.");
}
if (zone.account.id !== brayZone.account.id) {
	throw new Error(
		"Cloudflare: both domains must belong to the same account to share the cert-manager token.",
	);
}

const dnsRecord = new DnsRecord("authentik", {
	zoneId: zone.id,
	name: authentikHostname,
	type: "A",
	content: originIpv4,
	proxied: false,
	ttl: 300,
});

const brayRecords = [
	new DnsRecord("bray-apex", {
		zoneId: brayZone.id,
		name: brayDomainName,
		type: "A",
		content: originIpv4,
		proxied: false,
		ttl: 300,
	}),
	// CNAME wildcard satisfies NetBird's `validation.bray.sh` lookup while routing
	// `*.bray.sh` to the proxy cluster; explicit records still override it.
	new DnsRecord(
		"bray-wildcard",
		{
			zoneId: brayZone.id,
			name: `*.${brayDomainName}`,
			type: "CNAME",
			content: netbirdProxyDomain,
			proxied: false,
			ttl: 300,
		},
		{ deleteBeforeReplace: true },
	),
];

const netbirdProxyRecords = [
	new DnsRecord("netbird-proxy", {
		zoneId: brayZone.id,
		name: netbirdProxyDomain,
		type: "A",
		content: originIpv4,
		proxied: false,
		ttl: 300,
	}),
	new DnsRecord("netbird-proxy-wildcard", {
		zoneId: brayZone.id,
		name: `*.${netbirdProxyDomain}`,
		type: "CNAME",
		content: netbirdProxyDomain,
		proxied: false,
		ttl: 300,
	}),
];

const zoneScope = "com.cloudflare.api.account.zone";
const [editDns, readZone] = await Promise.all(
	["DNS Write", "Zone Read"].map((name) =>
		getAccountApiTokenPermissionGroupsList({
			accountId: zone.account.id,
			name,
			scope: zoneScope,
		}),
	),
);
const editDnsId = editDns?.results.find((group) => group.name === "DNS Write")?.id;
const readZoneId = readZone?.results.find((group) => group.name === "Zone Read")?.id;

if (!editDnsId || !readZoneId) {
	throw new Error("Cloudflare: Failed to retrieve required permission group IDs.");
}

const accountToken = new AccountToken(
	"cert-manager-token",
	{
		name: `cert-manager-dns-${zone.id}`,
		accountId: zone.account.id,
		policies: [
			{
				effect: "allow",
				permissionGroups: [
					{
						id: editDnsId,
					},
					{
						id: readZoneId,
					},
				],
				resources: JSON.stringify({
					[`com.cloudflare.api.account.zone.${zone.id}`]: "*",
					[`com.cloudflare.api.account.zone.${brayZone.id}`]: "*",
				}),
			},
		],
	},
	{},
);

/**
 * Authentik's outgoing mail (password resets, sign-up confirmations) goes through Cloudflare
 * Email Service over SMTP, from a sending domain onboarded in the dashboard.
 */
export const emailSenderDomain = `mail.${brayDomainName}`;
const emailSendingGroupName = "Email Sending Write";
const emailSending = (
	await getAccountApiTokenPermissionGroupsList({
		accountId: zone.account.id,
		name: emailSendingGroupName,
	})
)?.results.find((group) => group.name === emailSendingGroupName);
if (!emailSending) {
	throw new Error(`Cloudflare: no "${emailSendingGroupName}" permission group.`);
}
// SMTP takes the literal username `api_token` and this token as the password.
const smtpToken = new AccountToken("authentik-smtp-token", {
	name: `authentik-smtp-${brayZone.id}`,
	accountId: zone.account.id,
	policies: [
		{
			effect: "allow",
			permissionGroups: [{ id: emailSending.id }],
			resources: JSON.stringify(
				emailSending.scopes.includes(zoneScope)
					? { [`com.cloudflare.api.account.zone.${brayZone.id}`]: "*" }
					: { [`com.cloudflare.api.account.${zone.account.id}`]: "*" },
			),
		},
	],
});

/**
 * The gallery worker's photo storage (`services/gallery/wrangler.json`): `gallery` in
 * production, `gallery-preview` for `wrangler dev --remote`. Protected, since deleting a
 * bucket would take every photo with it.
 */
const galleryBuckets = ["gallery", "gallery-preview"].map(
	(name) => new R2Bucket(name, { accountId: zone.account.id, name }, { protect: true }),
);

export const authentikRecordId = dnsRecord.id;
export const galleryBucketNames = galleryBuckets.map((bucket) => bucket.name);
export const brayRecordIds = brayRecords.map((record) => record.id);
export const netbirdProxyRecordIds = netbirdProxyRecords.map((record) => record.id);
export const certManagerToken = secret(accountToken.value);
export const emailSmtpToken = secret(smtpToken.value);
