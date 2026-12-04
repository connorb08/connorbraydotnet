import type { Route } from "./+types/photo";
import styles from "./photo.module.css";
import { env } from "cloudflare:workers";
import {
	Alert,
	Badge,
	Button,
	Checkbox,
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogTitle,
	DialogTrigger,
	Field,
	Input,
	Switch,
	Textarea,
} from "components";
import { exifRows } from "gallery-ui/exif";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { AdminPage } from "~/components/admin-page";
import { list, text } from "~/form";

export function meta({ loaderData }: Route.MetaArgs) {
	return [
		{ title: `${loaderData?.photo.title ?? loaderData?.photo.alt ?? "Photo"} · Admin` },
	];
}

export async function loader({ params }: Route.LoaderArgs) {
	const [photo, albums, labels] = await Promise.all([
		env.GALLERY.getPhoto(params.id),
		env.GALLERY.listAlbums(),
		env.GALLERY.listLabels(),
	]);
	if (!photo) {
		throw data("Photo not found", { status: 404 });
	}
	return { photo, albums, labels };
}

export async function action({ request, params }: Route.ActionArgs) {
	const form = await request.formData();
	if (form.get("intent") === "delete") {
		await env.GALLERY.deletePhoto(params.id);
		return redirect("/gallery");
	}
	try {
		await env.GALLERY.updatePhoto(params.id, {
			title: text(form, "title"),
			alt: text(form, "alt"),
			description: text(form, "description"),
			published: form.get("published") === "on",
			albums: form.getAll("albums").map(String),
			labels: list(form, "labels"),
		});
		return { saved: true, error: null };
	} catch (error) {
		return {
			saved: false,
			error: error instanceof Error ? error.message : "Couldn't save.",
		};
	}
}

export default function PhotoAdmin({ loaderData, actionData }: Route.ComponentProps) {
	const { photo, albums, labels } = loaderData;
	const saving = useNavigation().state === "submitting";
	const labelNames = photo.labels.map(
		(slug) => labels.find((label) => label.slug === slug)?.name ?? slug,
	);
	const rows = photo.exif ? exifRows(photo.exif) : [];

	return (
		<AdminPage
			wide
			path="~/admin/gallery/photo"
			title={photo.title ?? photo.alt}
			description={
				<>
					{photo.width}×{photo.height} · uploaded{" "}
					{new Date(photo.uploadedAt).toLocaleDateString()}
					{!photo.published && (
						<>
							{" "}
							<Badge variant="warning">Hidden</Badge>
						</>
					)}
				</>
			}
			actions={
				<Button variant="ghost" render={<Link to="/gallery" />}>
					Back to gallery
				</Button>
			}
		>
			<div className={styles.layout}>
				<figure className={styles.stage}>
					<img
						src={`/${photo.key}?size=xl`}
						alt={photo.alt}
						width={photo.width}
						height={photo.height}
						className={styles.image}
					/>
				</figure>

				<div className={styles.panel}>
					<Form method="post" className={styles.form}>
						<Field label="Title">
							<Input name="title" defaultValue={photo.title ?? ""} />
						</Field>
						<Field label="Alt text" description="Describes the photo for screen readers.">
							<Input name="alt" defaultValue={photo.alt} required />
						</Field>
						<Field label="Description">
							<Textarea
								name="description"
								defaultValue={photo.description ?? ""}
								rows={4}
							/>
						</Field>
						<Field label="Labels" description="Comma-separated.">
							<Input name="labels" defaultValue={labelNames.join(", ")} />
						</Field>
						{albums.length > 0 && (
							<fieldset className={styles.choices}>
								<legend className={styles.legend}>Albums</legend>
								{albums.map((album) => (
									<Checkbox
										key={album.slug}
										name="albums"
										value={album.slug}
										defaultChecked={photo.albums.includes(album.slug)}
									>
										{album.title}
									</Checkbox>
								))}
							</fieldset>
						)}
						<Switch name="published" defaultChecked={photo.published}>
							Published
						</Switch>
						{actionData?.error && <Alert variant="danger">{actionData.error}</Alert>}
						<div className={styles.actions}>
							<Button type="submit" variant="primary" loading={saving}>
								Save
							</Button>
							{actionData?.saved && !saving && (
								<span className={styles.saved}>Saved</span>
							)}
						</div>
					</Form>

					{rows.length > 0 && (
						<section className={styles.exif} aria-label="Camera settings">
							<h2 className={styles.heading}>Camera</h2>
							<dl>
								{rows.map((row) => (
									<div key={row.label} className={styles.row}>
										<dt>{row.label}</dt>
										<dd>{row.value}</dd>
									</div>
								))}
							</dl>
						</section>
					)}

					<Dialog>
						<DialogTrigger render={<Button variant="danger" className={styles.delete} />}>
							Delete photo
						</DialogTrigger>
						<DialogContent size="sm">
							<DialogTitle>Delete this photo?</DialogTitle>
							<DialogDescription>
								The file is removed too. This can't be undone.
							</DialogDescription>
							<Form method="post">
								<input type="hidden" name="intent" value="delete" />
								<DialogFooter>
									<DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
									<Button type="submit" variant="danger">
										Delete
									</Button>
								</DialogFooter>
							</Form>
						</DialogContent>
					</Dialog>
				</div>
			</div>
		</AdminPage>
	);
}
