import { densitySrcSet, imageUrl, widthSrcSet } from "./url";
import { describe, expect, it } from "vite-plus/test";

describe("imageUrl", () => {
	it("builds a transform URL for a same-site path", () => {
		expect(imageUrl("/headshot.jpeg", { width: 88 })).toBe(
			"/cdn-cgi/image/width=88,quality=80,format=auto/headshot.jpeg",
		);
	});

	it("keeps absolute URLs whole and includes optional params", () => {
		expect(
			imageUrl("https://content.connorbray.net/a.png", {
				width: 44,
				height: 44,
				dpr: 2,
				fit: "cover",
				quality: 70,
			}),
		).toBe(
			"/cdn-cgi/image/width=44,height=44,dpr=2,fit=cover,quality=70,format=auto/https://content.connorbray.net/a.png",
		);
	});

	it("adds the metadata option when set", () => {
		expect(imageUrl("/a.jpeg", { width: 32, metadata: "none" })).toBe(
			"/cdn-cgi/image/width=32,metadata=none,quality=80,format=auto/a.jpeg",
		);
	});

	it("passes through SVGs, data URLs and disabled transforms", () => {
		expect(imageUrl("/logo.svg", { width: 40 })).toBe("/logo.svg");
		expect(imageUrl("data:image/png;base64,AA", { width: 40 })).toBe(
			"data:image/png;base64,AA",
		);
		expect(imageUrl("/a.jpeg", { width: 40 }, false)).toBe("/a.jpeg");
	});
});

describe("srcset builders", () => {
	it("lists 1x-3x densities", () => {
		expect(densitySrcSet("/a.jpeg", { width: 10 })).toBe(
			"/cdn-cgi/image/width=10,quality=80,format=auto/a.jpeg 1x, /cdn-cgi/image/width=10,dpr=2,quality=80,format=auto/a.jpeg 2x, /cdn-cgi/image/width=10,dpr=3,quality=80,format=auto/a.jpeg 3x",
		);
	});

	it("lists one candidate per width", () => {
		expect(widthSrcSet("/a.jpeg", [400, 800])).toBe(
			"/cdn-cgi/image/width=400,quality=80,format=auto/a.jpeg 400w, /cdn-cgi/image/width=800,quality=80,format=auto/a.jpeg 800w",
		);
	});
});
