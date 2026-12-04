import type { Route } from "./+types/root";
import { ErrorPage, NotFoundPage } from "#components/error-page/index";
import "themes/base.css";
import { FullscreenProvider } from "#providers/fullscreen";
import "#styles/App.scss";
import { ThemeProvider } from "#providers/theme";
import { getSession } from "./sessions.server";
import { useEffect } from "react";
import {
	isRouteErrorResponse,
	Links,
	Meta,
	Outlet,
	Scripts,
	ScrollRestoration,
	useLocation,
	useRouteLoaderData,
} from "react-router";
import { fontPreloads } from "themes/preload";

/** Start the fonts with the HTML so text doesn't shift when they arrive. */
export const links: Route.LinksFunction = () => [...fontPreloads];

export const meta: Route.MetaFunction = () => {
	return [{ title: "Connor Bray" }, { name: "description", content: "connorbray.net" }];
};

export async function loader({ request }: Route.LoaderArgs) {
	const session = await getSession(request.headers.get("Cookie"));
	const themeValue = session.get("theme");
	const fullscreen = session.get("fullscreen");

	return {
		theme: themeValue ?? null,
		fullscreen: fullscreen ?? false,
	};
}

export function Layout({ children }: { children: React.ReactNode }) {
	// Optional: this also renders the error page, when the root loader may not have run.
	const data = useRouteLoaderData<typeof loader>("root");
	useNoImageDrag();

	return (
		<html
			lang="en"
			data-theme={data?.theme ?? null}
			data-fullscreen={data?.fullscreen ? "" : null}
		>
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<meta name="theme-color" content="#191c22" />
				<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
				<link rel="icon" href="/favicon.ico" sizes="32x32" />
				<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
				<Meta />
				<Links />
			</head>
			<body>
				<FullscreenProvider fullscreen={data?.fullscreen ?? false}>
					<ThemeProvider theme={data?.theme ?? null}>{children}</ThemeProvider>
				</FullscreenProvider>
				<ScrollRestoration />
				<Scripts />
			</body>
		</html>
	);
}

/** Stops pictures being dragged out of the page. CSS covers WebKit/Blink; this covers Firefox. */
function useNoImageDrag() {
	useEffect(() => {
		const onDragStart = (event: DragEvent) => {
			if (event.target instanceof HTMLImageElement) {
				event.preventDefault();
			}
		};
		document.addEventListener("dragstart", onDragStart);
		return () => document.removeEventListener("dragstart", onDragStart);
	}, []);
}

export default function App() {
	return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	const { pathname } = useLocation();
	if (isRouteErrorResponse(error) && error.status === 404) {
		return <NotFoundPage standalone />;
	}

	const status = isRouteErrorResponse(error) ? error.status : 500;
	const statusText = isRouteErrorResponse(error)
		? error.statusText || "Error"
		: "Internal Server Error";
	// Only show real error details while developing.
	const dev = import.meta.env.DEV && error instanceof Error;

	return (
		<ErrorPage
			status={status}
			statusText={statusText}
			title="Something broke"
			message="That one's on me. Try again in a moment, or head back home."
			command={`open ${pathname}`}
			output={`error: ${dev ? error.message : `${status} ${statusText}`.toLowerCase()}`}
			stack={dev ? error.stack : undefined}
			retry
			standalone
		/>
	);
}
