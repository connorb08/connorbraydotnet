import { Provider } from "@pulumi/bitwarden";
import { Config } from "@pulumi/pulumi";
import { asValue } from "awilix";
import { requireCredential } from "inf-shared";

const cfg = new Config();
export const config = asValue({
	provider: new Provider("bitwarden", {
		accessToken: requireCredential(cfg, "bwsAccessToken", "secrets"),
	}),
	projectId: requireCredential(cfg, "bwsProjectId", "secrets"),
});
