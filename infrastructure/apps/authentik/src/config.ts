import type * as Cluster from "inf-cluster";
import { Config, type Input, type Output } from "@pulumi/pulumi";
import { asFunction } from "awilix";
import { requireCredential } from "inf-shared/config";
import { StackRef } from "inf-shared/stack-ref";

export interface StackConfig {
	apiKey: Input<string>;
	apiEndpoint: Input<string>;
	netbirdUrl: Output<string>;
	vaultUrl: string;
	/** Where Jellyfin is served; it runs outside the cluster, so it isn't a stack output. */
	jellyfinUrl: string;
	vikunjaUrl: Output<string>;
	vikunjaClientId: Input<string>;
	vikunjaClientSecret: Input<string>;
	portainerUrl: Output<string>;
	portainerClientId: Input<string>;
	portainerClientSecret: Input<string>;
}

export const config = asFunction((): StackConfig => {
	const cfg = new Config("app");
	const apiKey = requireCredential(cfg, "authentikApiKey", "Authentik");
	const cluster = StackRef<typeof Cluster>("cluster");
	const apiEndpoint = cluster.requireOutput("authentikUrl");

	return {
		apiKey,
		apiEndpoint,
		netbirdUrl: cluster.requireOutput("netbirdUrl"),
		vaultUrl: requireVaultUrl(cfg.require("vaultUrl")),
		jellyfinUrl: requireHttpsUrl(cfg.require("jellyfinUrl"), "app:jellyfinUrl"),
		vikunjaUrl: cluster.requireOutput("vikunjaUrl"),
		vikunjaClientId: cluster.requireOutput("vikunjaOidcClientId"),
		vikunjaClientSecret: cluster.requireOutput("vikunjaOidcClientSecret"),
		portainerUrl: cluster.requireOutput("portainerUrl"),
		portainerClientId: cluster.requireOutput("portainerOidcClientId"),
		portainerClientSecret: cluster.requireOutput("portainerOidcClientSecret"),
	};
}).singleton();

function requireVaultUrl(value: string): string {
	const url = value.replace(/\/+$/, "");
	if (!/^https:\/\/vault\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.ts\.net$/.test(url)) {
		throw new Error("Authentik: app:vaultUrl must be https://vault.<tailnet>.ts.net.");
	}
	return url;
}

function requireHttpsUrl(value: string, key: string): string {
	const url = value.replace(/\/+$/, "");
	if (!URL.canParse(url) || new URL(url).protocol !== "https:") {
		throw new Error(`Authentik: ${key} must be an https:// URL.`);
	}
	return url;
}
