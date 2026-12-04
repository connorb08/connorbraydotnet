import type { ImportResult } from "gallery-ui";
import styles from "./gallery.module.css";
import {
	Alert,
	Button,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogTitle,
	DialogTrigger,
} from "components";
import { useEffect, useState } from "react";
import { useFetcher, useRevalidator } from "react-router";

type ImportResponse = { result?: ImportResult; error?: string };

/** Runs the content-manager import a batch at a time until nothing is left. */
export function ImportDialog() {
	const fetcher = useFetcher<ImportResponse>();
	const [running, setRunning] = useState(false);
	const [total, setTotal] = useState(0);
	const revalidator = useRevalidator();
	const data = fetcher.data;

	useEffect(() => {
		if (fetcher.state !== "idle" || !data || !running) {
			return;
		}
		setTotal((count) => count + (data.result?.imported ?? 0));
		if (data.result && data.result.remaining > 0 && data.result.imported > 0) {
			void fetcher.submit(null, { method: "post", action: "/gallery/import" });
		} else {
			setRunning(false);
			void revalidator.revalidate();
		}
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- runs once per finished request.
	}, [fetcher.state, data]);

	const start = () => {
		setRunning(true);
		setTotal(0);
		void fetcher.submit(null, { method: "post", action: "/gallery/import" });
	};

	return (
		<Dialog>
			<DialogTrigger render={<Button variant="secondary" />}>Import</DialogTrigger>
			<DialogContent>
				<DialogTitle>Import from content-manager</DialogTitle>
				<DialogDescription>
					Copies photos from the old <code>gallery/</code> folder, keeping titles, upload
					times and folders (as albums). Photos already imported are skipped.
				</DialogDescription>
				{data?.error && <Alert variant="danger">{data.error}</Alert>}
				{data?.result && (
					<dl className={styles.stats}>
						<div>
							<dt>Imported now</dt>
							<dd>{total}</dd>
						</div>
						<div>
							<dt>Left</dt>
							<dd>{data.result.remaining}</dd>
						</div>
						<div>
							<dt>Already imported</dt>
							<dd>{data.result.skipped}</dd>
						</div>
					</dl>
				)}
				{data?.result && data.result.failed.length > 0 && (
					<Alert variant="warning" title="Couldn't import">
						{data.result.failed.join(", ")}
					</Alert>
				)}
				<DialogFooter>
					<Button variant="primary" loading={running} onClick={start}>
						{data?.result ? "Import again" : "Import all"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
