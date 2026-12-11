import type { ResourcePermissionGroup } from "./types";
import { Badge, Button, Input } from "../ui";
import {
	formatPermissionRef,
	parsePermissionRef,
	type PermissionRef,
} from "@agent-stack/resources";
import { useState } from "react";

export interface PermissionPickerProps {
	value: PermissionRef[];
	onChange: (next: PermissionRef[]) => void;
	groups: ResourcePermissionGroup[];
	allowDeny?: boolean;
}

/**
 * Interactive permission matrix grouped by resource (`memory`, `artifacts`, MCP resources).
 * Click a role to grant `<resource>:<role>`; when `allowDeny` is enabled, clicking again
 * cycles grant -> explicit deny `!<resource>:<role>` -> unset.
 */
export function PermissionPicker({
	value,
	onChange,
	groups,
	allowDeny = true,
}: PermissionPickerProps) {
	const [customInput, setCustomInput] = useState("");

	const parsedMap = new Map<string, { deny: boolean; raw: string }>();
	for (const raw of value) {
		const p = parsePermissionRef(raw);
		if (p) {
			parsedMap.set(`${p.resource}:${p.role}`, { deny: p.deny, raw: p.raw });
		}
	}

	function toggleRole(resourceId: string, role: string) {
		const key = `${resourceId}:${role}`;
		const existing = parsedMap.get(key);
		const filtered = value.filter((item) => {
			const p = parsePermissionRef(item);
			return !(p && p.resource === resourceId && p.role === role);
		});

		if (!existing) {
			onChange([
				...filtered,
				formatPermissionRef({ resource: resourceId, role, deny: false }),
			]);
		} else if (!existing.deny && allowDeny) {
			onChange([
				...filtered,
				formatPermissionRef({ resource: resourceId, role, deny: true }),
			]);
		} else {
			onChange(filtered);
		}
	}

	function addCustom() {
		const p = parsePermissionRef(customInput);
		if (!p) return;
		const filtered = value.filter((item) => {
			const cur = parsePermissionRef(item);
			return !(cur && cur.resource === p.resource && cur.role === p.role);
		});
		onChange([...filtered, p.raw]);
		setCustomInput("");
	}

	function removeRaw(raw: string) {
		onChange(value.filter((v) => v !== raw));
	}

	return (
		<div className="stack-sm">
			<div className="stack-sm">
				{groups.map((group) => (
					<div key={group.resourceId} className="perm-group">
						<div>
							<div className="row" style={{ gap: 6 }}>
								<span className="perm-group-name">{group.resourceId}</span>
								<Badge variant={group.locked ? "success" : "neutral"}>{group.kind}</Badge>
							</div>
							{group.description ? (
								<div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
									{group.description}
								</div>
							) : null}
						</div>
						<div className="row">
							{group.roles.map((role) => {
								const state = parsedMap.get(`${group.resourceId}:${role}`);
								const cls = state
									? state.deny
										? "chip-toggle deny"
										: "chip-toggle active"
									: "chip-toggle";
								return (
									<button
										key={role}
										type="button"
										className={cls}
										onClick={() => toggleRole(group.resourceId, role)}
										title={
											allowDeny
												? "Click to cycle: grant -> deny -> unset"
												: "Click to toggle grant"
										}
									>
										<span>{state?.deny ? `!${role}` : role}</span>
									</button>
								);
							})}
						</div>
					</div>
				))}
			</div>

			<div className="row" style={{ marginTop: 4 }}>
				<div style={{ flex: 1, minWidth: 200 }}>
					<Input
						value={customInput}
						onChange={(e) => setCustomInput(e.target.value)}
						placeholder="Custom permission (e.g. github:read or !list:write)"
						onKeyDown={(e) => {
							if (e.key === "Enter") {
								e.preventDefault();
								addCustom();
							}
						}}
					/>
				</div>
				<Button
					type="button"
					variant="secondary"
					size="sm"
					onClick={addCustom}
					disabled={!parsePermissionRef(customInput)}
				>
					Add Permission
				</Button>
			</div>

			{value.length > 0 ? (
				<div className="chip-grid" style={{ marginTop: 4 }}>
					{value.map((raw) => {
						const p = parsePermissionRef(raw);
						return (
							<Badge key={raw} variant={p?.deny ? "danger" : "accent"}>
								<span>{raw}</span>
								<button
									type="button"
									onClick={() => removeRaw(raw)}
									aria-label={`Remove ${raw}`}
									style={{
										background: "none",
										border: "none",
										color: "inherit",
										cursor: "pointer",
										marginLeft: 4,
										padding: 0,
										fontWeight: 700,
									}}
								>
									×
								</button>
							</Badge>
						);
					})}
				</div>
			) : (
				<div className="muted">No explicit permissions attached.</div>
			)}
		</div>
	);
}
