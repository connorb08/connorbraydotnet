/** Opaque keyset cursor: the last photo's sort key and ID. */
export interface Cursor {
	sortAt: string;
	id: string;
}

export function encodeCursor(cursor: Cursor): string {
	return btoa(JSON.stringify([cursor.sortAt, cursor.id]))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/, "");
}

/** `undefined` for a missing or malformed cursor, which restarts from the first page. */
export function decodeCursor(value: string | undefined): Cursor | undefined {
	if (!value) {
		return undefined;
	}
	try {
		const json: unknown = JSON.parse(
			atob(value.replaceAll("-", "+").replaceAll("_", "/")),
		);
		if (
			Array.isArray(json) &&
			json.length === 2 &&
			typeof json[0] === "string" &&
			typeof json[1] === "string"
		) {
			return { sortAt: json[0], id: json[1] };
		}
	} catch {
		// Fall through: treat as no cursor.
	}
	return undefined;
}
