import { cx } from "../../utils";
import styles from "./badge.module.css";
import { forwardRef, type ComponentPropsWithoutRef } from "react";

export type BadgeVariant =
	| "accent"
	| "solid"
	| "success"
	| "warning"
	| "danger"
	| "neutral";

export interface BadgeProps extends ComponentPropsWithoutRef<"span"> {
	/** @default "neutral" */
	variant?: BadgeVariant;
}

export const Badge = forwardRef<HTMLSpanElement, BadgeProps>(function Badge(
	{ variant = "neutral", className, ...props },
	ref,
) {
	return (
		<span ref={ref} className={cx(styles.badge, styles[variant], className)} {...props} />
	);
});
