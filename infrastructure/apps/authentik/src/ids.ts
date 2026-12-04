/** Authentik numeric IDs arrive as strings; the API wants positive integers. */
export function positiveInteger(label: string) {
	return (id: string) => {
		const value = Number(id);
		if (!Number.isSafeInteger(value) || value <= 0) {
			throw new Error(`${label} must be a positive integer.`);
		}
		return value;
	};
}
