import { SpinnerIcon } from "../../icons";
import { mergeClassName } from "../../utils";
import styles from "./button.module.css";
import { Button as BaseButton } from "@base-ui/react/button";
import { forwardRef } from "react";

/** `highlight` is a translucent, yellow-tinted ghost button for a second standout action. */
export type ButtonVariant = "primary" | "highlight" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends BaseButton.Props {
	/** @default "secondary" */
	variant?: ButtonVariant;
	/** @default "md" */
	size?: ButtonSize;
	/**
	 * Shows a spinner and disables interaction while keeping the button
	 * focusable, so focus isn't lost mid-action.
	 */
	loading?: boolean;
	/** Square button for a lone icon. Pair with `aria-label`. */
	iconOnly?: boolean;
}

export const Button = forwardRef<HTMLElement, ButtonProps>(function Button(
	{
		variant = "secondary",
		size = "md",
		loading = false,
		iconOnly = false,
		disabled,
		focusableWhenDisabled,
		className,
		children,
		...props
	},
	ref,
) {
	return (
		<BaseButton
			ref={ref}
			disabled={disabled || loading}
			focusableWhenDisabled={focusableWhenDisabled ?? loading}
			aria-busy={loading || undefined}
			data-loading={loading ? "" : undefined}
			className={mergeClassName(
				className,
				styles.button,
				styles[variant],
				styles[size],
				iconOnly && styles.iconOnly,
			)}
			{...props}
		>
			{loading ? (
				<>
					<SpinnerIcon className={styles.spinner} />
					<span className={styles.label}>{children}</span>
				</>
			) : (
				children
			)}
		</BaseButton>
	);
});
