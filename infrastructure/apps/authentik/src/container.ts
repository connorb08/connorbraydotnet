import type { Brand, Provider, User } from "@pulumi/authentik";
import type { Resource } from "@pulumi/pulumi";
import { apps, type Apps } from "./apps";
import { authenticators, type Authenticators } from "./authenticators";
import { brand } from "./brand";
import { config, type StackConfig } from "./config";
import { enrollment } from "./enrollment";
import { type BuiltFlow } from "./flow";
import { passwords, type Passwords } from "./passwords";
import { provider } from "./provider";
import { providerFlows, type ProviderFlows } from "./provider-flows";
import { recovery } from "./recovery";
import { root } from "./root";
import { signIn } from "./sign-in";
import { users } from "./users";
import { createContainer } from "awilix";

export interface Cradle {
	root: Resource;
	config: StackConfig;
	provider: Provider;
	users: User[];
	authenticators: Authenticators;
	passwords: Passwords;
	recovery: BuiltFlow;
	enrollment: BuiltFlow;
	signIn: BuiltFlow;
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
	authenticators,
	passwords,
	recovery,
	enrollment,
	signIn,
	providerFlows,
	brand,
	apps,
});

export { container };
