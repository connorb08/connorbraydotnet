import type { Provider } from "@pulumi/netbird";
import type { Input } from "@pulumi/pulumi";
import { ReverseProxyDomain } from "@pulumi/netbird";

/**
 * Registers `bray.sh` as a NetBird Reverse Proxy custom domain backed by the
 * `pxy.bray.sh` proxy cluster.
 *
 * Once the Jellyfin host is enrolled as a NetBird peer (or routed via a
 * NetworkResource), expose it on `jellyfin.bray.sh` with `ReverseProxyService`:
 * ```ts
 * new ReverseProxyService("jellyfin", {
 *   name: "Jellyfin",
 *   domain: "jellyfin.bray.sh",
 *   enabled: true,
 *   mode: "http",
 *   passHostHeader: true,
 *   rewriteRedirects: true,
 *   // Empty auth for Jellyfin's own Authentik-backed LDAP login, or configure
 *   // NetBird-Only / SSO / PIN access in the NetBird dashboard.
 *   auth: {},
 *   targets: [
 *     {
 *       targetId: "<jellyfin-peer-or-resource-id>",
 *       targetType: "peer", // or "host" for a NetworkResource
 *       protocol: "http",
 *       port: 8096,
 *       enabled: true,
 *     },
 *   ],
 * }, { provider, dependsOn: [brayCustomDomain] });
 * ```
 */
export function createCustomDomains(
	provider: Provider,
	domain: Input<string>,
	targetCluster: Input<string>,
) {
	const brayCustomDomain = new ReverseProxyDomain(
		"bray-sh",
		{
			domain,
			targetCluster,
		},
		{ provider },
	);

	return { brayCustomDomain };
}
