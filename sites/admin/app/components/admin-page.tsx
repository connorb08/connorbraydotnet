import type { ReactNode } from "react";
import styles from "./admin-page.module.css";
import { NavLink } from "react-router";

const SECTIONS = [
	{ to: "/", label: "Home", end: true },
	{ to: "/gallery", label: "Gallery", end: true },
	{ to: "/gallery/albums", label: "Albums", end: false },
	{ to: "/database", label: "Database", end: false },
];

export interface AdminPageProps {
	/** Shell-style path above the title, e.g. `~/gallery`, as on the main site. */
	path: string;
	title: ReactNode;
	description?: ReactNode;
	/** Buttons next to the title. */
	actions?: ReactNode;
	/** Use the full width (for photo grids). */
	wide?: boolean;
	children: ReactNode;
}

/** Admin chrome: section nav, then a page header in the main site's style. */
export function AdminPage({
	path,
	title,
	description,
	actions,
	wide,
	children,
}: AdminPageProps) {
	return (
		<div className={styles.shell}>
			<nav className={styles.nav} aria-label="Admin sections">
				<NavLink to="/" className={styles.brand}>
					<span className={styles.brand__root}>~</span>/admin
				</NavLink>
				{SECTIONS.map((section) => (
					<NavLink
						key={section.to}
						to={section.to}
						end={section.end}
						className={({ isActive }) =>
							isActive ? `${styles.link} ${styles.active}` : styles.link
						}
					>
						{section.label}
					</NavLink>
				))}
			</nav>
			<main className={wide ? `${styles.main} ${styles.wide}` : styles.main}>
				<header className={styles.header}>
					<div className={styles.header__text}>
						<span className={styles.header__path}>
							<span className={styles.header__root}>{path.slice(0, 1)}</span>
							{path.slice(1)}
						</span>
						<h1 className={styles.header__title}>{title}</h1>
						{description && <p className={styles.header__description}>{description}</p>}
					</div>
					{actions && <div className={styles.header__actions}>{actions}</div>}
				</header>
				{children}
			</main>
		</div>
	);
}
