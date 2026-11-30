import type { ReactNode } from "react";
import { CheckIcon, ChevronDownIcon, XIcon } from "../../icons";
import { mergeClassName } from "../../utils";
import styles from "./combobox.module.css";
import { Combobox as BaseCombobox } from "@base-ui/react/combobox";

/**
 * Combobox root (renders no element). Pass `items` so Base UI can filter them
 * and drive `ComboboxEmpty`. Re-exported from Base UI.
 *
 * ```tsx
 * <Combobox items={fruits}>
 *   <ComboboxInput placeholder="Search fruit" />
 *   <ComboboxContent emptyMessage="No fruit found.">
 *     {(fruit: string) => <ComboboxItem key={fruit} value={fruit}>{fruit}</ComboboxItem>}
 *   </ComboboxContent>
 * </Combobox>
 * ```
 */
export const Combobox = BaseCombobox.Root;
export type ComboboxProps<
	Value,
	Multiple extends boolean | undefined = false,
	Item = Value,
> = BaseCombobox.Root.Props<Value, Multiple, Item>;

/** Base UI's locale-aware filter hook, for custom `filter` props. */
export const useComboboxFilter = BaseCombobox.useFilter;

export function ComboboxLabel({ className, ...props }: BaseCombobox.Label.Props) {
	return (
		<BaseCombobox.Label className={mergeClassName(className, styles.label)} {...props} />
	);
}

export interface ComboboxInputProps extends BaseCombobox.Input.Props {
	/** Show a clear button when there's a value. @default true */
	showClear?: boolean;
	/** Show a caret button that toggles the popup. @default true */
	showTrigger?: boolean;
	/** Class for the wrapping `Combobox.InputGroup`. */
	groupClassName?: string;
	clearLabel?: string;
	triggerLabel?: string;
}

/** InputGroup + Input + optional Clear and Trigger buttons. */
export function ComboboxInput({
	className,
	groupClassName,
	showClear = true,
	showTrigger = true,
	clearLabel = "Clear",
	triggerLabel = "Show options",
	...props
}: ComboboxInputProps) {
	return (
		<BaseCombobox.InputGroup
			className={mergeClassName(groupClassName, styles.inputGroup)}
		>
			<BaseCombobox.Input
				className={mergeClassName(className, styles.input)}
				{...props}
			/>
			{(showClear || showTrigger) && (
				<span className={styles.actions}>
					{showClear && (
						<BaseCombobox.Clear className={styles.iconButton} aria-label={clearLabel}>
							<XIcon />
						</BaseCombobox.Clear>
					)}
					{showTrigger && (
						<BaseCombobox.Trigger className={styles.iconButton} aria-label={triggerLabel}>
							<ChevronDownIcon />
						</BaseCombobox.Trigger>
					)}
				</span>
			)}
		</BaseCombobox.InputGroup>
	);
}

export interface ComboboxContentProps extends Omit<BaseCombobox.Popup.Props, "children"> {
	/** Items, or a render function called for each (filtered) item from root `items`. */
	children?: BaseCombobox.List.Props["children"];
	/** Rendered when filtering leaves no items. @default "No results." */
	emptyMessage?: ReactNode;
	side?: BaseCombobox.Positioner.Props["side"];
	align?: BaseCombobox.Positioner.Props["align"];
	/** @default 4 */
	sideOffset?: BaseCombobox.Positioner.Props["sideOffset"];
	positionerProps?: Omit<BaseCombobox.Positioner.Props, "side" | "align" | "sideOffset">;
	portalProps?: BaseCombobox.Portal.Props;
	listClassName?: string;
}

/** Portal + Positioner + Popup + Empty + List. */
export function ComboboxContent({
	className,
	children,
	emptyMessage = "No results.",
	side,
	align,
	sideOffset = 4,
	positionerProps,
	portalProps,
	listClassName,
	...props
}: ComboboxContentProps) {
	return (
		<BaseCombobox.Portal {...portalProps}>
			<BaseCombobox.Positioner
				side={side}
				align={align}
				sideOffset={sideOffset}
				{...positionerProps}
				className={mergeClassName(positionerProps?.className, styles.positioner)}
			>
				<BaseCombobox.Popup
					className={mergeClassName(className, styles.popup)}
					{...props}
				>
					<BaseCombobox.Empty className={styles.empty}>{emptyMessage}</BaseCombobox.Empty>
					<BaseCombobox.List className={mergeClassName(listClassName, styles.list)}>
						{children}
					</BaseCombobox.List>
				</BaseCombobox.Popup>
			</BaseCombobox.Positioner>
		</BaseCombobox.Portal>
	);
}

export function ComboboxItem({ className, children, ...props }: BaseCombobox.Item.Props) {
	return (
		<BaseCombobox.Item className={mergeClassName(className, styles.item)} {...props}>
			<BaseCombobox.ItemIndicator className={styles.itemIndicator}>
				<CheckIcon />
			</BaseCombobox.ItemIndicator>
			<span className={styles.itemText}>{children}</span>
		</BaseCombobox.Item>
	);
}

export function ComboboxEmpty({ className, ...props }: BaseCombobox.Empty.Props) {
	return (
		<BaseCombobox.Empty className={mergeClassName(className, styles.empty)} {...props} />
	);
}

export function ComboboxGroup(props: BaseCombobox.Group.Props) {
	return <BaseCombobox.Group {...props} />;
}

export function ComboboxGroupLabel({
	className,
	...props
}: BaseCombobox.GroupLabel.Props) {
	return (
		<BaseCombobox.GroupLabel
			className={mergeClassName(className, styles.groupLabel)}
			{...props}
		/>
	);
}

export function ComboboxSeparator({ className, ...props }: BaseCombobox.Separator.Props) {
	return (
		<BaseCombobox.Separator
			className={mergeClassName(className, styles.separator)}
			{...props}
		/>
	);
}

/** For grouped `items`: renders each group's items via a render function. */
export const ComboboxCollection = BaseCombobox.Collection;
