import type { Route } from "./+types/database";
import styles from "./database.module.css";
import { env } from "cloudflare:workers";
import {
	Alert,
	Badge,
	Button,
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogTitle,
	DialogTrigger,
} from "components";
import { useEffect, useState } from "react";
import { useFetcher, useRevalidator } from "react-router";
import { AdminPage } from "~/components/admin-page";

export function meta() {
	return [{ title: "Database · Admin" }];
}

export async function loader() {
	const status = await env.DB.GetMigrationStatus();
	return { status: status.data ?? null, error: status.error ?? null };
}

type ActionResult = { error: boolean; message: string };

export default function Database({ loaderData }: Route.ComponentProps) {
	const { status, error } = loaderData;
	const migrate = useFetcher<ActionResult>();
	const rollback = useFetcher<ActionResult>();
	const revalidator = useRevalidator();
	const [confirming, setConfirming] = useState(false);
	const result = migrate.data ?? rollback.data;
	const busy = migrate.state !== "idle" || rollback.state !== "idle";

	// Refresh the list after either action finishes.
	useEffect(() => {
		if (!busy && result) {
			void revalidator.revalidate();
		}
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- once per finished action.
	}, [busy, result]);

	const pending =
		status?.migrations.filter((migration) => !migration.appliedAt).length ?? 0;
	const applied = status?.migrations.filter((migration) => migration.appliedAt) ?? [];
	const last = applied.at(-1);

	return (
		<AdminPage
			path="~/admin/database"
			title="Database"
			description="D1 migrations run automatically the first time a deploy needs them. Run or roll them back here."
			actions={
				<>
					<Button
						variant="primary"
						loading={migrate.state !== "idle"}
						disabled={busy}
						onClick={() =>
							void migrate.submit(null, { method: "post", action: "/db/migrate" })
						}
					>
						Run migrations
					</Button>
					<Dialog open={confirming} onOpenChange={setConfirming}>
						<DialogTrigger render={<Button variant="danger" disabled={busy || !last} />}>
							Roll back last
						</DialogTrigger>
						<DialogContent size="sm">
							<DialogTitle>Roll back {last?.name}?</DialogTitle>
							<DialogDescription>
								Runs its <code>down</code> step, which can drop tables and their data.
								Automatic migration then pauses until you run migrations again.
							</DialogDescription>
							<DialogFooter>
								<DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
								<Button
									variant="danger"
									onClick={() => {
										setConfirming(false);
										void rollback.submit(null, {
											method: "post",
											action: "/db/rollback",
										});
									}}
								>
									Roll back
								</Button>
							</DialogFooter>
						</DialogContent>
					</Dialog>
				</>
			}
		>
			<div className={styles.stack}>
				{error && <Alert variant="danger">{error}</Alert>}
				{result && !busy && (
					<Alert variant={result.error ? "danger" : "success"}>{result.message}</Alert>
				)}
				{status?.paused && (
					<Alert variant="warning" title="Automatic migration is paused">
						A rollback paused it so the migration isn't re-applied. Run migrations to
						resume.
					</Alert>
				)}

				{status && (
					<>
						<dl className={styles.stats}>
							<div>
								<dt>Applied</dt>
								<dd>{applied.length}</dd>
							</div>
							<div>
								<dt>Pending</dt>
								<dd>{pending}</dd>
							</div>
							<div>
								<dt>Automatic</dt>
								<dd>{status.paused ? "Paused" : "On"}</dd>
							</div>
						</dl>

						<section className={styles.panel} aria-label="Migrations">
							<ul className={styles.list}>
								{status.migrations.map((migration) => (
									<li key={migration.name} className={styles.row}>
										<code className={styles.name}>{migration.name}</code>
										<span className={styles.when}>
											{migration.appliedAt
												? new Date(migration.appliedAt).toLocaleString()
												: "Not applied"}
										</span>
										<Badge variant={migration.appliedAt ? "success" : "warning"}>
											{migration.appliedAt ? "Applied" : "Pending"}
										</Badge>
									</li>
								))}
							</ul>
						</section>
					</>
				)}
			</div>
		</AdminPage>
	);
}
