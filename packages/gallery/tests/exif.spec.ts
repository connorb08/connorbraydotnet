import {
	exifRows,
	exifSummary,
	formatCamera,
	formatCompensation,
	formatExposure,
	formatTakenAt,
} from "../src/exif";
import { slugify } from "../src/types";
import { describe, expect, test } from "bun:test";

describe("EXIF formatting", () => {
	test("exposure as a fraction below a second", () => {
		expect(formatExposure(0.002)).toBe("1/500 s");
		expect(formatExposure(1 / 3)).toBe("1/3 s");
		expect(formatExposure(2.5)).toBe("2.5 s");
	});

	test("compensation in stops with a sign", () => {
		expect(formatCompensation(-0.67)).toBe("−0.7 EV");
		expect(formatCompensation(0.33)).toBe("+0.3 EV");
		expect(formatCompensation(0.01)).toBe("0 EV");
	});

	test("camera drops a make the model already includes", () => {
		expect(formatCamera({ make: "Canon", model: "Canon EOS R5" })).toBe("Canon EOS R5");
		expect(formatCamera({ make: "SONY", model: "ILCE-7M3" })).toBe("SONY ILCE-7M3");
		expect(formatCamera({ make: "NIKON CORPORATION", model: "NIKON Z 9" })).toBe(
			"NIKON Z 9",
		);
		expect(formatCamera({ make: "Fujifilm" })).toBe("Fujifilm");
	});

	test("taken-at stays in the camera's local time", () => {
		expect(formatTakenAt("2024-05-01T07:12:03-04:00", "en-US")).toBe(
			"May 1, 2024, 7:12 AM",
		);
		expect(formatTakenAt("not a date")).toBe("not a date");
	});

	test("rows only for recorded values, equivalent focal length when it differs", () => {
		const rows = exifRows({
			focalLength: 400,
			focalLength35: 600,
			aperture: 5.6,
			iso: 800,
		});
		expect(rows).toEqual([
			{ label: "Focal length", value: "400 mm (600 mm equiv.)" },
			{ label: "Aperture", value: "ƒ/5.6" },
			{ label: "ISO", value: "800" },
		]);
		expect(exifRows({})).toEqual([]);
	});

	test("summary line", () => {
		expect(
			exifSummary({ aperture: 8, exposureTime: 0.001, iso: 400, focalLength: 600 }),
		).toBe("ƒ/8 · 1/1000 s · ISO 400 · 600 mm");
	});
});

test("slugify", () => {
	expect(slugify("Great Blue Heron!")).toBe("great-blue-heron");
	expect(slugify("  Café — Québec ")).toBe("cafe-quebec");
	expect(slugify("---")).toBe("");
});
