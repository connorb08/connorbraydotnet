export type ClassNameProp<State> =
	| string
	| ((state: State) => string | undefined)
	| undefined;

/** Join class names, skipping falsy values. */
export function cx(...classes: Array<string | false | null | undefined>): string {
	return classes.filter(Boolean).join(" ");
}

/**
 * Prepend component classes to a Base UI `className` prop, which may be a
 * string or a function of the part's state.
 */
export function mergeClassName<State>(
	className: ClassNameProp<State>,
	...base: Array<string | false | null | undefined>
): string | ((state: State) => string) {
	if (typeof className === "function") {
		return (state: State) => cx(...base, className(state));
	}
	return cx(...base, className);
}
