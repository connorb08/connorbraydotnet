import type { ReactNode } from "react";
import { cx, mergeClassName } from "../../utils";
import styles from "./switch.module.css";
import { Switch as BaseSwitch } from "@base-ui/react/switch";

export interface SwitchProps extends Omit<BaseSwitch.Root.Props, "children"> {
	/** Label content. When given, the switch is wrapped in a `<label>`. */
	children?: ReactNode;
	labelClassName?: string;
}

export function Switch({ children, labelClassName, className, ...props }: SwitchProps) {
	const control = (
		<BaseSwitch.Root className={mergeClassName(className, styles.root)} {...props}>
			<BaseSwitch.Thumb className={styles.thumb} />
		</BaseSwitch.Root>
	);
	if (children == null) return control;
	return (
		<label className={cx(styles.label, labelClassName)}>
			{control}
			{children}
		</label>
	);
}
