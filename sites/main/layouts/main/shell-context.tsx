import type { PropsWithChildren } from "react";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";

/** Closed throws the terminal away; minimized only hides it, keeping its state. */
type TerminalState = "closed" | "open" | "minimized";

type ShellState = {
	/** True while the terminal exists, visible or minimized. */
	terminalOpen: boolean;
	terminalMinimized: boolean;
	setTerminalOpen: (open: boolean) => void;
	minimizeTerminal: () => void;
	/** Dock / Ctrl+` behavior: open it, bring it back from minimized, or minimize it. */
	toggleTerminal: () => void;
};

const ShellContext = createContext<ShellState | null>(null);

export function useShell() {
	const value = useContext(ShellContext);
	if (!value) {
		throw new Error("useShell must be used inside <ShellProvider>");
	}
	return value;
}

export function ShellProvider({ children }: PropsWithChildren) {
	const [terminal, setTerminal] = useState<TerminalState>("closed");
	const setTerminalOpen = useCallback(
		(open: boolean) => setTerminal(open ? "open" : "closed"),
		[],
	);
	const minimizeTerminal = useCallback(() => setTerminal("minimized"), []);
	const toggleTerminal = useCallback(
		() => setTerminal((state) => (state === "open" ? "minimized" : "open")),
		[],
	);

	// Ctrl+` toggles the terminal, like most editors.
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.ctrlKey && event.key === "`") {
				event.preventDefault();
				toggleTerminal();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [toggleTerminal]);

	const value = useMemo(
		() => ({
			terminalOpen: terminal !== "closed",
			terminalMinimized: terminal === "minimized",
			setTerminalOpen,
			minimizeTerminal,
			toggleTerminal,
		}),
		[terminal, setTerminalOpen, minimizeTerminal, toggleTerminal],
	);

	return <ShellContext.Provider value={value}>{children}</ShellContext.Provider>;
}
