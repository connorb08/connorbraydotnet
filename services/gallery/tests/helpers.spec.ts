import { decodeCursor, encodeCursor } from "../src/cursor";
import { takenAt } from "../src/exif";
import { uuid7 } from "../src/ids";
import { expect, test } from "bun:test";

test("cursor round-trips and rejects garbage", () => {
	const cursor = { sortAt: "2024-05-01T07:12:03-04:00", id: "0190-abc" };
	const encoded = encodeCursor(cursor);
	expect(encoded).toMatch(/^[\w-]+$/);
	expect(decodeCursor(encoded)).toEqual(cursor);
	expect(decodeCursor("garbage")).toBeUndefined();
	expect(decodeCursor(btoa(JSON.stringify([1, 2])))).toBeUndefined();
	expect(decodeCursor(undefined)).toBeUndefined();
});

test("EXIF date to ISO, with the offset when recorded", () => {
	expect(takenAt("2024:05:01 07:12:03", "-04:00")).toBe("2024-05-01T07:12:03-04:00");
	expect(takenAt("2024:05:01 07:12:03")).toBe("2024-05-01T07:12:03");
	expect(takenAt("2024:05:01 07:12:03", "bogus")).toBe("2024-05-01T07:12:03");
	expect(takenAt("0000:00:00 00:00:00")).toBeUndefined();
	expect(takenAt(undefined)).toBeUndefined();
});

test("uuid7 is a v7 UUID that sorts by time", () => {
	const earlier = uuid7(1_700_000_000_000);
	const later = uuid7(1_700_000_000_001);
	expect(earlier).toMatch(
		/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
	);
	expect(earlier < later).toBe(true);
});
