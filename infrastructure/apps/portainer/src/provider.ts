import type * as Cluster from "inf-cluster";
import { Provider } from "@pulumi/portainer";
import { StackRef } from "inf-shared/stack-ref";

export const cluster = StackRef<typeof Cluster>("cluster");
export const endpoint = cluster.requireOutput("portainerUrl");

export const provider = new Provider("portainer", {
	endpoint,
	apiUser: "admin",
	apiPassword: cluster.requireOutput("portainerAdminPassword"),
});
