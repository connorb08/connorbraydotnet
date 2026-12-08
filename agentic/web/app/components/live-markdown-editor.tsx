import {
	defaultKeymap,
	history,
	historyKeymap,
	isolateHistory,
} from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import {
	Annotation,
	Compartment,
	EditorState,
	type Extension,
	type Range,
} from "@codemirror/state";
import {
	Decoration,
	type DecorationSet,
	drawSelection,
	dropCursor,
	EditorView,
	keymap,
	placeholder as cmPlaceholder,
	ViewPlugin,
	type ViewUpdate,
} from "@codemirror/view";
import { GFM } from "@lezer/markdown";
import {
	checkUpdateAction,
	codeBlockField,
	collapseOnSelectionFacet,
	editorTheme,
	imageField,
	linkPlugin,
	livePreviewPlugin,
	markdownStylePlugin,
	mouseSelectingField,
	setMouseSelecting,
	shouldShowSource,
	tableField,
} from "codemirror-live-markdown";
import { useEffect, useRef, useState } from "react";
import "./live-markdown-editor.css";

export interface LiveMarkdownEditorProps {
	value: string;
	onChange?: (next: string) => void;
	name?: string;
	placeholder?: string;
	minHeight?: number;
	readOnly?: boolean;
	className?: string;
}

type EditorMode = "live" | "source";

const externalSyncAnnotation = Annotation.define<boolean>();

const BLOCK_WIDGET_NODES = new Set(["Table", "Image", "FencedCode"]);

/**
 * Companion structure plugin that decorates blockquotes, list markers, GFM task
 * checkboxes, horizontal rules, URLs, and source-mode fenced code / table blocks
 * while avoiding ranges replaced by live block widgets.
 */
function buildMarkdownStructureDecorations(view: EditorView): DecorationSet {
	const decorations: Array<Range<Decoration>> = [];
	const { state } = view;
	const isLiveMode = state.facet(collapseOnSelectionFacet);
	const isDragging = state.field(mouseSelectingField, false);

	const activeBlockWidgetRanges: Array<{ from: number; to: number }> = [];
	if (isLiveMode && !isDragging) {
		for (const { from, to } of view.visibleRanges) {
			syntaxTree(state).iterate({
				from,
				to,
				enter: (node) => {
					if (!BLOCK_WIDGET_NODES.has(node.name)) return;
					if (node.name === "FencedCode") {
						const codeInfo = node.node.getChild("CodeInfo");
						const lang = codeInfo
							? state.doc.sliceString(codeInfo.from, codeInfo.to).trim()
							: "";
						if (lang === "math") return;
					}
					if (!shouldShowSource(state, node.from, node.to)) {
						activeBlockWidgetRanges.push({ from: node.from, to: node.to });
					}
				},
			});
		}
	}

	const overlapsActiveBlockWidget = (rangeFrom: number, rangeTo: number): boolean =>
		activeBlockWidgetRanges.some((r) => rangeFrom <= r.to && rangeTo >= r.from);

	const decoratedLineClasses = new Set<string>();
	const addLineClass = (lineFrom: number, lineTo: number, cls: string) => {
		if (overlapsActiveBlockWidget(lineFrom, lineTo)) return;
		const key = `${lineFrom}:${cls}`;
		if (decoratedLineClasses.has(key)) return;
		decoratedLineClasses.add(key);
		decorations.push(Decoration.line({ class: cls }).range(lineFrom));
	};

	for (const { from, to } of view.visibleRanges) {
		syntaxTree(state).iterate({
			from,
			to,
			enter: (node) => {
				switch (node.name) {
					case "Blockquote": {
						let pos = Math.max(node.from, from);
						const end = Math.min(node.to, to);
						while (pos <= end) {
							const line = state.doc.lineAt(pos);
							addLineClass(line.from, line.to, "cm-blockquote-line");
							if (line.to >= state.doc.length) break;
							pos = line.to + 1;
						}
						break;
					}
					case "QuoteMark": {
						if (node.from < node.to && !overlapsActiveBlockWidget(node.from, node.to)) {
							decorations.push(
								Decoration.mark({ class: "cm-quote-mark" }).range(node.from, node.to),
							);
						}
						break;
					}
					case "ListMark": {
						if (node.from < node.to && !overlapsActiveBlockWidget(node.from, node.to)) {
							const markText = state.doc.sliceString(node.from, node.to).trim();
							const isOrdered = /^\d+[.)]$/.test(markText);
							const line = state.doc.lineAt(node.from);
							addLineClass(
								line.from,
								line.to,
								isOrdered
									? "cm-list-line cm-ordered-list-line"
									: "cm-list-line cm-bullet-list-line",
							);
							decorations.push(
								Decoration.mark({
									class: isOrdered
										? "cm-list-mark cm-list-mark-ordered"
										: "cm-list-mark cm-list-mark-bullet",
								}).range(node.from, node.to),
							);
						}
						break;
					}
					case "TaskMarker": {
						if (node.from < node.to && !overlapsActiveBlockWidget(node.from, node.to)) {
							const raw = state.doc.sliceString(node.from, node.to);
							const checked = /\[[xX]\]/.test(raw);
							decorations.push(
								Decoration.mark({
									class: checked ? "cm-task-marker cm-task-checked" : "cm-task-marker",
								}).range(node.from, node.to),
							);
						}
						break;
					}
					case "HorizontalRule": {
						const line = state.doc.lineAt(node.from);
						addLineClass(line.from, line.to, "cm-hr-line");
						if (node.from < node.to && !overlapsActiveBlockWidget(node.from, node.to)) {
							decorations.push(
								Decoration.mark({ class: "cm-hr-mark" }).range(node.from, node.to),
							);
						}
						break;
					}
					case "URL": {
						if (node.from < node.to && !overlapsActiveBlockWidget(node.from, node.to)) {
							decorations.push(
								Decoration.mark({ class: "cm-url" }).range(node.from, node.to),
							);
						}
						break;
					}
					case "CodeInfo": {
						if (node.from < node.to && !overlapsActiveBlockWidget(node.from, node.to)) {
							decorations.push(
								Decoration.mark({ class: "cm-code-info" }).range(node.from, node.to),
							);
						}
						break;
					}
					case "FencedCode":
					case "CodeBlock": {
						if (!isLiveMode || node.name === "CodeBlock") {
							let pos = Math.max(node.from, from);
							const end = Math.min(node.to, to);
							while (pos <= end) {
								const line = state.doc.lineAt(pos);
								addLineClass(line.from, line.to, "cm-codeblock-source");
								if (line.to >= state.doc.length) break;
								pos = line.to + 1;
							}
						}
						break;
					}
					case "Table": {
						if (!isLiveMode) {
							let pos = Math.max(node.from, from);
							const end = Math.min(node.to, to);
							while (pos <= end) {
								const line = state.doc.lineAt(pos);
								addLineClass(line.from, line.to, "cm-table-source");
								if (line.to >= state.doc.length) break;
								pos = line.to + 1;
							}
						}
						break;
					}
				}
			},
		});
	}

	return Decoration.set(decorations, true);
}

const markdownStructurePlugin = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;

		constructor(view: EditorView) {
			this.decorations = buildMarkdownStructureDecorations(view);
		}

		update(update: ViewUpdate) {
			if (checkUpdateAction(update) === "rebuild") {
				this.decorations = buildMarkdownStructureDecorations(update.view);
			}
		}
	},
	{
		decorations: (plugin) => plugin.decorations,
	},
);

function buildLiveModeExtensions(enabled: boolean): Extension {
	if (!enabled) {
		return [];
	}
	return [
		collapseOnSelectionFacet.of(true),
		livePreviewPlugin,
		tableField,
		codeBlockField({ copyButton: true }),
		linkPlugin({ openInNewTab: true }),
		imageField(),
	];
}

function buildReadOnlyExtensions(isReadOnly: boolean): Extension {
	return [EditorState.readOnly.of(isReadOnly), EditorView.editable.of(!isReadOnly)];
}

function buildPlaceholderExtension(text?: string): Extension {
	return text ? cmPlaceholder(text) : [];
}

export function LiveMarkdownEditor({
	value,
	onChange,
	name,
	placeholder,
	minHeight = 160,
	readOnly = false,
	className,
}: LiveMarkdownEditorProps) {
	const normalizedValue = value ?? "";
	const isReadOnly = readOnly;

	const [mode, setMode] = useState<EditorMode>("live");
	const [internalValue, setInternalValue] = useState<string>(normalizedValue);

	const mountRef = useRef<HTMLDivElement | null>(null);
	const viewRef = useRef<EditorView | null>(null);
	const compartmentsRef = useRef<{
		liveMode: Compartment;
		readOnly: Compartment;
		placeholder: Compartment;
	} | null>(null);

	// Latest onChange for the CodeMirror update listener (created once, below). Synced in
	// an effect, not during render; the listener only fires after commit.
	const onChangeRef = useRef(onChange);
	useEffect(() => {
		onChangeRef.current = onChange;
	}, [onChange]);

	const latestValueRef = useRef(normalizedValue);
	const latestModeRef = useRef<EditorMode>(mode);
	const latestReadOnlyRef = useRef(isReadOnly);
	const latestPlaceholderRef = useRef(placeholder);

	// Instantiate CodeMirror 6 EditorView strictly on the client inside useEffect (SSR-safe)
	useEffect(() => {
		const container = mountRef.current;
		if (!container) return undefined;

		const liveModeComp = new Compartment();
		const readOnlyComp = new Compartment();
		const placeholderComp = new Compartment();
		compartmentsRef.current = {
			liveMode: liveModeComp,
			readOnly: readOnlyComp,
			placeholder: placeholderComp,
		};

		const state = EditorState.create({
			doc: latestValueRef.current,
			extensions: [
				markdown({
					base: markdownLanguage,
					extensions: GFM,
				}),
				history(),
				drawSelection(),
				dropCursor(),
				EditorView.lineWrapping,
				keymap.of([...defaultKeymap, ...historyKeymap]),
				mouseSelectingField,
				editorTheme,
				markdownStylePlugin,
				liveModeComp.of(buildLiveModeExtensions(latestModeRef.current === "live")),
				markdownStructurePlugin,
				placeholderComp.of(buildPlaceholderExtension(latestPlaceholderRef.current)),
				readOnlyComp.of(buildReadOnlyExtensions(latestReadOnlyRef.current)),
				EditorView.updateListener.of((update) => {
					if (!update.docChanged) return;
					const nextDoc = update.state.doc.toString();
					latestValueRef.current = nextDoc;
					setInternalValue(nextDoc);

					const isExternalSync = update.transactions.some((tr) =>
						Boolean(tr.annotation(externalSyncAnnotation)),
					);
					if (!isExternalSync) {
						onChangeRef.current?.(nextDoc);
					}
				}),
			],
		});

		const view = new EditorView({
			state,
			parent: container,
		});
		viewRef.current = view;

		let disposed = false;
		let isMouseDownInEditor = false;
		let rafId: number | null = null;

		const handleMouseDown = () => {
			if (disposed) return;
			isMouseDownInEditor = true;
			view.dispatch({ effects: setMouseSelecting.of(true) });
		};

		const handleMouseUp = () => {
			if (!isMouseDownInEditor || disposed) return;
			isMouseDownInEditor = false;
			if (rafId !== null) {
				cancelAnimationFrame(rafId);
			}
			rafId = requestAnimationFrame(() => {
				rafId = null;
				if (!disposed) {
					view.dispatch({ effects: setMouseSelecting.of(false) });
				}
			});
		};

		view.contentDOM.addEventListener("mousedown", handleMouseDown);
		window.addEventListener("mouseup", handleMouseUp);

		return () => {
			disposed = true;
			if (rafId !== null) {
				cancelAnimationFrame(rafId);
				rafId = null;
			}
			view.contentDOM.removeEventListener("mousedown", handleMouseDown);
			window.removeEventListener("mouseup", handleMouseUp);
			viewRef.current = null;
			compartmentsRef.current = null;
			view.destroy();
		};
	}, []);

	// Controlled external value sync without cursor jumps or recreating EditorView
	useEffect(() => {
		latestValueRef.current = normalizedValue;
		const view = viewRef.current;

		if (!view) {
			setInternalValue((prev) => (prev === normalizedValue ? prev : normalizedValue));
			return;
		}

		const currentDoc = view.state.doc.toString();
		if (normalizedValue !== currentDoc) {
			setInternalValue(normalizedValue);
			view.dispatch({
				changes: {
					from: 0,
					to: currentDoc.length,
					insert: normalizedValue,
				},
				annotations: [externalSyncAnnotation.of(true), isolateHistory.of("full")],
			});
		} else {
			setInternalValue((prev) => (prev === normalizedValue ? prev : normalizedValue));
		}
	}, [normalizedValue]);

	// Toggle Live Preview vs raw Markdown Source via Compartment
	useEffect(() => {
		latestModeRef.current = mode;
		const view = viewRef.current;
		const compartments = compartmentsRef.current;
		if (!view || !compartments) return;

		view.dispatch({
			effects: compartments.liveMode.reconfigure(
				buildLiveModeExtensions(mode === "live"),
			),
		});
	}, [mode]);

	// Dynamic readOnly sync via Compartment
	useEffect(() => {
		latestReadOnlyRef.current = isReadOnly;
		const view = viewRef.current;
		const compartments = compartmentsRef.current;
		if (!view || !compartments) return;

		view.dispatch({
			effects: compartments.readOnly.reconfigure(buildReadOnlyExtensions(isReadOnly)),
		});
	}, [isReadOnly]);

	// Dynamic placeholder sync via Compartment
	useEffect(() => {
		latestPlaceholderRef.current = placeholder;
		const view = viewRef.current;
		const compartments = compartmentsRef.current;
		if (!view || !compartments) return;

		view.dispatch({
			effects: compartments.placeholder.reconfigure(
				buildPlaceholderExtension(placeholder),
			),
		});
	}, [placeholder]);

	const resolvedMinHeight = `${minHeight}px`;
	const rootClassName = className ? `lme-root ${className}` : "lme-root";

	return (
		<div
			className={rootClassName}
			data-mode={mode}
			data-readonly={isReadOnly ? "true" : "false"}
			style={{ minHeight: resolvedMinHeight }}
		>
			{name ? <input type="hidden" name={name} value={internalValue} /> : null}

			<div className="lme-toolbar">
				<button
					type="button"
					className="lme-mode-toggle"
					aria-label={
						mode === "live"
							? "Switch to raw Markdown source view"
							: "Switch to Live Markdown preview"
					}
					title={
						mode === "live"
							? "Live preview enabled — click for raw Markdown source"
							: "Raw Markdown source — click for Live preview"
					}
					onMouseDown={(event) => {
						// Preserve editor focus & selection when toggling view mode
						event.preventDefault();
					}}
					onClick={() => setMode((prev) => (prev === "live" ? "source" : "live"))}
				>
					<span
						className="lme-mode-option"
						data-active={mode === "live" ? "true" : "false"}
					>
						Live
					</span>
					<span
						className="lme-mode-option"
						data-active={mode === "source" ? "true" : "false"}
					>
						Source
					</span>
				</button>
			</div>

			<div
				ref={mountRef}
				className="lme-mount"
				style={{ minHeight: resolvedMinHeight }}
			/>
		</div>
	);
}

export default LiveMarkdownEditor;
