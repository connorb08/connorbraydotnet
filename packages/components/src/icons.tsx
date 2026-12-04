/*
 * Built-in component icons, all from Phosphor (via react-icons/pi).
 *
 * Phosphor is drawn on a 256-unit grid, so the Regular weight renders a 1px
 * line at 16px, which looks thin on the dark palette. Small control glyphs
 * (checks, carets, close) use Bold; alert status icons use Fill so they read
 * as solid marks against the tinted alert background.
 *
 * Size comes from each component's CSS; color is currentColor.
 */
import type { IconBaseProps } from "react-icons";
import {
	PiCaretDownBold,
	PiCaretLeftBold,
	PiCaretRightBold,
	PiCaretUpDownBold,
	PiCheckBold,
	PiCheckCircleFill,
	PiCircleNotchBold,
	PiInfoFill,
	PiMinusBold,
	PiWarningFill,
	PiXBold,
	PiXCircleFill,
} from "react-icons/pi";

export type IconProps = IconBaseProps;

const decorative = { size: "1em", "aria-hidden": true, focusable: false } as const;

export const CheckIcon = (props: IconProps) => <PiCheckBold {...decorative} {...props} />;
export const MinusIcon = (props: IconProps) => <PiMinusBold {...decorative} {...props} />;
export const ChevronDownIcon = (props: IconProps) => (
	<PiCaretDownBold {...decorative} {...props} />
);
export const ChevronUpDownIcon = (props: IconProps) => (
	<PiCaretUpDownBold {...decorative} {...props} />
);
export const ChevronLeftIcon = (props: IconProps) => (
	<PiCaretLeftBold {...decorative} {...props} />
);
export const ChevronRightIcon = (props: IconProps) => (
	<PiCaretRightBold {...decorative} {...props} />
);
export const XIcon = (props: IconProps) => <PiXBold {...decorative} {...props} />;
export const InfoIcon = (props: IconProps) => <PiInfoFill {...decorative} {...props} />;
export const SuccessIcon = (props: IconProps) => (
	<PiCheckCircleFill {...decorative} {...props} />
);
export const WarningIcon = (props: IconProps) => (
	<PiWarningFill {...decorative} {...props} />
);
export const DangerIcon = (props: IconProps) => (
	<PiXCircleFill {...decorative} {...props} />
);
export const SpinnerIcon = (props: IconProps) => (
	<PiCircleNotchBold {...decorative} {...props} />
);
