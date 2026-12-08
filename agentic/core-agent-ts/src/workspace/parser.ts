import { readFileSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";

export interface ParsedMarkdown<T> {
	frontmatter: Partial<T>;
	body: string;
}

/**
 * Splits optional YAML frontmatter (`---\n...\n---`) from the Markdown body
 * and parses the frontmatter YAML into an object.
 */
export function parseMarkdownFile<T = Record<string, unknown>>(
	filePath: string,
): ParsedMarkdown<T> {
	let raw: string;
	try {
		raw = readFileSync(filePath, "utf8");
	} catch (err) {
		throw new Error(
			`read ${filePath}: ${err instanceof Error ? err.message : String(err)}`,
			{ cause: err },
		);
	}

	// Normalize CRLF for consistent parsing across macOS/Linux/Windows
	const normalized = raw.replace(/\r\n/g, "\n");
	const trimmed = normalized.trim();

	if (!trimmed.startsWith("---\n")) {
		return {
			frontmatter: {},
			body: normalized.trim(),
		};
	}

	const rest = trimmed.slice("---\n".length);
	const idx = rest.indexOf("\n---");
	if (idx < 0) {
		throw new Error(`unterminated YAML frontmatter in ${filePath}`);
	}

	const frontmatterRaw = rest.slice(0, idx);
	const afterDelimiter = rest.slice(idx + "\n---".length);
	const body = afterDelimiter.trim();

	let frontmatter: Partial<T> = {};
	if (frontmatterRaw.trim().length > 0) {
		try {
			const parsed = YAML.parse(frontmatterRaw);
			if (parsed && typeof parsed === "object") {
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- untyped YAML frontmatter; callers validate the fields they read.
				frontmatter = parsed as Partial<T>;
			}
		} catch (err) {
			throw new Error(
				`parse frontmatter in ${filePath}: ${err instanceof Error ? err.message : String(err)}`,
				{ cause: err },
			);
		}
	}

	return { frontmatter, body };
}

export function defaultNameFromFile(filePath: string): string {
	const base = path.basename(filePath);
	const ext = path.extname(base);
	return ext ? base.slice(0, -ext.length) : base;
}
