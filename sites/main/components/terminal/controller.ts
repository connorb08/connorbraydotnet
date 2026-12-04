import { aboutMe } from "../../data/about-me";
import { routes } from "../navigation/pages";
import { useCallback, useRef, useState } from "react";

export type TerminalLine = {
	id: number;
	kind: "input" | "output" | "error" | "accent";
	text: string;
	/** Prompt path shown with an input line. */
	cwd?: string;
};

export type TerminalRuntime = {
	/** Narrower than react-router's overloaded NavigateFunction, which satisfies it. */
	nav: (to: string, options?: { viewTransition?: boolean }) => void | Promise<void>;
	pathname: string;
	close: () => void;
	openUrl: (url: string) => void;
};

type CommandOutput = { kind?: TerminalLine["kind"]; text: string }[] | "clear";

const DIRECTORIES = routes.filter((route) => route.href !== "/").map((route) => route.id);

const LINKS: Record<string, string> = {
	github: aboutMe.github,
	linkedin: aboutMe.linkedin,
	resume: "https://resume.connorbray.net",
	email: `mailto:${aboutMe.email}`,
};

const HELP = [
	"help                 show this list",
	"ls                   list pages",
	"cd <page>            open a page (cd .. goes up, cd ~ goes home)",
	"pwd                  print the current page",
	"whoami               a short introduction",
	"open <link>          github · linkedin · resume · email",
	"date                 print the current date and time",
	"echo <text>          print text",
	"cowsay <text>        moo",
	"clear                clear the screen (or Ctrl+L)",
	"exit                 close the terminal (or Ctrl+`)",
];

export const COMMANDS = [
	"help",
	"ls",
	"cd",
	"pwd",
	"whoami",
	"open",
	"date",
	"echo",
	"cowsay",
	"clear",
	"exit",
];

const COW = [
	"        \\   ^__^",
	"         \\  (oo)\\_______",
	"            (__)\\       )\\/\\",
	"                ||----w |",
	"                ||     ||",
];

/** Word-wraps text to `width` columns, hard-breaking words longer than a line. */
function wrap(text: string, width: number): string[] {
	const lines: string[] = [];
	let line = "";
	for (const word of text.split(/\s+/).filter(Boolean)) {
		for (let chunk = word; chunk.length > 0; chunk = chunk.slice(width)) {
			const piece = chunk.slice(0, width);
			if (line === "") {
				line = piece;
			} else if (line.length + 1 + piece.length <= width) {
				line += ` ${piece}`;
			} else {
				lines.push(line);
				line = piece;
			}
		}
	}
	lines.push(line);
	return lines;
}

/** The classic cowsay: a speech bubble (wrapped at 40 columns) above an ASCII cow. */
export function cowsay(message: string, width = 40): string[] {
	const lines = wrap(message.trim() || "moo", width);
	const longest = Math.max(...lines.map((line) => line.length));
	const pad = (line: string) => line.padEnd(longest);
	const body =
		lines.length === 1
			? [`< ${pad(lines[0] ?? "")} >`]
			: lines.map((line, i) => {
					const [open, close] =
						i === 0 ? ["/", "\\"] : i === lines.length - 1 ? ["\\", "/"] : ["|", "|"];
					return `${open} ${pad(line)} ${close}`;
				});
	return [` ${"_".repeat(longest + 2)}`, ...body, ` ${"-".repeat(longest + 2)}`, ...COW];
}

/** Resolves a `cd` argument against the current path. Returns null for unknown pages. */
export function resolvePath(arg: string, pathname: string): string | null {
	const target = arg.trim().replace(/\/+$/, "");
	if (target === "" || target === "~" || target === "/" || target === "~/") {
		return "/";
	}
	if (target === "..") {
		const parent = pathname.replace(/\/[^/]*$/, "");
		return parent === "" ? "/" : parent;
	}
	if (target === ".") {
		return pathname;
	}
	const absolute = target.startsWith("~/")
		? target.slice(1)
		: target.startsWith("/")
			? target
			: `${pathname === "/" ? "" : pathname}/${target}`;
	const known = new Set(["/", ...routes.map((route) => route.href), "/queens"]);
	const top = `/${absolute.split("/")[1] ?? ""}`;
	if (known.has(absolute)) {
		return absolute;
	}
	// Allow `cd queens` from anywhere since that project lives at the root.
	if (absolute.endsWith("/queens")) {
		return "/queens";
	}
	return known.has(top) && top !== "/" ? absolute : null;
}

export function runCommand(rawInput: string, runtime: TerminalRuntime): CommandOutput {
	const [command = "", ...args] = rawInput.trim().split(/\s+/);
	const rest = args.join(" ");

	switch (command) {
		case "help":
			return HELP.map((text) => ({ text }));
		case "ls":
			return [
				{
					kind: "accent",
					text:
						runtime.pathname.startsWith("/projects") || runtime.pathname === "/queens"
							? "queens/"
							: DIRECTORIES.map((dir) => `${dir}/`).join("  "),
				},
			];
		case "cd": {
			const target = resolvePath(rest, runtime.pathname);
			if (target === null) {
				return [{ kind: "error", text: `cd: no such page: ${rest}` }];
			}
			void runtime.nav(target, { viewTransition: true });
			return [];
		}
		case "pwd":
			return [{ text: `~${runtime.pathname === "/" ? "" : runtime.pathname}` }];
		case "whoami":
			return [
				{
					kind: "accent",
					text: `${aboutMe.name} — ${aboutMe.title}, ${aboutMe.location}`,
				},
				{
					text: "I build web and cloud software, and photograph birds when I'm away from it.",
				},
				{ text: "Try `cd projects` or `open github`." },
			];
		case "open": {
			const url = LINKS[rest.toLowerCase()];
			if (!url) {
				return [
					{ kind: "error", text: `open: try one of ${Object.keys(LINKS).join(", ")}` },
				];
			}
			runtime.openUrl(url);
			return [{ text: `opening ${rest}…` }];
		}
		case "date":
			return [{ text: new Date().toString() }];
		case "echo":
			return [{ text: rest }];
		case "cowsay":
			return cowsay(rest).map((text) => ({ text }));
		case "clear":
			return "clear";
		case "exit":
			runtime.close();
			return [];
		case "sudo":
			return [{ kind: "error", text: "nice try." }];
		default:
			return [
				{
					kind: "error",
					text: `command not found: ${command}. Type 'help' for a list of commands.`,
				},
			];
	}
}

/** Completes the last word of the input against commands or page names. */
export function complete(input: string): string {
	const parts = input.split(" ");
	const last = parts.at(-1) ?? "";
	const pool =
		parts.length === 1
			? COMMANDS
			: parts[0] === "cd"
				? [...DIRECTORIES, "queens", "~"]
				: parts[0] === "open"
					? Object.keys(LINKS)
					: [];
	const matches = pool.filter((option) => option.startsWith(last));
	if (matches.length !== 1 || last === "") {
		return input;
	}
	parts[parts.length - 1] = matches[0] ?? last;
	return parts.join(" ") + (parts.length === 1 ? " " : "");
}

const WELCOME: TerminalLine[] = [
	{ id: 0, kind: "accent", text: "connorbray.net shell — type 'help' to get started." },
];

export function useTerminalController(runtime: TerminalRuntime) {
	const [lines, setLines] = useState<TerminalLine[]>(WELCOME);
	const history = useRef<string[]>([]);
	const historyIndex = useRef(-1);
	const nextId = useRef(1);

	const submit = useCallback(
		(input: string) => {
			const trimmed = input.trim();
			const cwd = `~${runtime.pathname === "/" ? "" : runtime.pathname}`;
			historyIndex.current = -1;
			if (trimmed === "") {
				setLines((prev) => [
					...prev,
					{ id: nextId.current++, kind: "input", text: "", cwd },
				]);
				return;
			}
			history.current = [trimmed, ...history.current.filter((h) => h !== trimmed)].slice(
				0,
				50,
			);

			const output = runCommand(trimmed, runtime);
			if (output === "clear") {
				setLines([]);
				return;
			}
			setLines((prev) =>
				[
					...prev,
					{ id: nextId.current++, kind: "input" as const, text: trimmed, cwd },
					...output.map((line) => ({
						id: nextId.current++,
						kind: line.kind ?? ("output" as const),
						text: line.text,
					})),
				].slice(-200),
			);
		},
		[runtime],
	);

	/** Steps through history. `direction` 1 = older, -1 = newer. Returns the entry to show. */
	const recall = useCallback((direction: 1 | -1): string | undefined => {
		const next = historyIndex.current + direction;
		if (next < -1 || next >= history.current.length) {
			return undefined;
		}
		historyIndex.current = next;
		return next === -1 ? "" : history.current[next];
	}, []);

	const clear = useCallback(() => setLines([]), []);

	return { lines, submit, recall, clear };
}
