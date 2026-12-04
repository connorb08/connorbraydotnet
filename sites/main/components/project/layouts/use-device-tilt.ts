import type { RefObject } from "react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

/** iOS only hands out motion data after a tap, through this (non-standard) static method. */
type PermissionableOrientationEvent = typeof DeviceOrientationEvent & {
	requestPermission?: () => Promise<"granted" | "denied">;
};

/** Max tilt in degrees, so the sheet tips like paper in a hand rather than spinning. */
const MAX_X = 10;
const MAX_Y = 14;
/** How much of the gap to close each frame (0..1). Lower is floatier. */
const SMOOTHING = 0.12;
/** How fast the "resting" angle follows the phone, so a new grip re-centres the sheet. */
const RECENTER = 0.004;

const clamp = (value: number, max: number) => Math.max(-max, Math.min(max, value));

/** Touch devices with an orientation API, unless the user asked for reduced motion. */
function readSupported(): boolean {
	return (
		typeof window !== "undefined" &&
		"DeviceOrientationEvent" in window &&
		window.matchMedia("(pointer: coarse)").matches &&
		!window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

/** If no readings arrive by now, assume the browser is waiting for permission (iOS). */
const PROMPT_DELAY = 900;

const noSubscribe = () => () => undefined;

/**
 * Tips `ref`'s element with the phone's gyroscope by writing `--tilt-x`, `--tilt-y` (deg),
 * `--tilt-light` (-1..1) and `--tilt-shine` (0..1, its magnitude) on it. Angles are relative to how the phone was held when tilting
 * started. Desktops never send readings, so nothing moves there.
 */
export function useDeviceTilt(ref: RefObject<HTMLElement | null>) {
	const supported = useSyncExternalStore(noSubscribe, readSupported, () => false);
	const [receiving, setReceiving] = useState(false);
	const [waited, setWaited] = useState(false);

	useEffect(() => {
		const element = ref.current;
		if (!supported || !element) {
			return undefined;
		}
		let base: { beta: number; gamma: number } | undefined;
		const target = { x: 0, y: 0 };
		const current = { x: 0, y: 0 };
		let frame = 0;

		const onOrientation = (event: DeviceOrientationEvent) => {
			if (event.beta === null || event.gamma === null) {
				return;
			}
			setReceiving(true);
			// In landscape the phone's axes are swapped relative to the screen.
			const angle = screen.orientation?.angle ?? 0;
			const [beta, gamma] =
				angle === 90
					? [-event.gamma, event.beta]
					: angle === 270
						? [event.gamma, -event.beta]
						: [event.beta, event.gamma];
			base ??= { beta, gamma };
			base.beta += (beta - base.beta) * RECENTER;
			base.gamma += (gamma - base.gamma) * RECENTER;
			target.x = clamp(-(beta - base.beta) * 0.5, MAX_X);
			target.y = clamp((gamma - base.gamma) * 0.6, MAX_Y);
		};

		const tick = () => {
			current.x += (target.x - current.x) * SMOOTHING;
			current.y += (target.y - current.y) * SMOOTHING;
			element.style.setProperty("--tilt-x", `${current.x.toFixed(2)}deg`);
			element.style.setProperty("--tilt-y", `${current.y.toFixed(2)}deg`);
			element.style.setProperty("--tilt-light", (current.y / MAX_Y).toFixed(3));
			element.style.setProperty("--tilt-shine", Math.abs(current.y / MAX_Y).toFixed(3));
			frame = requestAnimationFrame(tick);
		};

		window.addEventListener("deviceorientation", onOrientation);
		frame = requestAnimationFrame(tick);
		const prompt = window.setTimeout(() => setWaited(true), PROMPT_DELAY);
		return () => {
			window.clearTimeout(prompt);
			window.removeEventListener("deviceorientation", onOrientation);
			cancelAnimationFrame(frame);
			for (const name of ["--tilt-x", "--tilt-y", "--tilt-light", "--tilt-shine"]) {
				element.style.removeProperty(name);
			}
		};
	}, [supported, ref]);

	/** Asks for motion access (iOS); call from a tap. Readings then reach the listener above. */
	const requestPermission = useCallback(async () => {
		const Orientation = DeviceOrientationEvent as PermissionableOrientationEvent;
		try {
			await Orientation.requestPermission?.();
		} catch {
			// Denied or dismissed: the sheet just stays still.
		}
	}, []);

	const canAsk =
		typeof DeviceOrientationEvent !== "undefined" &&
		typeof (DeviceOrientationEvent as PermissionableOrientationEvent)
			.requestPermission === "function";

	return {
		/** Gyroscope readings are arriving and driving the element. */
		active: receiving,
		/** Show a "tilt with your phone" button: a touch device that's gone quiet and can ask. */
		needsPermission: supported && waited && !receiving && canAsk,
		requestPermission,
	};
}
