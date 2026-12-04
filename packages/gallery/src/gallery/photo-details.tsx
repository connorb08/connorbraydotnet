import type { Album, Label, Photo } from "../types";
import { exifRows } from "../exif";
import styles from "./gallery.module.css";

export interface PhotoDetailsProps {
	photo: Photo;
	albums: readonly Album[];
	labels: readonly Label[];
}

/** Title, description, camera settings, albums and labels for one photo. */
export function PhotoDetails({ photo, albums, labels }: PhotoDetailsProps) {
	const rows = photo.exif ? exifRows(photo.exif) : [];
	const albumNames = photo.albums.map(
		(slug) => albums.find((album) => album.slug === slug)?.title ?? slug,
	);
	const labelNames = photo.labels.map(
		(slug) => labels.find((label) => label.slug === slug)?.name ?? slug,
	);
	return (
		<div className={styles.details}>
			{photo.title && <h2 className={styles.details__title}>{photo.title}</h2>}
			{photo.description && (
				<p className={styles.details__description}>{photo.description}</p>
			)}
			{rows.length > 0 && (
				<dl className={styles.exif}>
					{rows.map((row) => (
						<div key={row.label} className={styles.exif__row}>
							<dt>{row.label}</dt>
							<dd>{row.value}</dd>
						</div>
					))}
				</dl>
			)}
			{albumNames.length > 0 && (
				<p className={styles.details__meta}>
					<span className={styles.details__key}>Albums</span> {albumNames.join(", ")}
				</p>
			)}
			{labelNames.length > 0 && (
				<ul className={styles.tags} aria-label="Labels">
					{labelNames.map((name) => (
						<li key={name} className={styles.tag}>
							{name}
						</li>
					))}
				</ul>
			)}
			{rows.length === 0 && !photo.title && !photo.description && (
				<p className={styles.details__description}>No camera details for this photo.</p>
			)}
		</div>
	);
}
