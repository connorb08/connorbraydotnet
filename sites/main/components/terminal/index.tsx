import type { TerminalRuntime } from "./controller";
import type { HTMLAttributes, KeyboardEvent } from "react";
import { useShell } from "../../layouts/main/shell-context";
import { complete, useTerminalController } from "./controller";
import style from "./style.module.scss";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { VscChromeMinimize, VscClose, VscTerminal } from "react-icons/vsc";
import { useLocation, useNavigate } from "react-router";

type TerminalProps = {
	/** Spread onto the title bar, e.g. pointer handlers that make it a drag handle. */
	barProps?: HTMLAttributes<HTMLElement>;
};

// oxlint-disable-next-line max-lines-per-function -- one cohesive widget; splitting hurts readability.
export default function Terminal({ barProps }: TerminalProps) {
	const { pathname } = useLocation();
	const nav = useNavigate();
	const { setTerminalOpen, minimizeTerminal } = useShell();
	const inputId = useId();
	const inputRef = useRef<HTMLInputElement>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	const [value, setValue] = useState("");

	const runtime = useMemo<TerminalRuntime>(
		() => ({
			nav,
			pathname,
			close: () => setTerminalOpen(false),
			openUrl: (url) => window.open(url, "_blank", "noopener,noreferrer"),
		}),
		[nav, pathname, setTerminalOpen],
	);
	const { lines, submit, recall, clear } = useTerminalController(runtime);

	useEffect(() => {
		inputRef.current?.focus();
	}, []);

	// Keep the prompt in view as output grows.
	useEffect(() => {
		const el = scrollRef.current;
		if (el) {
			el.scrollTop = el.scrollHeight;
		}
	});

	const cwd = `~${pathname === "/" ? "" : pathname}`;

	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.key === "ArrowUp" || event.key === "ArrowDown") {
			const entry = recall(event.key === "ArrowUp" ? 1 : -1);
			if (entry !== undefined) {
				event.preventDefault();
				setValue(entry);
			}
		} else if (event.key === "Tab") {
			event.preventDefault();
			setValue(complete(value));
		} else if (event.key === "l" && event.ctrlKey) {
			event.preventDefault();
			clear();
		} else if (event.key === "Escape") {
			setTerminalOpen(false);
		}
	};

	return (
		<section className={style.terminal} aria-label="Terminal">
			<header {...barProps} className={style.terminal__bar}>
				<span className={style.terminal__bar__tab}>
					<VscTerminal aria-hidden /> csh
				</span>
				<span className={style.terminal__bar__text} />
				<button
					type="button"
					className={style.terminal__bar__button}
					onClick={minimizeTerminal}
					aria-label="Minimize terminal"
					title="Minimize"
				>
					<VscChromeMinimize aria-hidden />
				</button>
				<button
					type="button"
					className={style.terminal__bar__button}
					onClick={() => setTerminalOpen(false)}
					aria-label="Close terminal"
					title="Close (Ctrl+`)"
				>
					<VscClose aria-hidden />
				</button>
			</header>
			{/* Clicking anywhere in the scrollback focuses the prompt, like a real terminal. */}
			{/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- convenience only; the input is reachable by keyboard. */}
			<div
				className={style.terminal__body}
				ref={scrollRef}
				onClick={() => inputRef.current?.focus()}
			>
				<div role="log" aria-live="polite">
					{lines.map((line) =>
						line.kind === "input" ? (
							<div key={line.id} className={style.line}>
								<Prompt cwd={line.cwd ?? cwd} />
								<span>{line.text}</span>
							</div>
						) : (
							<div key={line.id} className={style.line} data-kind={line.kind}>
								{line.text}
							</div>
						),
					)}
				</div>
				<form
					className={style.line}
					onSubmit={(event) => {
						event.preventDefault();
						submit(value);
						setValue("");
					}}
				>
					<label htmlFor={inputId}>
						<Prompt cwd={cwd} />
					</label>
					<input
						id={inputId}
						ref={inputRef}
						className={style.input}
						value={value}
						onChange={(event) => setValue(event.target.value)}
						onKeyDown={onKeyDown}
						autoComplete="off"
						autoCapitalize="off"
						spellCheck={false}
						aria-label="Terminal command"
					/>
				</form>
			</div>
		</section>
	);
}

function Prompt({ cwd }: { cwd: string }) {
	return (
		<span className={style.prompt} aria-hidden>
			<span className={style.prompt__user}>guest@connorbray</span>
			<span className={style.prompt__cwd}>{cwd}</span>
			<span className={style.prompt__sigil}>$</span>
		</span>
	);
}
