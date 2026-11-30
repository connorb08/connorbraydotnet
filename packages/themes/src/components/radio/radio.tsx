import type { ReactNode } from "react";
import { cx, mergeClassName } from "../../utils";
import styles from "./radio.module.css";
import { Radio as BaseRadio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";

export interface RadioGroupProps<Value> extends BaseRadioGroup.Props<Value> {
	/** Lay radios out in a row. Sets `data-orientation` for styling. */
	orientation?: "vertical" | "horizontal";
}

export function RadioGroup<Value>({
	className,
	orientation = "vertical",
	...props
}: RadioGroupProps<Value>) {
	return (
		<BaseRadioGroup
			data-orientation={orientation}
			aria-orientation={orientation}
			className={mergeClassName(className, styles.group)}
			{...props}
		/>
	);
}

export interface RadioProps<Value> extends Omit<BaseRadio.Root.Props<Value>, "children"> {
	/** Label content. When given, the radio is wrapped in a `<label>`. */
	children?: ReactNode;
	labelClassName?: string;
}

export function Radio<Value>({
	children,
	labelClassName,
	className,
	...props
}: RadioProps<Value>) {
	const control = (
		<BaseRadio.Root className={mergeClassName(className, styles.root)} {...props}>
			<BaseRadio.Indicator className={styles.indicator} />
		</BaseRadio.Root>
	);
	if (children == null) return control;
	return (
		<label className={cx(styles.label, labelClassName)}>
			{control}
			{children}
		</label>
	);
}
