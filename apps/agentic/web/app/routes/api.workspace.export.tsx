import type { LoaderFunctionArgs } from "react-router";
import {
	exportAllWorkspaceMarkdown,
	exportWorkspaceJsonSnapshot,
	exportWorkspaceMarkdown,
	getWorkspaceDocument,
	readTopLevelDocument,
} from "../lib/workspace.server";
import { serializeDocumentToJson } from "@agent-stack/resources";

export async function loader({ request }: LoaderFunctionArgs) {
	const url = new URL(request.url);
	const bundle = url.searchParams.get("bundle");
	// Narrowed to TopLevelDocumentKind / WorkspaceEntityKind by the equality checks below.
	const topLevel = url.searchParams.get("topLevel");
	const kind = url.searchParams.get("kind");
	const id = url.searchParams.get("id");
	const format = url.searchParams.get("format") || "md";

	if (bundle === "md") {
		const allMd = await exportAllWorkspaceMarkdown();
		return new Response(JSON.stringify(allMd, null, 2), {
			headers: {
				"Content-Type": "application/json; charset=utf-8",
				"Content-Disposition": 'attachment; filename="workspace-markdown-bundle.json"',
			},
		});
	}

	if (bundle === "json") {
		const snapshot = await exportWorkspaceJsonSnapshot();
		return new Response(JSON.stringify(snapshot, null, 2), {
			headers: {
				"Content-Type": "application/json; charset=utf-8",
				"Content-Disposition": 'attachment; filename="workspace-snapshot.json"',
			},
		});
	}

	if (topLevel === "SOUL.md" || topLevel === "MEMORY.md") {
		const doc = await readTopLevelDocument(topLevel);
		return new Response(doc.content, {
			headers: {
				"Content-Type": "text/markdown; charset=utf-8",
				"Content-Disposition": `attachment; filename="${doc.filename}"`,
			},
		});
	}

	if ((kind === "agents" || kind === "skills" || kind === "workflows") && id) {
		if (format === "json") {
			const doc = await getWorkspaceDocument(kind, id);
			if (!doc) return new Response("Not found", { status: 404 });
			return new Response(serializeDocumentToJson(doc, true), {
				headers: {
					"Content-Type": "application/json; charset=utf-8",
					"Content-Disposition": `attachment; filename="${doc.id}.json"`,
				},
			});
		}

		const exported = await exportWorkspaceMarkdown(kind, id);
		if (!exported) return new Response("Not found", { status: 404 });
		return new Response(exported.content, {
			headers: {
				"Content-Type": "text/markdown; charset=utf-8",
				"Content-Disposition": `attachment; filename="${exported.filename}"`,
			},
		});
	}

	return new Response(
		"Specify ?kind=<agents|skills|workflows>&id=<id>&format=<md|json>, ?topLevel=<SOUL.md|MEMORY.md>, or ?bundle=<md|json>",
		{ status: 400 },
	);
}
