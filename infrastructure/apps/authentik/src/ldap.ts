import type { LdapAppDefinition } from "../resources/config";
import type { Cradle } from "./container";
import type { Output } from "@pulumi/pulumi";
import { positiveInteger } from "./ids";
import { appIcon } from "./oidc";
import {
	Application,
	Flow,
	FlowStageBinding,
	getFlowOutput,
	getServiceConnectionKubernetesOutput,
	getStageOutput,
	Outpost,
	PolicyBinding,
	ProviderLdap,
	RbacPermissionRole,
	RbacRole,
	User,
} from "@pulumi/authentik";
import { generateSecret } from "inf-shared/utils";

export interface LdapApp {
	application: Application;
	ldap: ProviderLdap;
	outpost: Outpost;
	bindUser: User;
	baseDn: string;
	bindDn: string;
	bindPassword: Output<string>;
	tailnetHostname: string;
	/** An LDAP filter matching members of the named group. */
	memberOf(groupName: string): string;
}

type Deps = Pick<Cradle, "provider" | "root">;

/**
 * An LDAP provider served by its own outpost, which Authentik deploys into its namespace
 * and the Tailscale operator puts on the tailnet. The app binds as a service account that
 * may search the whole directory, then binds as the person signing in.
 */
export function createLdapApplication(
	app: LdapAppDefinition,
	bindFlow: Output<string>,
	{ provider, root }: Deps,
): LdapApp {
	const options = { provider, parent: root };
	const ldap = new ProviderLdap(
		app.slug,
		{
			name: `${app.name} LDAP`,
			baseDn: app.baseDn,
			bindFlow,
			unbindFlow: getFlowOutput({ slug: "default-invalidation-flow" }, options).id,
			// LDAP clients can't prompt for a second factor, so binds are password-only.
			mfaSupport: false,
			searchMode: "cached",
			bindMode: "cached",
		},
		options,
	);
	const providerId = ldap.id.apply(positiveInteger(`${app.name} LDAP provider ID`));
	const application = new Application(
		app.slug,
		{
			name: app.name,
			slug: app.slug,
			protocolProvider: providerId,
			metaLaunchUrl: app.url,
			metaIcon: appIcon(app.icon),
		},
		options,
	);

	const searchRole = new RbacRole(
		`${app.slug}-ldap-search`,
		{ name: `${app.name} LDAP Search` },
		options,
	);
	new RbacPermissionRole(
		`${app.slug}-ldap-search`,
		{
			role: searchRole.id,
			model: "authentik_providers_ldap.ldapprovider",
			objectId: ldap.id,
			permission: "authentik_providers_ldap.search_full_directory",
		},
		options,
	);
	const [, , bindPassword] = generateSecret(`${app.slug}-ldap-bind`, root);
	const bindUser = new User(
		app.serviceAccount,
		{
			username: app.serviceAccount,
			name: `${app.name} LDAP`,
			type: "service_account",
			password: bindPassword,
			roles: [searchRole.id],
		},
		options,
	);
	// The outpost checks application access on every bind, the service account's included.
	new PolicyBinding(
		`${app.slug}-ldap-bind`,
		{
			target: application.uuid,
			user: bindUser.userId.apply(positiveInteger(`${app.name} LDAP user ID`)),
			order: 1,
		},
		options,
	);

	const outpost = new Outpost(
		`${app.slug}-ldap`,
		{
			name: `${app.name} LDAP`,
			type: "ldap",
			protocolProviders: [providerId],
			serviceConnection: getServiceConnectionKubernetesOutput(
				{ name: "Local Kubernetes Cluster" },
				options,
			).id,
			config: JSON.stringify({
				// The outpost talks to the server inside the cluster, not through the gateway.
				authentik_host: "http://authentik-server.authentik.svc.cluster.local",
				authentik_host_insecure: false,
				log_level: "info",
				object_naming_template: "ak-outpost-%(name)s",
				kubernetes_replicas: 1,
				kubernetes_namespace: "authentik",
				kubernetes_service_type: "LoadBalancer",
				kubernetes_disabled_components: [],
				kubernetes_json_patches: {
					service: [
						{ op: "add", path: "/spec/loadBalancerClass", value: "tailscale" },
						{
							op: "add",
							path: "/metadata/annotations",
							value: {
								"tailscale.com/hostname": app.tailnet.hostname,
								"tailscale.com/tags": app.tailnet.tag,
							},
						},
					],
				},
			}),
		},
		{ ...options, dependsOn: [application] },
	);

	return {
		application,
		ldap,
		outpost,
		bindUser,
		baseDn: app.baseDn,
		bindDn: `cn=${app.serviceAccount},ou=users,${app.baseDn}`,
		bindPassword,
		tailnetHostname: app.tailnet.hostname,
		memberOf: (groupName) => `(memberOf=cn=${groupName},ou=groups,${app.baseDn})`,
	};
}

/** A password-only copy of the sign-in flow (identification, password, login) for LDAP binds. */
export function createLdapBindFlow({ provider, root }: Deps): Output<string> {
	const options = { provider, parent: root };
	const flow = new Flow(
		"ldap-bind",
		{
			slug: "ldap-bind",
			name: "LDAP bind",
			title: "Sign in",
			designation: "authentication",
			authentication: "none",
		},
		options,
	);
	// The SDK only exposes the slug (as both `id` and `flowId`); the API wants the flow's UUID.
	const uuid = getFlowOutput({ slug: flow.slug }, options).id;
	const stages: [string, number, string][] = [
		["identification", 10, "default-authentication-identification"],
		["password", 20, "default-authentication-password"],
		["login", 100, "default-authentication-login"],
	];
	for (const [name, order, stageName] of stages) {
		new FlowStageBinding(
			`ldap-bind-${name}`,
			{ target: uuid, stage: getStageOutput({ name: stageName }, options).id, order },
			options,
		);
	}
	return uuid;
}
