import { dashboards } from "./dashboards";
import { grafanaProvider } from "./provider";
import { ComponentResource } from "@pulumi/pulumi";
import { asValue, createContainer, type InferCradleFromContainer } from "awilix";

export const container = createContainer()
	.register({
		root: asValue(
			new ComponentResource(
				"connor-bray:infrastructure/apps:Grafana",
				"app",
				{},
				{ provider: grafanaProvider },
			),
		),
	})
	.register({
		dashboards,
	});

export type Cradle = InferCradleFromContainer<typeof container>;
