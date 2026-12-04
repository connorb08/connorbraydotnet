import type { TerminalRuntime } from "./controller";
import { complete, cowsay, resolvePath, runCommand } from "./controller";
import { describe, expect, it, vi } from "vite-plus/test";

describe("resolvePath", () => {
	it("goes home for ~, / and empty input", () => {
		expect(resolvePath("", "/about")).toBe("/");
		expect(resolvePath("~", "/about")).toBe("/");
		expect(resolvePath("/", "/about")).toBe("/");
	});

	it("resolves relative, absolute and parent paths", () => {
		expect(resolvePath("about", "/")).toBe("/about");
		expect(resolvePath("~/projects", "/about")).toBe("/projects");
		expect(resolvePath("..", "/projects/portfolio")).toBe("/projects");
		expect(resolvePath("..", "/about")).toBe("/");
	});

	it("maps queens to its root-level page from anywhere", () => {
		expect(resolvePath("queens", "/projects")).toBe("/queens");
		expect(resolvePath("queens", "/")).toBe("/queens");
	});

	it("rejects unknown pages", () => {
		expect(resolvePath("nope", "/")).toBeNull();
	});
});

describe("complete", () => {
	it("completes commands and their arguments", () => {
		expect(complete("whoa")).toBe("whoami ");
		expect(complete("cd pro")).toBe("cd projects");
		expect(complete("open git")).toBe("open github");
	});

	it("leaves ambiguous input alone", () => {
		expect(complete("c")).toBe("c");
	});
});

const runtime = () => ({
	nav: vi.fn<TerminalRuntime["nav"]>(),
	pathname: "/",
	close: vi.fn<TerminalRuntime["close"]>(),
	openUrl: vi.fn<TerminalRuntime["openUrl"]>(),
});

describe("runCommand", () => {
	it("navigates on cd and reports unknown pages", () => {
		const rt = runtime();
		expect(runCommand("cd about", rt)).toEqual([]);
		expect(rt.nav).toHaveBeenCalledWith("/about", { viewTransition: true });
		expect(runCommand("cd nowhere", rt)).toEqual([
			{ kind: "error", text: "cd: no such page: nowhere" },
		]);
	});

	it("returns clear for clear", () => {
		expect(runCommand("clear", runtime())).toBe("clear");
	});
});

describe("cowsay", () => {
	it("draws a single-line bubble", () => {
		expect(cowsay("hi").slice(0, 3)).toEqual([" ____", "< hi >", " ----"]);
	});

	it("defaults to moo and always ends with the cow", () => {
		const out = cowsay("");
		expect(out[1]).toBe("< moo >");
		expect(out.at(-1)).toBe("                ||     ||");
	});

	it("wraps long messages into a multi-line bubble", () => {
		const out = cowsay("one two three", 7);
		expect(out.slice(1, 3)).toEqual(["/ one two \\", "\\ three   /"]);
	});
});
