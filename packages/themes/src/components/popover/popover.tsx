import { mergeClassName } from "../../utils";
import styles from "./popover.module.css";
import { Popover as BasePopover } from "@base-ui/react/popover";

/** Popover root (renders no element). Re-exported from Base UI. */
export const Popover = BasePopover.Root;
export type PopoverProps = BasePopover.Root.Props;

/** Unstyled trigger. Compose with Button via `render={<Button />}`. */
export const PopoverTrigger = BasePopover.Trigger;

/** Unstyled close button. Compose via `render`. */
export const PopoverClose = BasePopover.Close;

export interface PopoverContentProps extends BasePopover.Popup.Props {
	side?: BasePopover.Positioner.Props["side"];
	align?: BasePopover.Positioner.Props["align"];
	/** @default 6 */
	sideOffset?: BasePopover.Positioner.Props["sideOffset"];
	/** @default false */
	arrow?: boolean;
	positionerProps?: Omit<BasePopover.Positioner.Props, "side" | "align" | "sideOffset">;
	portalProps?: BasePopover.Portal.Props;
}

/** Portal + Positioner + Popup (+ optional Arrow). */
export function PopoverContent({
	className,
	children,
	side,
	align,
	sideOffset = 6,
	arrow = false,
	positionerProps,
	portalProps,
	...props
}: PopoverContentProps) {
	return (
		<BasePopover.Portal {...portalProps}>
			<BasePopover.Positioner
				side={side}
				align={align}
				sideOffset={arrow && typeof sideOffset === "number" ? sideOffset + 5 : sideOffset}
				{...positionerProps}
				className={mergeClassName(positionerProps?.className, styles.positioner)}
			>
				<BasePopover.Popup className={mergeClassName(className, styles.popup)} {...props}>
					{arrow && <BasePopover.Arrow className={styles.arrow} />}
					{children}
				</BasePopover.Popup>
			</BasePopover.Positioner>
		</BasePopover.Portal>
	);
}

export function PopoverTitle({ className, ...props }: BasePopover.Title.Props) {
	return (
		<BasePopover.Title className={mergeClassName(className, styles.title)} {...props} />
	);
}

export function PopoverDescription({
	className,
	...props
}: BasePopover.Description.Props) {
	return (
		<BasePopover.Description
			className={mergeClassName(className, styles.description)}
			{...props}
		/>
	);
}
