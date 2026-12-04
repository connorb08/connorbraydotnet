/**
 * `<link rel="preload">` entries for the fonts most pages draw with, so they download with
 * the HTML instead of after `base.css` is parsed. Without this the text first paints in a
 * fallback font and shifts when each font arrives (`font-display: swap`).
 *
 * Only the Latin subsets of the upright styles: other subsets and Cascadia's italic load on
 * demand as before. The `?url` imports resolve to the same hashed files the CSS references,
 * so the browser reuses the preloaded copy. Spread into a React Router `links` export:
 *
 *   export const links: Route.LinksFunction = () => [...fontPreloads];
 */
import mono from "@fontsource-variable/cascadia-code/files/cascadia-code-latin-wght-normal.woff2?url";
import ui from "@fontsource-variable/google-sans-flex/files/google-sans-flex-latin-wght-normal.woff2?url";
import display from "@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2?url";

export const fontPreloads = [ui, display, mono].map((href) => ({
	rel: "preload",
	href,
	as: "font",
	type: "font/woff2",
	// Fonts are fetched in CORS mode even from the same origin; without this the preload is
	// discarded and the font is downloaded twice.
	crossOrigin: "anonymous" as const,
}));
