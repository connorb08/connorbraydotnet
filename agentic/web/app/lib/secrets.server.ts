import {
	EncryptedVault,
	targetK8sSecretForKey,
	type SecretScope,
	type SecretStatus,
	type SecretSummary,
} from "@agent-stack/secrets";

export { targetK8sSecretForKey, type SecretScope, type SecretStatus, type SecretSummary };

export const vault = new EncryptedVault({
	vaultPath: process.env.VAULT_PATH || "/data/secrets.enc.json",
	masterKey: process.env.VAULT_MASTER_KEY || "local-dev-vault-master-key-change-me",
	k8sNamespace: process.env.K8S_NAMESPACE || "agent-stack",
});

export function listSecrets(): SecretSummary[] {
	return vault.listSecrets();
}

export async function setSecret(input: {
	key: string;
	value: string;
	scope: SecretScope;
	description?: string;
}): Promise<{ synced: boolean; note: string }> {
	return vault.setSecret(input);
}

export async function deleteSecret(
	key: string,
): Promise<{ synced: boolean; note: string }> {
	return vault.deleteSecret(key);
}

export function resolveSecretValue(key: string): string | null {
	return vault.resolveSecret(key);
}

export function getSecretStatus(key: string): SecretStatus {
	return vault.getSecretStatus(key);
}
