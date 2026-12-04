import type { Route } from "./+types/albums";
import type { Album } from "gallery-ui";
import styles from "./albums.module.css";
import { env } from "cloudflare:workers";
import {
	Alert,
	Button,
	Dialog,
	DialogClose,
	DialogContent,
	DialogFooter,
	DialogTitle,
	DialogTrigger,
	Field,
	Input,
	Textarea,
} from "components";
import { useEffect, useState } from "react";
import { Form, Link, useActionData, useNavigation } from "react-router";
import { AdminPage } from "~/components/admin-page";
import { text } from "~/form";

export function meta() {
	return [{ title: "Albums · Admin" }];
}

export async function loader() {
	return { albums: await env.GALLERY.listAlbums() };
}

/** `intent=save` creates or updates the album with `slug`; `intent=delete` removes it. */
export async function action({ request }: Route.ActionArgs) {
	const form = await request.formData();
	const slug = text(form, "slug");
	try {
		if (form.get("intent") === "delete") {
			await env.GALLERY.deleteAlbum(slug);
		} else {
			await env.GALLERY.saveAlbum({
				slug,
				title: text(form, "title"),
				description: text(form, "description"),
				position: Number(text(form, "position")) || 0,
			});
		}
		return { ok: true, error: null };
	} catch (error) {
		return {
			ok: false,
			error: error instanceof Error ? error.message : "Couldn't save the album.",
		};
	}
}

export default function Albums({ loaderData, actionData }: Route.ComponentProps) {
	const { albums } = loaderData;
	return (
		<AdminPage
			path="~/admin/gallery/albums"
			title="Albums"
			description="Albums group photos on the gallery page. Deleting an album keeps its photos."
			actions={
				<>
					<AlbumDialog trigger="New album" />
					<Button variant="ghost" render={<Link to="/gallery" />}>
						Back to gallery
					</Button>
				</>
			}
		>
			{actionData?.error && (
				<Alert variant="danger" className={styles.alert}>
					{actionData.error}
				</Alert>
			)}
			{albums.length === 0 ? (
				<p className={styles.empty}>No albums yet.</p>
			) : (
				<ul className={styles.grid}>
					{albums.map((album) => (
						<li key={album.slug} className={styles.card}>
							<Link to={`/gallery?album=${album.slug}`} className={styles.cover}>
								{album.coverKey ? (
									<img src={`/${album.coverKey}?size=md`} alt="" loading="lazy" />
								) : (
									<span className={styles.placeholder}>No photos</span>
								)}
							</Link>
							<div className={styles.body}>
								<div>
									<h2 className={styles.title}>{album.title}</h2>
									<p className={styles.meta}>
										{album.photoCount} photo{album.photoCount === 1 ? "" : "s"} · /
										{album.slug}
									</p>
								</div>
								<AlbumDialog trigger="Edit" album={album} />
							</div>
						</li>
					))}
				</ul>
			)}
		</AdminPage>
	);
}

/** Create (no `album`) or edit an album; editing also offers delete. */
function AlbumDialog({ trigger, album }: { trigger: string; album?: Album }) {
	const [open, setOpen] = useState(false);
	const navigation = useNavigation();
	const result = useActionData<typeof action>();
	const busy = navigation.state === "submitting";
	// Close once a save from this dialog succeeds.
	useEffect(() => {
		if (open && navigation.state === "idle" && result?.ok) {
			setOpen(false);
		}
	}, [open, navigation.state, result]);

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<Button variant={album ? "ghost" : "primary"} size={album ? "sm" : "md"} />
				}
			>
				{trigger}
			</DialogTrigger>
			<DialogContent>
				<DialogTitle>{album ? `Edit ${album.title}` : "New album"}</DialogTitle>
				<Form method="post" className={styles.form}>
					{album && <input type="hidden" name="slug" value={album.slug} />}
					<Field label="Title">
						<Input name="title" defaultValue={album?.title} required />
					</Field>
					{!album && (
						<Field
							label="Slug"
							description="In the URL; made from the title if left empty."
						>
							<Input name="slug" />
						</Field>
					)}
					<Field label="Description">
						<Textarea
							name="description"
							defaultValue={album?.description ?? ""}
							rows={3}
						/>
					</Field>
					<Field label="Position" description="Lower numbers come first.">
						<Input name="position" type="number" defaultValue={album?.position ?? 0} />
					</Field>
					<DialogFooter>
						{album && (
							<Button
								type="submit"
								name="intent"
								value="delete"
								variant="danger"
								className={styles.delete}
								onClick={(event) => {
									if (
										!confirm(`Delete "${album.title}"? Its photos stay in the gallery.`)
									) {
										event.preventDefault();
									}
								}}
							>
								Delete
							</Button>
						)}
						<DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
						<Button
							type="submit"
							name="intent"
							value="save"
							variant="primary"
							loading={busy}
						>
							{album ? "Save" : "Create"}
						</Button>
					</DialogFooter>
				</Form>
			</DialogContent>
		</Dialog>
	);
}
