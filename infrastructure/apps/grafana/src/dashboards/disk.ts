import type { ComponentResource } from "@pulumi/pulumi";
import { Dashboard } from "@pulumiverse/grafana/oss";

export const diskDashboard = (parent: ComponentResource) =>
	new Dashboard(
		"disk-space-dashboard",
		{
			configJson: JSON.stringify({
				uid: "disk-space-usage",
				title: "Disk Space Usage",
				schemaVersion: 39,
				panels: [
					{
						id: 1,
						type: "timeseries",
						title: "Available Disk Space",
						targets: [
							{
								expr: 'node_filesystem_avail_bytes{fstype!~"tmpfs|overlay|nsfs|squashfs"}',
								legendFormat: "{{instance}} {{mountpoint}}",
							},
						],
						fieldConfig: {
							defaults: {
								unit: "bytes",
							},
						},
					},
					{
						id: 2,
						type: "timeseries",
						title: "Used Disk Space",
						targets: [
							{
								expr: 'node_filesystem_size_bytes{fstype!~"tmpfs|overlay|nsfs|squashfs"} - node_filesystem_avail_bytes{fstype!~"tmpfs|overlay|nsfs|squashfs"}',
								legendFormat: "{{instance}} {{mountpoint}}",
							},
						],
						fieldConfig: {
							defaults: {
								unit: "bytes",
							},
						},
					},
				],
			}),
		},
		{ parent },
	);
