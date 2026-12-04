import type { ComponentPropsWithoutRef } from "react";
import { cx } from "../../utils";
import styles from "./progressive-image.module.css";
import { useCallback, useState } from "react";

export interface ProgressiveImageProps extends ComponentPropsWithoutRef<"img"> {
	/** Required: describe the image, or pass "" if it's purely decorative. */
	alt: string;
	/**
	 * A small, cheap version of the image (e.g. 32px wide, blurred by the resizer) shown
	 * underneath until the full image has faded in. The parent must be `position: relative`
	 * (and usually `overflow: hidden`), since the placeholder fills it.
	 */
	placeholder?: string;
}

/** `<img>` that fades in over a blurred low-quality placeholder once it has loaded. */
export function ProgressiveImage({
	placeholder,
	alt,
	className,
	onLoad,
	onTransitionEnd,
	...props
}: ProgressiveImageProps) {
	const [loaded, setLoaded] = useState(false);
	// The placeholder stays until the image has finished fading in, so the fade never shows
	// the empty tile behind it.
	const [shown, setShown] = useState(false);
	// A server-rendered image can finish loading before React attaches `onLoad`, so also
	// check on mount; otherwise it would stay invisible.
	const ref = useCallback((node: HTMLImageElement | null) => {
		if (node?.complete && node.naturalWidth > 0) {
			setLoaded(true);
			setShown(noFade());
		}
	}, []);

	return (
		<>
			{placeholder && !shown && (
				<span
					className={styles.placeholder}
					style={{ backgroundImage: `url("${placeholder}")` }}
					aria-hidden
				/>
			)}
			<img
				{...props}
				alt={alt}
				ref={ref}
				className={cx(styles.image, className)}
				data-loaded={loaded || !placeholder ? "" : undefined}
				onLoad={(event) => {
					setLoaded(true);
					// With reduced motion there's no fade (and no transitionend) to wait for.
					setShown(noFade());
					onLoad?.(event);
				}}
				onTransitionEnd={(event) => {
					if (event.propertyName === "opacity" && loaded) {
						setShown(true);
					}
					onTransitionEnd?.(event);
				}}
			/>
		</>
	);
}

/** True when the image won't fade in, so there's no transition to wait for. */
function noFade(): boolean {
	return (
		typeof matchMedia === "function" &&
		matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}
