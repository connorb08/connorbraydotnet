import type { Application, Brand, Provider, User } from "@pulumi/authentik";
import type { Resource } from "@pulumi/pulumi";
import { brand } from "./brand";
import { config, type StackConfig } from "./config";
import { netbird, type NetbirdOidc } from "./netbird";
import { provider } from "./provider";
import { providerFlows, type ProviderFlows } from "./provider-flows";
import { root } from "./root";
import { signIn, type SignIn } from "./sign-in";
import { users } from "./users";
import { vault, type VaultOidc } from "./vault";
import { vikunja } from "./vikunja";
import { createContainer } from "awilix";

export interface Cradle {
	root: Resource;
	config: StackConfig;
	provider: Provider;
	users: User[];
	signIn: SignIn;
	providerFlows: ProviderFlows;
	brand: Brand;
	netbird: NetbirdOidc;
	vault: VaultOidc;
	vikunja: Application;
}

const container = createContainer<Cradle>();

container.register({
	root,
	provider,
	config,
	users,
	signIn,
	providerFlows,
	brand,
	netbird,
	vault,
	vikunja,
});

export { container };
