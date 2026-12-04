import type { ReactNode } from "react";
import {
	VscAccount as About,
	VscDeviceCamera as Camera,
	VscProject as Folder,
	VscHome as HomeIcon,
	VscMail as Mail,
} from "react-icons/vsc";

export type AppRoute = {
	id: string;
	title: string;
	/** Short blurb used by the home page section list. */
	description: string;
	icon: ReactNode;
	href: string;
};

export const routes = [
	{
		id: "home",
		title: "Home",
		description: "Start here: who I am and what's on this site.",
		icon: <HomeIcon />,
		href: "/",
	},
	{
		id: "about",
		title: "About",
		description: "Career, education, skills and leadership.",
		icon: <About />,
		href: "/about",
	},
	{
		id: "projects",
		title: "Projects",
		description: "Things I've built, from puzzle solvers to this site.",
		icon: <Folder />,
		href: "/projects",
	},
	{
		id: "gallery",
		title: "Gallery",
		description: "Wildlife and nature photography.",
		icon: <Camera />,
		href: "/gallery",
	},
	{
		id: "contact",
		title: "Contact",
		description: "Send me a message. I'm always happy to connect.",
		icon: <Mail />,
		href: "/contact",
	},
] satisfies AppRoute[];

/** The section a pathname belongs to, or undefined for unknown paths (404). */
export function routeForPath(pathname: string): AppRoute | undefined {
	if (pathname === "/") {
		return routes[0];
	}
	// `/queens` lives outside `/projects` but belongs to it.
	if (pathname.startsWith("/queens")) {
		return routes.find((route) => route.id === "projects");
	}
	return routes.find((route) => route.href !== "/" && pathname.startsWith(route.href));
}

export function isActiveRoute(route: AppRoute, pathname: string) {
	return routeForPath(pathname)?.id === route.id;
}
