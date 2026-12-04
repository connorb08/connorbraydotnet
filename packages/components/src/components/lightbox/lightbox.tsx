import type { GalleryPhoto } from "../photo-gallery/photo-gallery";
import type { KeyboardEvent, ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon, InfoIcon, XIcon } from "../../icons";
import { ProgressiveImage } from "../progressive-image/progressive-image";
import styles from "./lightbox.module.css";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { useId, useRef, useState } from "react";

export interface LightboxProps {
	photos: readonly GalleryPhoto[];
	/** Index of the open photo, or `null` when closed. */
	index: number | null;
	onIndexChange: (index: number | null) => void;
	/** Same resizer as PhotoGallery's; the viewer requests screen-sized images. */
	imageUrl?: (src: string, width: number) => string;
	/** @default [960, 1280, 1920, 2560, 3840] */
	widths?: readonly number[];
	/**
	 * Extra information about the open photo (e.g. its description and camera settings),
	 * shown in a panel the viewer toggles with an info button or the `i` key.
	 */
	renderDetails?: (index: number) => ReactNode;
}

const DEFAULT_WIDTHS = [960, 1280, 1920, 2560, 3840];

function srcSetFor(
	photo: GalleryPhoto,
	widths: readonly number[],
	imageUrl?: (src: string, width: number) => string,
) {
	if (!imageUrl) {
		return undefined;
	}
	return widths
		.filter((width) => width <= photo.width)
		.map((width) => `${imageUrl(photo.src, width)} ${width}w`)
		.join(", ");
}

type LightboxPhotoProps = {
	photo: GalleryPhoto;
	widths: readonly number[];
	imageUrl?: (src: string, width: number) => string;
};

/** The grid's medium version (usually cached already) shows until the sharp one loads. */
function LightboxPhoto({ photo, widths, imageUrl }: LightboxPhotoProps) {
	return (
		<span className={styles.frame}>
			<ProgressiveImage
				className={styles.image}
				src={imageUrl ? imageUrl(photo.src, 1920) : photo.src}
				srcSet={srcSetFor(photo, widths, imageUrl)}
				sizes="100vw"
				width={photo.width}
				height={photo.height}
				alt={photo.alt}
				draggable={false}
				placeholder={imageUrl?.(photo.src, 640)}
			/>
		</span>
	);
}

/** Full-screen photo viewer. ←/→ step through photos, Esc closes. */
export function Lightbox({
	photos,
	index,
	onIndexChange,
	imageUrl,
	widths = DEFAULT_WIDTHS,
	renderDetails,
}: LightboxProps) {
	const [showDetails, setShowDetails] = useState(false);
	const detailsId = useId();
	const photo = index === null ? undefined : photos[index];
	const count = photos.length;
	const step = (delta: number) => {
		if (index !== null && count > 0) {
			onIndexChange((index + delta + count) % count);
		}
	};
	const prevRef = useRef<HTMLButtonElement>(null);
	const nextRef = useRef<HTMLButtonElement>(null);
	// Arrow keys also move focus to the matching button, so the focus ring follows the
	// direction you're going instead of staying on whichever arrow was clicked last.
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === "ArrowLeft") {
			event.preventDefault();
			step(-1);
			prevRef.current?.focus();
		} else if (event.key === "ArrowRight") {
			event.preventDefault();
			step(1);
			nextRef.current?.focus();
		} else if (renderDetails && event.key === "i" && !event.metaKey && !event.ctrlKey) {
			event.preventDefault();
			setShowDetails((shown) => !shown);
		}
	};

	return (
		<BaseDialog.Root
			open={photo !== undefined}
			onOpenChange={(open) => {
				if (!open) {
					onIndexChange(null);
				}
			}}
		>
			<BaseDialog.Portal>
				<BaseDialog.Backdrop className={styles.backdrop} />
				<BaseDialog.Popup className={styles.popup} onKeyDown={onKeyDown}>
					{photo && (
						<>
							<BaseDialog.Title className={styles.srOnly}>
								{photo.title ?? photo.alt}
							</BaseDialog.Title>
							<figure className={styles.figure}>
								<LightboxPhoto
									key={photo.key ?? photo.src}
									photo={photo}
									widths={widths}
									imageUrl={imageUrl}
								/>
								<figcaption className={styles.caption}>
									{photo.title && <span>{photo.title}</span>}
									{count > 1 && (
										<span className={styles.counter}>
											{(index ?? 0) + 1} / {count}
										</span>
									)}
								</figcaption>
							</figure>

							{count > 1 && (
								<>
									<button
										ref={prevRef}
										type="button"
										className={`${styles.nav} ${styles.prev}`}
										onClick={() => step(-1)}
										aria-label="Previous photo"
									>
										<ChevronLeftIcon />
									</button>
									<button
										ref={nextRef}
										type="button"
										className={`${styles.nav} ${styles.next}`}
										onClick={() => step(1)}
										aria-label="Next photo"
									>
										<ChevronRightIcon />
									</button>
								</>
							)}
							{renderDetails && (
								<button
									type="button"
									className={styles.info}
									aria-label={showDetails ? "Hide photo details" : "Show photo details"}
									aria-expanded={showDetails}
									aria-controls={detailsId}
									data-active={showDetails ? "" : undefined}
									onClick={() => setShowDetails((shown) => !shown)}
								>
									<InfoIcon />
								</button>
							)}
							{renderDetails && showDetails && index !== null && (
								<aside
									id={detailsId}
									className={styles.details}
									aria-label="Photo details"
								>
									{renderDetails(index)}
								</aside>
							)}
							<BaseDialog.Close className={styles.close} aria-label="Close">
								<XIcon />
							</BaseDialog.Close>
						</>
					)}
				</BaseDialog.Popup>
			</BaseDialog.Portal>
		</BaseDialog.Root>
	);
}
