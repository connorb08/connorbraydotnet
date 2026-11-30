import type { Dashboard } from "@pulumiverse/grafana/oss";
import { diskDashboard } from "./disk";
import { ComponentResource } from "@pulumi/pulumi";
import { asFunction } from "awilix";

interface Dependencies {
	root: ComponentResource;
}

export const dashboards = asFunction(({ root }: Dependencies) => {
	const parent = new ComponentResource(
		"connor-bray:infrastructure/apps/grafana:Dashboards",
		"dashboards",
		{},
		{ parent: root },
	);

	const createdDashboards: Record<string, Dashboard["dashboardId"]> = {};
	createdDashboards["disk"] = diskDashboard(parent).dashboardId;
	return createdDashboards;
}).singleton();
