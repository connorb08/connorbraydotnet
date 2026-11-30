import { mergeClassName } from "../../utils";
import styles from "./tooltip.module.css";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";

/** Shares open/close delays across tooltips. Wrap the app (or a toolbar) once. */
export const TooltipProvider = BaseTooltip.Provider;

/**
 * Tooltip root (renders no element). Re-exported from Base UI.
 *
 * ```tsx
 * <Tooltip>
 *   <TooltipTrigger render={<Button iconOnly aria-label="Copy" />}><CopyIcon /></TooltipTrigger>
 *   <TooltipContent>Copy to clipboard</TooltipContent>
 * </Tooltip>
 * ```
 */
export const Tooltip = BaseTooltip.Root;
export type TooltipProps = BaseTooltip.Root.Props;

/** Unstyled trigger. Compose via `render`. */
export const TooltipTrigger = BaseTooltip.Trigger;

export interface TooltipContentProps extends BaseTooltip.Popup.Props {
	/** @default "top" */
	side?: BaseTooltip.Positioner.Props["side"];
	align?: BaseTooltip.Positioner.Props["align"];
	/** @default 6 */
	sideOffset?: BaseTooltip.Positioner.Props["sideOffset"];
	/** @default false */
	arrow?: boolean;
	positionerProps?: Omit<BaseTooltip.Positioner.Props, "side" | "align" | "sideOffset">;
	portalProps?: BaseTooltip.Portal.Props;
}

/** Portal + Positioner + Popup (+ optional Arrow). */
export function TooltipContent({
	className,
	children,
	side = "top",
	align,
	sideOffset = 6,
	arrow = false,
	positionerProps,
	portalProps,
	...props
}: TooltipContentProps) {
	return (
		<BaseTooltip.Portal {...portalProps}>
			<BaseTooltip.Positioner
				side={side}
				align={align}
				sideOffset={arrow && typeof sideOffset === "number" ? sideOffset + 4 : sideOffset}
				{...positionerProps}
				className={mergeClassName(positionerProps?.className, styles.positioner)}
			>
				<BaseTooltip.Popup className={mergeClassName(className, styles.popup)} {...props}>
					{arrow && <BaseTooltip.Arrow className={styles.arrow} />}
					{children}
				</BaseTooltip.Popup>
			</BaseTooltip.Positioner>
		</BaseTooltip.Portal>
	);
}
