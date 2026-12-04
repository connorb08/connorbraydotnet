/** A text field from form data; "" when it's missing or a file. */
export function text(form: FormData, name: string): string {
	const value = form.get(name);
	return typeof value === "string" ? value : "";
}

/** A comma-separated text field as trimmed, non-empty values. */
export function list(form: FormData, name: string): string[] {
	return text(form, name)
		.split(",")
		.map((value) => value.trim())
		.filter(Boolean);
}
