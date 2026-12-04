import type { ReactNode } from "react";
import { Button, LinkButton } from "#components/ui/buttons/button";
import style from "./style.module.scss";
import { NavLink, useLocation } from "react-router";

type ErrorPageProps = {
	/** HTTP-ish status shown above the title, e.g. 404 or 500. */
	status: number | string;
	statusText: string;
	title: string;
	message: ReactNode;
	/** The command echoed in the shell panel, e.g. `cd /nope`. */
	command: string;
	/** What the "shell" printed back. */
	output: string;
	/** Developer details (stack trace), only shown in dev. */
	stack?: string;
	/** Offer a "Try again" button (for real errors, not 404s). */
	retry?: boolean;
	/**
	 * Rendered outside the site layout (root error boundary): add our own home logo, and use
	 * full page loads in case the app itself is what broke.
	 */
	standalone?: boolean;
};

export function ErrorPage({
	status,
	statusText,
	title,
	message,
	command,
	output,
	stack,
	retry = false,
	standalone = false,
}: ErrorPageProps) {
	return (
		<div className={style.page} data-standalone={standalone || undefined}>
			{standalone && (
				<NavLink to="/" reloadDocument className={style.home} aria-label="Home">
					<img src="/logo.svg" alt="" width={40} height={40} />
				</NavLink>
			)}

			<div className={style.content}>
				<p className={style.status}>
					<span className={style.status__code}>{status}</span>
					<span className={style.status__text}>{statusText}</span>
				</p>
				<h1 className={style.title}>{title}</h1>
				<p className={style.message}>{message}</p>

				<div className={style.shell}>
					<p className={style.shell__line}>
						<span className={style.shell__user}>guest@connorbray</span>
						<span className={style.shell__cwd}>~</span>
						<span className={style.shell__sigil}>$</span>
						<span className={style.shell__command}>{command}</span>
					</p>
					<p className={style.shell__line} data-kind="error">
						{output}
					</p>
					<p className={style.shell__line}>
						<span className={style.shell__user}>guest@connorbray</span>
						<span className={style.shell__cwd}>~</span>
						<span className={style.shell__sigil}>$</span>
						<span className={style.shell__cursor} aria-hidden />
					</p>
				</div>

				<div className={style.actions}>
					{retry && (
						<Button variant="primary" onClick={() => window.location.reload()}>
							Try again
						</Button>
					)}
					<LinkButton
						to="/"
						variant={retry ? "secondary" : "primary"}
						reloadDocument={standalone}
					>
						Return home
					</LinkButton>
				</div>

				{stack && (
					<details className={style.stack}>
						<summary>Stack trace</summary>
						<pre>
							<code>{stack}</code>
						</pre>
					</details>
				)}
			</div>
		</div>
	);
}

/** The "cd: no such file" page for routes that don't exist. */
export function NotFoundPage({ standalone = false }: { standalone?: boolean }) {
	const { pathname } = useLocation();
	return (
		<ErrorPage
			status={404}
			statusText="Not Found"
			title="Page not found"
			message="That page doesn't exist, or it moved somewhere else."
			command={`cd ${pathname}`}
			output={`cd: no such file or directory: ${pathname}`}
			standalone={standalone}
		/>
	);
}
