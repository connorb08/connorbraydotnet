import type { Exif } from "gallery-ui/types";
import { parse } from "exifr";

/** What upload needs from the file: display EXIF plus the orientation and pixel size tags. */
export interface ExifRead {
	exif: Exif | null;
	/** EXIF orientation 1–8; 5–8 mean the stored pixels are rotated 90°. */
	orientation?: number;
	width?: number;
	height?: number;
}

const PICK = [
	"Make",
	"Model",
	"LensModel",
	"FocalLength",
	"FocalLengthIn35mmFormat",
	"FNumber",
	"ExposureTime",
	"ISO",
	"ExposureCompensation",
	"Flash",
	"Software",
	"DateTimeOriginal",
	"OffsetTimeOriginal",
	"Orientation",
	"ExifImageWidth",
	"ExifImageHeight",
];

/** Reads camera settings. GPS is never parsed, so a photo's location can't leak. */
export async function readExif(bytes: ArrayBuffer): Promise<ExifRead> {
	let tags: Record<string, unknown> | undefined;
	try {
		tags = await parse(new Uint8Array(bytes), {
			tiff: true,
			exif: true,
			gps: false,
			ifd1: false,
			interop: false,
			xmp: false,
			icc: false,
			iptc: false,
			jfif: false,
			ihdr: false,
			// Raw values: numbers stay numbers and dates stay "YYYY:MM:DD HH:MM:SS".
			translateValues: false,
			reviveValues: false,
			mergeOutput: true,
			pick: PICK,
		});
	} catch {
		// Not every format carries EXIF (or exifr can't read it); the photo still uploads.
		return { exif: null };
	}
	if (!tags) {
		return { exif: null };
	}

	const text = (name: string) => {
		const value = tags[name];
		return typeof value === "string" && value.trim() ? value.trim() : undefined;
	};
	const number = (name: string) => {
		const value = tags[name];
		return typeof value === "number" && Number.isFinite(value) ? value : undefined;
	};
	const flash = number("Flash");
	const exif: Exif = {
		make: text("Make"),
		model: text("Model"),
		lens: text("LensModel"),
		focalLength: number("FocalLength"),
		focalLength35: number("FocalLengthIn35mmFormat"),
		aperture: number("FNumber"),
		exposureTime: number("ExposureTime"),
		iso: number("ISO"),
		exposureCompensation: number("ExposureCompensation"),
		// Bit 0 of the Flash tag: whether it fired.
		flash: flash === undefined ? undefined : (flash & 1) === 1,
		software: text("Software"),
		takenAt: takenAt(text("DateTimeOriginal"), text("OffsetTimeOriginal")),
	};
	const present = Object.fromEntries(
		Object.entries(exif).filter(([, value]) => value !== undefined),
	) as Exif;
	return {
		exif: Object.keys(present).length > 0 ? present : null,
		orientation: number("Orientation"),
		width: number("ExifImageWidth"),
		height: number("ExifImageHeight"),
	};
}

/** "2024:05:01 07:12:03" + "-04:00" -> "2024-05-01T07:12:03-04:00" (no offset: local time). */
export function takenAt(dateTime?: string, offset?: string): string | undefined {
	const match =
		dateTime && /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(dateTime);
	if (!match) {
		return undefined;
	}
	const [, year, month, day, hour, minute, second] = match;
	if (year === "0000") {
		return undefined;
	}
	const zone = offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : "";
	return `${year}-${month}-${day}T${hour}:${minute}:${second}${zone}`;
}
