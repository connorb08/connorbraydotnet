import type { AppRoute } from "#components/navigation/pages";
import type { WindowRect } from "./floating-terminal";
import type { ReactElement } from "react";
import { isActiveRoute, routes } from "#components/navigation/pages";
import { aboutMe } from "../../data/about-me";
import { FloatingTerminal, defaultTerminalRect } from "./floating-terminal";
import style from "./layout.module.scss";
import { ShellProvider, useShell } from "./shell-context";
import { Tooltip, TooltipContent, TooltipTrigger } from "components";
import { useState, ViewTransition } from "react";
import { VscTerminal } from "react-icons/vsc";
import { NavLink, Outlet, useLocation, useMatches } from "react-router";

export function MainLayout() {
	return (
		<ShellProvider>
			<Site />
		</ShellProvider>
	);
}

/** Routes opt into a wider content column with `export const handle = { wide: true }`. */
function isWide(handle: unknown) {
	return (
		typeof handle === "object" &&
		handle !== null &&
		"wide" in handle &&
		handle.wide === true
	);
}

function Site() {
	const { pathname } = useLocation();
	const wide = useMatches().some((match) => isWide(match.handle));
	const { terminalOpen, terminalMinimized } = useShell();
	// Lives here (not in the terminal) so the page can react to a snapped terminal.
	const [terminalRect, setTerminalRect] = useState<WindowRect | null>(null);
	// Closing the terminal forgets its position, so it reopens fresh in the middle of the screen.
	const [wasOpen, setWasOpen] = useState(terminalOpen);
	if (wasOpen !== terminalOpen) {
		setWasOpen(terminalOpen);
		if (!terminalOpen) {
			setTerminalRect(null);
		}
	}
	// A terminal snapped to one side splits the screen: the page moves into the other half.
	const snap = terminalOpen && !terminalMinimized ? terminalRect?.snap : undefined;
	const split = snap === "left" || snap === "right" ? snap : undefined;

	return (
		<div className={style.site} data-split={split}>
			<HomeButton />

			{/*
			 * Only a change of page animates: keyed by path, the old page exits and the new one
			 * enters. Every other update in here (pending links, data arriving) is `none`, so a
			 * navigation doesn't fade the page twice. The dock, terminal and logo stay put.
			 */}
			<ViewTransition key={pathname} enter="page-enter" exit="page-exit" default="none">
				<main className={style.main} data-wide={wide || undefined}>
					<Outlet />
				</main>
			</ViewTransition>

			<Footer />

			{terminalOpen && (
				<FloatingTerminal
					rect={terminalRect ?? defaultTerminalRect()}
					onRectChange={setTerminalRect}
					hidden={terminalMinimized}
				/>
			)}

			<Dock />
		</div>
	);
}

/** The site logo (a small network graph); always takes you home. */
function HomeButton() {
	return (
		<NavLink to="/" className={style.homeButton} aria-label="Home" title="Home">
			<img
				src="/logo.svg"
				alt=""
				width={64}
				height={64}
				className={style.homeButton__logo}
			/>
		</NavLink>
	);
}

function Dock() {
	const { pathname } = useLocation();
	const { terminalOpen, terminalMinimized, toggleTerminal } = useShell();

	return (
		<nav className={style.dock} aria-label="Primary">
			{routes.map((route) => (
				<DockLink key={route.id} route={route} active={isActiveRoute(route, pathname)} />
			))}
			<span className={style.dock__divider} aria-hidden />
			<DockTooltip label="Terminal">
				<button
					type="button"
					className={style.dock__item}
					onClick={toggleTerminal}
					aria-pressed={terminalOpen && !terminalMinimized}
					aria-label="Terminal"
					data-active={terminalOpen ? "" : undefined}
				>
					<VscTerminal aria-hidden />
				</button>
			</DockTooltip>
		</nav>
	);
}

function DockLink({ route, active }: { route: AppRoute; active: boolean }) {
	return (
		<DockTooltip label={route.title}>
			<NavLink
				to={route.href}
				className={style.dock__item}
				data-active={active ? "" : undefined}
				aria-label={route.title}
				aria-current={active ? "page" : undefined}
				prefetch="intent"
			>
				{route.icon}
			</NavLink>
		</DockTooltip>
	);
}

function DockTooltip({ label, children }: { label: string; children: ReactElement }) {
	return (
		<Tooltip>
			<TooltipTrigger render={children} />
			<TooltipContent side="top" sideOffset={10}>
				{label}
			</TooltipContent>
		</Tooltip>
	);
}

function Footer() {
	// oxlint-disable-next-line react/purity -- The copyright year reflects the render date.
	const year = new Date().getFullYear();
	return (
		<footer className={style.footer}>
			<div className={style.footer__inner}>
				<span className={style.footer__copyright}>© {year} Connor Bray</span>
				<span className={style.footer__links}>
					<a href={aboutMe.github} target="_blank" rel="noopener noreferrer">
						GitHub
					</a>
					<a href={aboutMe.linkedin} target="_blank" rel="noopener noreferrer">
						LinkedIn
					</a>
				</span>
			</div>
		</footer>
	);
}

export default MainLayout;
