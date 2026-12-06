import type { ComponentResourceOptions } from "@pulumi/pulumi";
import { helm } from "@pulumi/kubernetes";
import { ComponentResource } from "@pulumi/pulumi";

const appName = "metrics-server";

export class MetricsServerApp extends ComponentResource {
	public readonly chart: helm.v4.Chart;
	public readonly name: string = appName;

	constructor(options?: ComponentResourceOptions) {
		super("connor-bray:infrastructure:cluster:apps:MetricsServer", appName, {}, options);
		this.chart = new helm.v4.Chart(
			appName,
			{
				name: appName,
				chart: appName,
				version: "3.14.0",
				namespace: "kube-system",
				repositoryOpts: { repo: "https://kubernetes-sigs.github.io/metrics-server/" },
				values: {
					replicas: 1,
					// Talos kubelets serve self-signed certificates unless a serving-cert approver is installed.
					args: [
						"--kubelet-insecure-tls",
						"--kubelet-preferred-address-types=InternalIP,ExternalIP,Hostname",
					],
					resources: {
						requests: { cpu: "10m", memory: "32Mi" },
						limits: { cpu: "100m", memory: "128Mi" },
					},
				},
			},
			{ parent: this },
		);
		this.registerOutputs({});
	}
}
