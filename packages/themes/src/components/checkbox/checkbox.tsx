import type { ReactNode } from "react";
import { CheckIcon, MinusIcon } from "../../icons";
import { cx, mergeClassName } from "../../utils";
import styles from "./checkbox.module.css";
import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";

export interface CheckboxProps extends Omit<BaseCheckbox.Root.Props, "children"> {
	/** Label content. When given, the checkbox is wrapped in a `<label>`. */
	children?: ReactNode;
	/** Class for the wrapping `<label>` (only rendered with `children`). */
	labelClassName?: string;
}

export function Checkbox({
	children,
	labelClassName,
	className,
	indeterminate,
	...props
}: CheckboxProps) {
	const box = (
		<BaseCheckbox.Root
			indeterminate={indeterminate}
			className={mergeClassName(className, styles.root)}
			{...props}
		>
			<BaseCheckbox.Indicator className={styles.indicator}>
				{indeterminate ? <MinusIcon /> : <CheckIcon />}
			</BaseCheckbox.Indicator>
		</BaseCheckbox.Root>
	);
	if (children == null) return box;
	return (
		<label className={cx(styles.label, labelClassName)}>
			{box}
			{children}
		</label>
	);
}
