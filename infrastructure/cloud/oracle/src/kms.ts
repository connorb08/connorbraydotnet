import type { core } from "@pulumi/oci";
import type { Output } from "@pulumi/pulumi";
import { identity, kms } from "@pulumi/oci";
import { Config, interpolate } from "@pulumi/pulumi";

/**
 * Resolves the tenancy OCID, which owns dynamic groups. Uses `tenancyId` config when
 * set, otherwise the parent of `compartmentId` when that compartment sits in the root.
 */
async function getTenancyId(compartmentId: string): Promise<string> {
	const configured = new Config().get("tenancyId");
	if (configured) {
		return configured;
	}
	const compartment = await identity.getCompartment({ id: compartmentId });
	if (!compartment.compartmentId.startsWith("ocid1.tenancy.")) {
		throw new Error(
			"Oracle: set tenancyId; compartmentId is not directly under the tenancy.",
		);
	}
	return compartment.compartmentId;
}

/**
 * Vault auto-unseal key. A DEFAULT vault with an HSM key fits OCI's Always Free tier
 * (20 HSM key versions), so the key is not rotated automatically.
 */
export async function createVaultUnsealKey(
	compartmentId: string,
	instance: core.Instance,
): Promise<{
	keyId: Output<string>;
	cryptoEndpoint: Output<string>;
	managementEndpoint: Output<string>;
}> {
	const tenancyId = await getTenancyId(compartmentId);

	const vault = new kms.Vault(
		"vault-unseal",
		{ compartmentId, displayName: "vault-unseal", vaultType: "DEFAULT" },
		{ protect: true },
	);
	const key = new kms.Key(
		"vault-unseal",
		{
			compartmentId,
			displayName: "vault-unseal",
			managementEndpoint: vault.managementEndpoint,
			protectionMode: "HSM",
			keyShape: { algorithm: "AES", length: 32 },
		},
		{ protect: true },
	);

	// The Talos node authenticates as an instance principal, so no credentials are stored.
	const dynamicGroup = new identity.DynamicGroup("vault-unseal", {
		compartmentId: tenancyId,
		name: "vault-unseal",
		description: "Talos node running HashiCorp Vault",
		matchingRule: interpolate`instance.id = '${instance.id}'`,
	});
	new identity.Policy("vault-unseal", {
		compartmentId,
		name: "vault-unseal",
		description: "Allow Vault on the Talos node to wrap and unwrap its root key",
		statements: [
			interpolate`Allow dynamic-group ${dynamicGroup.name} to use keys in compartment id ${compartmentId} where target.key.id = '${key.id}'`,
		],
	});

	return {
		keyId: key.id,
		cryptoEndpoint: vault.cryptoEndpoint,
		managementEndpoint: vault.managementEndpoint,
	};
}
