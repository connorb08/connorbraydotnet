import type { ReactNode } from "react";
import { CheckIcon, ChevronDownIcon, ChevronUpDownIcon } from "../../icons";
import { mergeClassName } from "../../utils";
import styles from "./select.module.css";
import { Select as BaseSelect } from "@base-ui/react/select";

/** Select root (unstyled; renders no element). Re-exported from Base UI. */
export const Select = BaseSelect.Root;
export type SelectProps<
	Value,
	Multiple extends boolean | undefined = false,
> = BaseSelect.Root.Props<Value, Multiple>;

export function SelectLabel({ className, ...props }: BaseSelect.Label.Props) {
	return (
		<BaseSelect.Label className={mergeClassName(className, styles.label)} {...props} />
	);
}

export interface SelectTriggerProps extends BaseSelect.Trigger.Props {
	/** Shown by `Select.Value` when nothing is selected. Ignored when `children` is given. */
	placeholder?: ReactNode;
}

/**
 * Trigger with a `Select.Value` and caret icon. Pass `children` to replace the
 * value display entirely.
 */
export function SelectTrigger({
	className,
	placeholder,
	children,
	...props
}: SelectTriggerProps) {
	return (
		<BaseSelect.Trigger className={mergeClassName(className, styles.trigger)} {...props}>
			{children ?? (
				<BaseSelect.Value className={styles.value} placeholder={placeholder} />
			)}
			<BaseSelect.Icon className={styles.icon}>
				<ChevronUpDownIcon />
			</BaseSelect.Icon>
		</BaseSelect.Trigger>
	);
}

export const SelectValue = BaseSelect.Value;

export interface SelectContentProps extends BaseSelect.Popup.Props {
	side?: BaseSelect.Positioner.Props["side"];
	align?: BaseSelect.Positioner.Props["align"];
	/** @default 4 */
	sideOffset?: BaseSelect.Positioner.Props["sideOffset"];
	/**
	 * Overlap the trigger so the selected item lines up with it (macOS style).
	 * @default false
	 */
	alignItemWithTrigger?: boolean;
	positionerProps?: Omit<
		BaseSelect.Positioner.Props,
		"side" | "align" | "sideOffset" | "alignItemWithTrigger"
	>;
	portalProps?: BaseSelect.Portal.Props;
}

/** Portal + Positioner + Popup + List, with scroll arrows. Children are items. */
export function SelectContent({
	className,
	children,
	side,
	align,
	sideOffset = 4,
	alignItemWithTrigger = false,
	positionerProps,
	portalProps,
	...props
}: SelectContentProps) {
	return (
		<BaseSelect.Portal {...portalProps}>
			<BaseSelect.Positioner
				side={side}
				align={align}
				sideOffset={sideOffset}
				alignItemWithTrigger={alignItemWithTrigger}
				{...positionerProps}
				className={mergeClassName(positionerProps?.className, styles.positioner)}
			>
				<BaseSelect.Popup className={mergeClassName(className, styles.popup)} {...props}>
					<BaseSelect.ScrollUpArrow className={styles.scrollArrow}>
						<ChevronDownIcon />
					</BaseSelect.ScrollUpArrow>
					<BaseSelect.List className={styles.list}>{children}</BaseSelect.List>
					<BaseSelect.ScrollDownArrow className={styles.scrollArrow}>
						<ChevronDownIcon />
					</BaseSelect.ScrollDownArrow>
				</BaseSelect.Popup>
			</BaseSelect.Positioner>
		</BaseSelect.Portal>
	);
}

export function SelectItem({ className, children, ...props }: BaseSelect.Item.Props) {
	return (
		<BaseSelect.Item className={mergeClassName(className, styles.item)} {...props}>
			<BaseSelect.ItemIndicator className={styles.itemIndicator}>
				<CheckIcon />
			</BaseSelect.ItemIndicator>
			<BaseSelect.ItemText className={styles.itemText}>{children}</BaseSelect.ItemText>
		</BaseSelect.Item>
	);
}

export function SelectGroup(props: BaseSelect.Group.Props) {
	return <BaseSelect.Group {...props} />;
}

export function SelectGroupLabel({ className, ...props }: BaseSelect.GroupLabel.Props) {
	return (
		<BaseSelect.GroupLabel
			className={mergeClassName(className, styles.groupLabel)}
			{...props}
		/>
	);
}

export function SelectSeparator({ className, ...props }: BaseSelect.Separator.Props) {
	return (
		<BaseSelect.Separator
			className={mergeClassName(className, styles.separator)}
			{...props}
		/>
	);
}
