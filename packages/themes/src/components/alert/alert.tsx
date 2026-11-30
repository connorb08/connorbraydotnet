import { DangerIcon, InfoIcon, SuccessIcon, WarningIcon } from "../../icons";
import { cx } from "../../utils";
import styles from "./alert.module.css";
import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from "react";

export type AlertVariant = "info" | "success" | "warning" | "danger";

export interface AlertProps extends Omit<ComponentPropsWithoutRef<"div">, "title"> {
	/** @default "info" */
	variant?: AlertVariant;
	title?: ReactNode;
	/**
	 * Icon slot. Omit for the variant's default icon; pass `null` or `false`
	 * to render no icon.
	 */
	icon?: ReactNode;
}

const defaultIcons: Record<AlertVariant, ReactNode> = {
	info: <InfoIcon />,
	success: <SuccessIcon />,
	warning: <WarningIcon />,
	danger: <DangerIcon />,
};

export const Alert = forwardRef<HTMLDivElement, AlertProps>(function Alert(
	{ variant = "info", title, icon, className, children, role, ...props },
	ref,
) {
	const resolvedIcon = icon === undefined ? defaultIcons[variant] : icon;
	const hasIcon = resolvedIcon !== null && resolvedIcon !== false;
	return (
		<div
			ref={ref}
			role={role ?? (variant === "danger" || variant === "warning" ? "alert" : "status")}
			className={cx(styles.alert, styles[variant], !hasIcon && styles.noIcon, className)}
			{...props}
		>
			{hasIcon && <span className={styles.icon}>{resolvedIcon}</span>}
			<div className={styles.content}>
				{title != null && <p className={styles.title}>{title}</p>}
				{children != null && <div className={styles.body}>{children}</div>}
			</div>
		</div>
	);
});
