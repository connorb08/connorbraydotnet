import type { Brand, Provider, User } from "@pulumi/authentik";
import type { Resource } from "@pulumi/pulumi";
import { apps, type Apps } from "./apps";
import { brand } from "./brand";
import { config, type StackConfig } from "./config";
import { provider } from "./provider";
import { providerFlows, type ProviderFlows } from "./provider-flows";
import { root } from "./root";
import { signIn, type SignIn } from "./sign-in";
import { users } from "./users";
import { createContainer } from "awilix";

export interface Cradle {
	root: Resource;
	config: StackConfig;
	provider: Provider;
	users: User[];
	signIn: SignIn;
	providerFlows: ProviderFlows;
	brand: Brand;
	apps: Apps;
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
	apps,
});

export { container };
