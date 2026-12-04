import type { ReactNode } from "react";
import { CheckIcon, ChevronRightIcon } from "../../icons";
import { mergeClassName } from "../../utils";
import styles from "./menu.module.css";
import { Menu as BaseMenu } from "@base-ui/react/menu";

/**
 * Menu root (renders no element). Re-exported from Base UI.
 *
 * ```tsx
 * <Menu>
 *   <MenuTrigger render={<Button />}>Actions</MenuTrigger>
 *   <MenuContent>
 *     <MenuItem shortcut="⌘R">Rename</MenuItem>
 *     <MenuSeparator />
 *     <MenuItem variant="danger">Delete</MenuItem>
 *   </MenuContent>
 * </Menu>
 * ```
 */
export const Menu = BaseMenu.Root;
export type MenuProps = BaseMenu.Root.Props;

/** Unstyled trigger. Compose with Button via `render={<Button />}`. */
export const MenuTrigger = BaseMenu.Trigger;

export const MenuSubmenu = BaseMenu.SubmenuRoot;

export interface MenuContentProps extends BaseMenu.Popup.Props {
	side?: BaseMenu.Positioner.Props["side"];
	align?: BaseMenu.Positioner.Props["align"];
	/** @default 4 */
	sideOffset?: BaseMenu.Positioner.Props["sideOffset"];
	alignOffset?: BaseMenu.Positioner.Props["alignOffset"];
	positionerProps?: Omit<
		BaseMenu.Positioner.Props,
		"side" | "align" | "sideOffset" | "alignOffset"
	>;
	portalProps?: BaseMenu.Portal.Props;
}

/** Portal + Positioner + Popup. Works for root menus and submenus. */
export function MenuContent({
	className,
	side,
	align = "start",
	sideOffset = 4,
	alignOffset,
	positionerProps,
	portalProps,
	...props
}: MenuContentProps) {
	return (
		<BaseMenu.Portal {...portalProps}>
			<BaseMenu.Positioner
				side={side}
				align={align}
				sideOffset={sideOffset}
				alignOffset={alignOffset}
				{...positionerProps}
				className={mergeClassName(positionerProps?.className, styles.positioner)}
			>
				<BaseMenu.Popup className={mergeClassName(className, styles.popup)} {...props} />
			</BaseMenu.Positioner>
		</BaseMenu.Portal>
	);
}

interface ItemExtras {
	/** Leading icon. */
	icon?: ReactNode;
	/** Trailing hint, e.g. a keyboard shortcut. */
	shortcut?: ReactNode;
}

export interface MenuItemProps extends BaseMenu.Item.Props, ItemExtras {
	/** @default "default" */
	variant?: "default" | "danger";
}

export function MenuItem({
	className,
	variant = "default",
	icon,
	shortcut,
	children,
	...props
}: MenuItemProps) {
	return (
		<BaseMenu.Item
			className={mergeClassName(
				className,
				styles.item,
				variant === "danger" && styles.danger,
			)}
			{...props}
		>
			{icon}
			<span className={styles.label}>{children}</span>
			{shortcut != null && <span className={styles.shortcut}>{shortcut}</span>}
		</BaseMenu.Item>
	);
}

export interface MenuLinkItemProps extends BaseMenu.LinkItem.Props, ItemExtras {}

export function MenuLinkItem({
	className,
	icon,
	shortcut,
	children,
	...props
}: MenuLinkItemProps) {
	return (
		<BaseMenu.LinkItem className={mergeClassName(className, styles.item)} {...props}>
			{icon}
			<span className={styles.label}>{children}</span>
			{shortcut != null && <span className={styles.shortcut}>{shortcut}</span>}
		</BaseMenu.LinkItem>
	);
}

export interface MenuCheckboxItemProps extends BaseMenu.CheckboxItem.Props {
	shortcut?: ReactNode;
}

export function MenuCheckboxItem({
	className,
	shortcut,
	children,
	...props
}: MenuCheckboxItemProps) {
	return (
		<BaseMenu.CheckboxItem
			className={mergeClassName(className, styles.item, styles.checkable)}
			{...props}
		>
			<span className={styles.indicatorSlot}>
				<BaseMenu.CheckboxItemIndicator className={styles.indicator}>
					<CheckIcon />
				</BaseMenu.CheckboxItemIndicator>
			</span>
			<span className={styles.label}>{children}</span>
			{shortcut != null && <span className={styles.shortcut}>{shortcut}</span>}
		</BaseMenu.CheckboxItem>
	);
}

export const MenuRadioGroup = BaseMenu.RadioGroup;

export interface MenuRadioItemProps extends BaseMenu.RadioItem.Props {
	shortcut?: ReactNode;
}

export function MenuRadioItem({
	className,
	shortcut,
	children,
	...props
}: MenuRadioItemProps) {
	return (
		<BaseMenu.RadioItem
			className={mergeClassName(className, styles.item, styles.checkable)}
			{...props}
		>
			<span className={styles.indicatorSlot}>
				<BaseMenu.RadioItemIndicator className={styles.indicator}>
					<span className={styles.radioDot} />
				</BaseMenu.RadioItemIndicator>
			</span>
			<span className={styles.label}>{children}</span>
			{shortcut != null && <span className={styles.shortcut}>{shortcut}</span>}
		</BaseMenu.RadioItem>
	);
}

export interface MenuSubmenuTriggerProps extends BaseMenu.SubmenuTrigger.Props {
	icon?: ReactNode;
}

export function MenuSubmenuTrigger({
	className,
	icon,
	children,
	...props
}: MenuSubmenuTriggerProps) {
	return (
		<BaseMenu.SubmenuTrigger
			className={mergeClassName(className, styles.item)}
			{...props}
		>
			{icon}
			<span className={styles.label}>{children}</span>
			<ChevronRightIcon className={styles.submenuIcon} />
		</BaseMenu.SubmenuTrigger>
	);
}

export const MenuGroup = BaseMenu.Group;

export function MenuGroupLabel({ className, ...props }: BaseMenu.GroupLabel.Props) {
	return (
		<BaseMenu.GroupLabel
			className={mergeClassName(className, styles.groupLabel)}
			{...props}
		/>
	);
}

export function MenuSeparator({ className, ...props }: BaseMenu.Separator.Props) {
	return (
		<BaseMenu.Separator
			className={mergeClassName(className, styles.separator)}
			{...props}
		/>
	);
}
