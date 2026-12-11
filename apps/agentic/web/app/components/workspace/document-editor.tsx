import type { WorkspaceEditorContext } from "./types";
import {
	Alert,
	Button,
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogTitle,
	DialogTrigger,
	Textarea,
} from "../ui";
import { EntityForm } from "./entity-form";
import {
	parseMarkdownToDocument,
	serializeDocumentToJson,
	serializeDocumentToMarkdown,
	validateWorkspaceDocument,
	type WorkspaceDocument,
} from "@agent-stack/resources";
import { useMemo, useState } from "react";
import { PiCodeBold, PiTrashBold } from "react-icons/pi";
import { Form, useNavigation } from "react-router";

export interface DocumentEditorProps {
	initialDoc: WorkspaceDocument;
	isNew: boolean;
	context: WorkspaceEditorContext;
	onCancelNew?: () => void;
}

export function DocumentEditor({
	initialDoc,
	isNew,
	context,
	onCancelNew,
}: DocumentEditorProps) {
	const nav = useNavigation();
	const busy = nav.state === "submitting";

	const [doc, setDoc] = useState<WorkspaceDocument>(initialDoc);
	const [rawMode, setRawMode] = useState(false);
	const [rawMarkdown, setRawMarkdown] = useState(() =>
		serializeDocumentToMarkdown(initialDoc),
	);
	const [parseError, setParseError] = useState<string | null>(null);

	// Reset local edits when a different document is loaded (adjusting state during
	// render, so the stale document is never painted).
	const [loadedDoc, setLoadedDoc] = useState(initialDoc);
	if (initialDoc !== loadedDoc) {
		setLoadedDoc(initialDoc);
		setDoc(initialDoc);
		setRawMarkdown(serializeDocumentToMarkdown(initialDoc));
		setParseError(null);
		setRawMode(false);
	}

	const validation = useMemo(() => validateWorkspaceDocument(doc), [doc]);

	function handleFormChange(next: WorkspaceDocument) {
		setDoc(next);
		setRawMarkdown(serializeDocumentToMarkdown(next));
		setParseError(null);
	}

	function handleMarkdownChange(nextMd: string) {
		setRawMarkdown(nextMd);
		try {
			const parsed = parseMarkdownToDocument(
				doc.kind,
				doc.filename || `${doc.id || "untitled"}.md`,
				nextMd,
				doc.updatedAt,
			);
			setDoc(parsed);
			setParseError(null);
		} catch (err) {
			setParseError(
				`Markdown error: ${err instanceof Error ? err.message : String(err)}`,
			);
		}
	}

	return (
		<div className="studio-editor">
			<div className="row-between" style={{ marginBottom: 18 }}>
				<div>
					<h2 className="card-title" style={{ fontSize: 17 }}>
						{isNew ? `New ${doc.kind.slice(0, -1)}` : doc.metadata.name || doc.id}
					</h2>
					{doc.metadata.description ? (
						<p className="card-desc">{doc.metadata.description}</p>
					) : null}
				</div>

				<div className="row">
					<Button
						type="button"
						variant={rawMode ? "secondary" : "ghost"}
						size="sm"
						onClick={() => setRawMode((v) => !v)}
					>
						<PiCodeBold size={14} />
						{rawMode ? "Form" : "Raw .md"}
					</Button>

					{!isNew ? (
						<Dialog>
							<DialogTrigger render={<Button type="button" variant="ghost" size="sm" />}>
								<PiTrashBold size={14} />
							</DialogTrigger>
							<DialogContent size="sm">
								<DialogTitle>Delete {doc.metadata.name || doc.id}?</DialogTitle>
								<DialogDescription>
									This permanently removes{" "}
									<code>
										{doc.kind}/{doc.filename}
									</code>
									.
								</DialogDescription>
								<DialogFooter>
									<DialogClose render={<Button type="button" variant="ghost" />}>
										Cancel
									</DialogClose>
									<Form method="post">
										<input type="hidden" name="intent" value="delete-document" />
										<input type="hidden" name="kind" value={doc.kind} />
										<input type="hidden" name="id" value={doc.id} />
										<Button type="submit" variant="danger">
											Delete
										</Button>
									</Form>
								</DialogFooter>
							</DialogContent>
						</Dialog>
					) : onCancelNew ? (
						<Button type="button" variant="ghost" size="sm" onClick={onCancelNew}>
							Cancel
						</Button>
					) : null}
				</div>
			</div>

			{parseError ? (
				<Alert variant="danger" title="Syntax Error" className="status-alert">
					{parseError}
				</Alert>
			) : null}

			{validation.issues.length > 0 ? (
				<Alert
					variant={validation.valid ? "warning" : "danger"}
					title={validation.valid ? "Warnings" : "Fix before saving"}
					className="status-alert"
				>
					<ul style={{ margin: "4px 0 0 18px", padding: 0 }}>
						{validation.issues.map((issue, idx) => (
							<li key={idx}>
								<code>{issue.field}</code>: {issue.message}
							</li>
						))}
					</ul>
				</Alert>
			) : null}

			{rawMode ? (
				<Textarea
					rows={20}
					className="mono-textarea"
					value={rawMarkdown}
					onChange={(e) => handleMarkdownChange(e.target.value)}
				/>
			) : (
				<EntityForm
					doc={doc}
					isNew={isNew}
					context={context}
					onChange={handleFormChange}
				/>
			)}

			<Form method="post" className="row-between editor-section">
				<input type="hidden" name="intent" value="save-document" />
				<input type="hidden" name="kind" value={doc.kind} />
				<input
					type="hidden"
					name="documentJson"
					value={serializeDocumentToJson(doc, false)}
				/>

				<span className="muted">
					<code>
						{doc.kind}/{doc.filename || "<name>.md"}
					</code>
				</span>

				<Button
					type="submit"
					variant="primary"
					loading={busy}
					disabled={Boolean(parseError) || !validation.valid}
				>
					{isNew ? "Create" : "Save changes"}
				</Button>
			</Form>
		</div>
	);
}
