import type {
	MouseEvent as ReactMouseEvent,
	PointerEvent as ReactPointerEvent,
} from "react";
import Terminal from "#components/terminal/index";
import style from "./layout.module.scss";
import { useEffect, useRef, useState } from "react";

/** Where a window can be snapped: full screen, or the left/right half. */
export type Snap = "max" | "left" | "right";

export type WindowRect = {
	x: number;
	y: number;
	width: number;
	height: number;
	/** Set while snapped. */
	snap?: Snap;
	/** Set while snapped: the floating rect to go back to. */
	restore?: WindowRect;
};

const MIN_WIDTH = 320;
const MIN_HEIGHT = 160;
/** How close (px) the pointer must get to a screen edge to snap there. */
const SNAP_EDGE = 12;
/** How far a snapped window must be dragged before it comes loose. */
const UNSNAP_DISTANCE = 6;

/** Default placement: centered on screen. Client-only (the terminal opens on click). */
export function defaultTerminalRect(): WindowRect {
	// 4:3, as large as 640×480 but small enough to fit the screen.
	const maxHeight = window.innerHeight - 24;
	const width = Math.max(
		MIN_WIDTH,
		Math.min(640, window.innerWidth - 24, Math.floor((maxHeight * 4) / 3)),
	);
	const height = Math.round((width * 3) / 4);
	return {
		x: Math.round((window.innerWidth - width) / 2),
		y: Math.max(0, Math.round((window.innerHeight - height) / 2)),
		width,
		height,
	};
}

/** Keeps a floating window entirely inside the viewport. */
function clampRect(rect: WindowRect): WindowRect {
	const vw = window.innerWidth;
	const vh = window.innerHeight;
	const width = Math.min(Math.max(rect.width, MIN_WIDTH), vw);
	const height = Math.min(Math.max(rect.height, MIN_HEIGHT), vh);
	return {
		width,
		height,
		x: Math.min(Math.max(rect.x, 0), vw - width),
		y: Math.min(Math.max(rect.y, 0), vh - height),
	};
}

/** The rect for a snapped window, remembering the floating rect it came from. */
function snapRect(snap: Snap, rect: WindowRect): WindowRect {
	const vw = window.innerWidth;
	const vh = window.innerHeight;
	const half = Math.round(vw / 2);
	const restore = rect.restore ?? rect;
	if (snap === "max") {
		return { x: 0, y: 0, width: vw, height: vh, snap, restore };
	}
	return {
		x: snap === "left" ? 0 : half,
		y: 0,
		width: snap === "left" ? half : vw - half,
		height: vh,
		snap,
		restore,
	};
}

/**
 * Brings a snapped window back to its floating size under the pointer, keeping the grab point
 * at the same relative spot along the title bar.
 */
function unsnap(rect: WindowRect, pointerX: number): WindowRect {
	const restore = rect.restore ?? rect;
	const ratio = rect.width > 0 ? (pointerX - rect.x) / rect.width : 0.5;
	return clampRect({
		...restore,
		x: Math.round(pointerX - restore.width * ratio),
		y: rect.y,
	});
}

/** Which snap zone (if any) the pointer is in. */
function snapZone(x: number, y: number): Snap | null {
	if (y <= SNAP_EDGE) {
		return "max";
	}
	if (x <= SNAP_EDGE) {
		return "left";
	}
	if (x >= window.innerWidth - SNAP_EDGE) {
		return "right";
	}
	return null;
}

type Gesture = {
	kind: "move" | "resize";
	pointerX: number;
	pointerY: number;
	start: WindowRect;
	/** The rect most recently reported during this gesture. */
	last: WindowRect;
	zone: Snap | null;
};

/**
 * Returns pointer handlers for an element that drags (`move`) or resizes the window. Pointer
 * capture keeps events flowing to the element even when the pointer outruns it. While moving,
 * `onPreview` reports the snap zone under the pointer; letting go there snaps the window.
 */
function useGesture(
	kind: Gesture["kind"],
	rect: WindowRect,
	onChange: (r: WindowRect) => void,
	onPreview?: (zone: Snap | null) => void,
) {
	const gesture = useRef<Gesture | null>(null);

	const end = () => {
		const g = gesture.current;
		gesture.current = null;
		if (g?.zone) {
			onChange(snapRect(g.zone, g.last));
		}
		onPreview?.(null);
	};

	return {
		onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
			// Let buttons in the title bar work normally.
			if (
				event.button !== 0 ||
				(event.target instanceof Element && event.target.closest("button"))
			) {
				return;
			}
			event.preventDefault();
			event.currentTarget.setPointerCapture(event.pointerId);
			gesture.current = {
				kind,
				pointerX: event.clientX,
				pointerY: event.clientY,
				start: rect,
				last: rect,
				zone: null,
			};
		},
		onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
			const g = gesture.current;
			if (!g) {
				return;
			}
			const dx = event.clientX - g.pointerX;
			const dy = event.clientY - g.pointerY;
			if (g.kind === "resize") {
				onChange(
					clampRect({
						...g.start,
						width: g.start.width + dx,
						height: g.start.height + dy,
					}),
				);
				return;
			}
			// Dragging a snapped window away brings it back to its floating size under the pointer.
			if (g.start.snap) {
				if (Math.hypot(dx, dy) < UNSNAP_DISTANCE) {
					return;
				}
				g.start = unsnap(g.start, g.pointerX);
			}
			g.zone = snapZone(event.clientX, event.clientY);
			onPreview?.(g.zone);
			g.last = clampRect({ ...g.start, x: g.start.x + dx, y: g.start.y + dy });
			onChange(g.last);
		},
		onPointerUp: end,
		onPointerCancel: end,
	};
}

type FloatingTerminalProps = {
	rect: WindowRect;
	onRectChange: (rect: WindowRect) => void;
	/** Minimized: hidden but kept mounted, so scrollback and history survive. */
	hidden?: boolean;
};

export function FloatingTerminal({
	rect,
	onRectChange,
	hidden = false,
}: FloatingTerminalProps) {
	const windowRef = useRef<HTMLDivElement>(null);
	// Coming back from minimized: put the cursor back in the prompt.
	useEffect(() => {
		if (!hidden) {
			windowRef.current?.querySelector("input")?.focus();
		}
	}, [hidden]);

	const [preview, setPreview] = useState<Snap | null>(null);
	const move = useGesture("move", rect, onRectChange, setPreview);
	const resize = useGesture("resize", rect, onRectChange);
	const previewRect = preview ? snapRect(preview, rect) : null;

	const onDoubleClick = (event: ReactMouseEvent<HTMLElement>) => {
		if (event.target instanceof Element && event.target.closest("button")) {
			return;
		}
		onRectChange(
			rect.snap && rect.restore ? clampRect(rect.restore) : snapRect("max", rect),
		);
	};

	// Keep a snapped window filling its zone; otherwise pull it back on screen.
	useEffect(() => {
		const onResize = () =>
			onRectChange(rect.snap ? snapRect(rect.snap, rect) : clampRect(rect));
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, [rect, onRectChange]);

	return (
		<>
			{previewRect && (
				<div
					className={style.snapPreview}
					aria-hidden
					style={{
						left: previewRect.x,
						top: previewRect.y,
						width: previewRect.width,
						height: previewRect.height,
					}}
				/>
			)}
			<div
				ref={windowRef}
				className={style.terminal}
				data-snap={rect.snap}
				hidden={hidden}
				style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
			>
				<Terminal barProps={{ ...move, onDoubleClick }} />
				{!rect.snap && (
					<span className={style.terminal__resize} aria-hidden {...resize} />
				)}
			</div>
		</>
	);
}
