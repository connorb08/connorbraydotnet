import type { Album } from "gallery-ui";
import styles from "./gallery.module.css";
import {
	Button,
	Checkbox,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogTitle,
	Field,
	Input,
	Switch,
} from "components";
import { useRef, useState } from "react";
import { useRevalidator } from "react-router";
import { text } from "~/form";

type UploadStatus = {
	name: string;
	state: "waiting" | "uploading" | "done" | "error";
	detail?: string;
};

const MARK: Record<UploadStatus["state"], string> = {
	waiting: "·",
	uploading: "…",
	done: "✓",
	error: "✗",
};

/** Uploads the chosen files one at a time, each with the same albums, labels and visibility. */
export function UploadDialog({ albums }: { albums: readonly Album[] }) {
	const [open, setOpen] = useState(false);
	const [files, setFiles] = useState<File[]>([]);
	const [statuses, setStatuses] = useState<UploadStatus[]>([]);
	const [busy, setBusy] = useState(false);
	const [dragging, setDragging] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	const revalidator = useRevalidator();

	const choose = (list: FileList | null) => {
		setFiles([...(list ?? [])].filter((file) => file.type.startsWith("image/")));
		setStatuses([]);
	};

	const upload = async (form: FormData) => {
		const chosenAlbums = form.getAll("albums").map(String).join(",");
		const labels = text(form, "labels");
		const published = form.get("published") === "on" ? "true" : "false";
		setBusy(true);
		setStatuses(files.map((file) => ({ name: file.name, state: "waiting" })));
		for (const [index, file] of files.entries()) {
			const update = (status: Partial<UploadStatus>) =>
				setStatuses((current) =>
					current.map((entry, position) =>
						position === index ? { ...entry, ...status } : entry,
					),
				);
			update({ state: "uploading" });
			const body = new FormData();
			body.set("file", file);
			body.set("albums", chosenAlbums);
			body.set("labels", labels);
			body.set("published", published);
			try {
				// oxlint-disable-next-line no-await-in-loop -- one at a time keeps each request small.
				const response = await fetch("/gallery/upload", { method: "POST", body });
				// oxlint-disable-next-line no-await-in-loop
				const result = await response.json<{ id?: string; error?: string }>();
				update(
					response.ok ? { state: "done" } : { state: "error", detail: result.error },
				);
			} catch {
				update({ state: "error", detail: "Network error." });
			}
		}
		setBusy(false);
		setFiles([]);
		void revalidator.revalidate();
	};

	return (
		<Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
			<Button variant="primary" onClick={() => setOpen(true)}>
				Upload
			</Button>
			<DialogContent size="lg">
				<DialogTitle>Upload photos</DialogTitle>
				<DialogDescription>
					Camera settings are read from each file. Location is never kept.
				</DialogDescription>
				<form
					className={styles.form}
					onSubmit={(event) => {
						event.preventDefault();
						void upload(new FormData(event.currentTarget));
					}}
				>
					<button
						type="button"
						className={styles.drop}
						data-dragging={dragging ? "" : undefined}
						onClick={() => input.current?.click()}
						onDragOver={(event) => {
							event.preventDefault();
							setDragging(true);
						}}
						onDragLeave={() => setDragging(false)}
						onDrop={(event) => {
							event.preventDefault();
							setDragging(false);
							choose(event.dataTransfer.files);
						}}
						disabled={busy}
					>
						{files.length > 0
							? `${files.length} photo${files.length === 1 ? "" : "s"} ready`
							: "Drop photos here, or click to choose"}
					</button>
					<input
						ref={input}
						type="file"
						accept="image/*"
						multiple
						hidden
						onChange={(event) => choose(event.currentTarget.files)}
					/>

					{albums.length > 0 && (
						<fieldset className={styles.choices}>
							<legend className={styles.legend}>Albums</legend>
							{albums.map((album) => (
								<Checkbox key={album.slug} name="albums" value={album.slug}>
									{album.title}
								</Checkbox>
							))}
						</fieldset>
					)}
					<Field label="Labels" description="Comma-separated, e.g. Heron, Wading birds">
						<Input name="labels" />
					</Field>
					<Switch name="published" defaultChecked>
						Published
					</Switch>

					{statuses.length > 0 && (
						<ul className={styles.progress} aria-live="polite">
							{statuses.map((status, index) => (
								<li key={`${status.name}-${index}`} data-state={status.state}>
									<span className={styles.mark}>{MARK[status.state]}</span> {status.name}
									{status.detail ? `: ${status.detail}` : ""}
								</li>
							))}
						</ul>
					)}

					<DialogFooter>
						<Button
							type="button"
							variant="ghost"
							disabled={busy}
							onClick={() => setOpen(false)}
						>
							Close
						</Button>
						<Button
							type="submit"
							variant="primary"
							loading={busy}
							disabled={files.length === 0}
						>
							Upload {files.length > 0 ? files.length : ""}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
