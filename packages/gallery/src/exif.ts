import type { Exif } from "./types";

export interface ExifRow {
	label: string;
	value: string;
}

/** 0.002 -> "1/500 s", 2.5 -> "2.5 s" */
export function formatExposure(seconds: number): string {
	if (seconds >= 1) {
		return `${Number(seconds.toFixed(1))} s`;
	}
	return `1/${Math.round(1 / seconds)} s`;
}

/** -0.67 -> "−0.7 EV", 0 -> "0 EV" */
export function formatCompensation(stops: number): string {
	const rounded = Number(stops.toFixed(1));
	if (rounded === 0) {
		return "0 EV";
	}
	return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded)} EV`;
}

/** Drops a make that the model already starts with: "Canon" + "Canon EOS R5" -> "Canon EOS R5". */
export function formatCamera(exif: Exif): string | undefined {
	const { make, model } = exif;
	if (!model) {
		return make;
	}
	if (!make || model.toLowerCase().startsWith(make.toLowerCase().split(" ")[0] ?? "")) {
		return model;
	}
	return `${make} ${model}`;
}

/** "2024-05-01T07:12:03-04:00" -> "May 1, 2024, 7:12 AM", in the camera's own local time. */
export function formatTakenAt(takenAt: string, locale?: string): string {
	const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(takenAt);
	if (!match) {
		return takenAt;
	}
	const [year = 0, month = 1, day = 1, hour = 0, minute = 0] = match.slice(1).map(Number);
	// Formatted as UTC from the wall-clock fields, so it reads as the camera's local time
	// instead of shifting to the viewer's time zone.
	const wallClock = new Date(Date.UTC(year, month - 1, day, hour, minute));
	return new Intl.DateTimeFormat(locale, {
		dateStyle: "medium",
		timeStyle: "short",
		timeZone: "UTC",
	}).format(wallClock);
}

/** The EXIF worth showing, as label/value rows in display order. */
export function exifRows(exif: Exif, locale?: string): ExifRow[] {
	const rows: (ExifRow | undefined)[] = [
		exif.takenAt
			? { label: "Taken", value: formatTakenAt(exif.takenAt, locale) }
			: undefined,
		row("Camera", formatCamera(exif)),
		row("Lens", exif.lens),
		exif.focalLength === undefined
			? undefined
			: {
					label: "Focal length",
					value:
						exif.focalLength35 &&
						Math.round(exif.focalLength35) !== Math.round(exif.focalLength)
							? `${Math.round(exif.focalLength)} mm (${Math.round(exif.focalLength35)} mm equiv.)`
							: `${Math.round(exif.focalLength)} mm`,
				},
		exif.aperture === undefined
			? undefined
			: { label: "Aperture", value: `ƒ/${Number(exif.aperture.toFixed(1))}` },
		exif.exposureTime === undefined
			? undefined
			: { label: "Shutter", value: formatExposure(exif.exposureTime) },
		exif.iso === undefined ? undefined : { label: "ISO", value: String(exif.iso) },
		exif.exposureCompensation === undefined
			? undefined
			: { label: "Exposure", value: formatCompensation(exif.exposureCompensation) },
		exif.flash === undefined
			? undefined
			: { label: "Flash", value: exif.flash ? "Fired" : "Off" },
	];
	return rows.filter((entry): entry is ExifRow => entry !== undefined);
}

/** One line for a caption: "ƒ/5.6 · 1/1000 s · ISO 400 · 600 mm". */
export function exifSummary(exif: Exif): string {
	return [
		exif.aperture === undefined ? undefined : `ƒ/${Number(exif.aperture.toFixed(1))}`,
		exif.exposureTime === undefined ? undefined : formatExposure(exif.exposureTime),
		exif.iso === undefined ? undefined : `ISO ${exif.iso}`,
		exif.focalLength === undefined ? undefined : `${Math.round(exif.focalLength)} mm`,
	]
		.filter(Boolean)
		.join(" · ");
}

function row(label: string, value: string | undefined): ExifRow | undefined {
	return value ? { label, value } : undefined;
}
