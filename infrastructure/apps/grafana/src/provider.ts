import type * as Cluster from "inf-cluster";
import { Provider } from "@pulumiverse/grafana";
import { StackRef } from "inf-shared/stack-ref";

const clusterStack = StackRef<typeof Cluster>("cluster");

export const grafanaProvider = new Provider("grafana-provider", {
	url: clusterStack.requireOutput("grafanaUrl"),
	auth: clusterStack.requireOutput("grafanaServiceAccountToken"),
});
