import type { Provider } from "@pulumi/netbird";
import type { Input, Output } from "@pulumi/pulumi";
import { DnsZone, getGroupOutput } from "@pulumi/netbird";

/**
 * Private DNS zone resolved only by connected NetBird peers (`int.bray.sh`).
 *
 * Scoped to `int.bray.sh` rather than `bray.sh` so public and reverse-proxy
 * subdomains under `bray.sh` still resolve via Cloudflare, while still letting
 * you issue real DNS-01 TLS certs for internal names if needed.
 *
 * Add `new DnsRecord(...)` entries pointing to peer (`100.x.x.x`) or routed
 * LAN IPs as you bring hosts online, e.g.:
 * ```ts
 * new DnsRecord("jellyfin-dns", {
 *   zoneId: internalZone.id,
 *   name: "jellyfin.int.bray.sh",
 *   type: "A",
 *   content: "192.168.1.50",
 *   ttl: 300,
 * }, { provider });
 * ```
 */
export function createInternalDns(
	provider: Provider,
	domain: Input<string>,
): {
	allGroupId: Output<string>;
	internalZone: DnsZone;
} {
	const allGroup = getGroupOutput({ name: "All" }, { provider });
	const internalZone = new DnsZone(
		"int-bray-sh",
		{
			name: domain,
			domain,
			enabled: true,
			enableSearchDomain: true,
			distributionGroups: [allGroup.id],
		},
		{ provider },
	);

	return {
		allGroupId: allGroup.id,
		internalZone,
	};
}
