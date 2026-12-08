/**
 * Narrowing helpers for untyped request input (FormData fields, query params and
 * JSON bodies), so routes don't need `String(x)` / `as T` casts. A missing field,
 * an empty string or a File upload falls back explicitly instead of being
 * stringified to `"null"` / `"[object File]"`.
 */

/** A FormData entry as text; `fallback` when it is missing, empty or a File. */
export function entryString(entry: FormDataEntryValue | null, fallback = ""): string {
	return typeof entry === "string" && entry !== "" ? entry : fallback;
}

/** `form.get(key)` as text; `fallback` when it is missing, empty or a File. */
export function formString(form: FormData, key: string, fallback = ""): string {
	return entryString(form.get(key), fallback);
}

/** True when `value` is one of the `allowed` string literals. */
export function isOneOf<T extends string>(
	allowed: readonly T[],
	value: unknown,
): value is T {
	return allowed.some((candidate) => candidate === value);
}

/** `value` when it is one of `allowed`, otherwise `fallback`. */
export function oneOf<T extends string>(
	allowed: readonly T[],
	value: unknown,
	fallback: T,
): T {
	return isOneOf(allowed, value) ? value : fallback;
}

/** `value` when it is one of `allowed`; throws (naming `label`) otherwise. */
export function requireOneOf<T extends string>(
	allowed: readonly T[],
	value: unknown,
	label: string,
): T {
	if (isOneOf(allowed, value)) return value;
	throw new Error(`Invalid ${label}: ${JSON.stringify(value)}`);
}

export type JsonObject = Record<string, unknown>;

/** True for a plain JSON object (not null, not an array). */
export function isJsonObject(value: unknown): value is JsonObject {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `value` as a JSON object; `{}` for anything else (null, arrays, primitives). */
export function asJsonObject(value: unknown): JsonObject {
	return isJsonObject(value) ? value : {};
}

/** A JSON scalar as text: strings as-is, finite numbers stringified, else `undefined`. */
export function jsonText(value: unknown): string | undefined {
	if (typeof value === "string") return value;
	if (typeof value === "number" && Number.isFinite(value)) return String(value);
	return undefined;
}
