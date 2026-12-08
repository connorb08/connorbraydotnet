import fs from "node:fs";
import path from "node:path";

export class ListStore {
	private items: string[] = [];
	private readonly dataFile?: string;

	constructor(dataFile?: string) {
		this.dataFile = dataFile;
		this.load();
	}

	private load(): void {
		if (!this.dataFile || !fs.existsSync(this.dataFile)) {
			return;
		}

		try {
			const raw = fs.readFileSync(this.dataFile, "utf-8");
			const parsed: unknown = JSON.parse(raw);
			if (Array.isArray(parsed) && parsed.every((entry) => typeof entry === "string")) {
				this.items = parsed;
			}
		} catch (err) {
			console.error(`[list-mcp] Failed to load ${this.dataFile}:`, err);
		}
	}

	private persist(): void {
		if (!this.dataFile) return;

		try {
			fs.mkdirSync(path.dirname(this.dataFile), { recursive: true });
			fs.writeFileSync(this.dataFile, JSON.stringify(this.items, null, 2), "utf-8");
		} catch (err) {
			console.error(`[list-mcp] Failed to persist ${this.dataFile}:`, err);
		}
	}

	read(): string[] {
		return [...this.items];
	}

	add(item: string): { index: number; item: string; count: number } {
		this.items.push(item);
		this.persist();
		return {
			index: this.items.length - 1,
			item,
			count: this.items.length,
		};
	}
}
