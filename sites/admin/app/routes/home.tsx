import type { Route } from "./+types/home";
import styles from "./home.module.css";
import { env } from "cloudflare:workers";
import { Badge } from "components";
import { Link } from "react-router";
import { AdminPage } from "~/components/admin-page";
import { log } from "~/log.server";

export function meta() {
	return [{ title: "Admin · Connor Bray" }];
}

/** A summary of each section; a section that fails to load shows as unavailable. */
export async function loader() {
	const [gallery, database] = await Promise.all([
		Promise.all([
			env.GALLERY.listPhotos({ limit: 8 }),
			env.GALLERY.listAlbums(),
			env.GALLERY.listLabels(),
		])
			.then(([page, albums, labels]) => ({ page, albums, labels }))
			.catch((error: unknown) => {
				log.error("Couldn't load the gallery summary", { error });
				return null;
			}),
		env.DB.GetMigrationStatus()
			.then((result) => result.data ?? null)
			.catch((error: unknown) => {
				log.error("Couldn't load the migration status", { error });
				return null;
			}),
	]);
	return { gallery, database };
}

const LINKS = [
	{ href: "https://connorbray.net", label: "connorbray.net", hint: "The public site" },
	{
		href: "https://connorbray.net/gallery",
		label: "Public gallery",
		hint: "What visitors see",
	},
	{
		href: "https://identity.connorbray.net",
		label: "Identity",
		hint: "Authentik sign-in and apps",
	},
	{
		href: "https://dash.cloudflare.com",
		label: "Cloudflare",
		hint: "Workers, R2, D1 and logs",
	},
];

export default function Home({ loaderData }: Route.ComponentProps) {
	const { gallery, database } = loaderData;
	const pending =
		database?.migrations.filter((migration) => !migration.appliedAt).length ?? 0;
	const photos = gallery?.page.photos ?? [];

	return (
		<AdminPage
			path="~/admin"
			title="Admin"
			description="Manage the gallery and the database behind connorbray.net."
		>
			<div className={styles.sections}>
				<Link to="/gallery" className={styles.card}>
					<span className={styles.card__label}>Gallery</span>
					<span className={styles.card__value}>
						{gallery
							? `${photos.length}${gallery.page.nextCursor ? "+" : ""} photos`
							: "Unavailable"}
					</span>
					<span className={styles.card__hint}>Upload, edit and import photos</span>
				</Link>
				<Link to="/gallery/albums" className={styles.card}>
					<span className={styles.card__label}>Albums</span>
					<span className={styles.card__value}>
						{gallery
							? `${gallery.albums.length} albums · ${gallery.labels.length} labels`
							: "Unavailable"}
					</span>
					<span className={styles.card__hint}>Group photos for the gallery filters</span>
				</Link>
				<Link to="/database" className={styles.card}>
					<span className={styles.card__label}>Database</span>
					<span className={styles.card__value}>
						{database
							? database.paused
								? "Paused"
								: pending > 0
									? `${pending} pending`
									: "Up to date"
							: "Unavailable"}
					</span>
					<span className={styles.card__hint}>
						{database ? <code>{database.latest}</code> : "Migrations"}
					</span>
				</Link>
			</div>

			{photos.length > 0 && (
				<section className={styles.recent}>
					<div className={styles.recent__header}>
						<h2 className={styles.heading}>Latest photos</h2>
						<Link to="/gallery" className={styles.more}>
							All photos →
						</Link>
					</div>
					<ul className={styles.strip}>
						{photos.map((photo) => (
							<li key={photo.id}>
								<Link
									to={`/gallery/${photo.id}`}
									className={styles.thumb}
									title={photo.title ?? photo.alt}
								>
									<img src={`/${photo.key}?size=sm`} alt={photo.alt} loading="lazy" />
									{!photo.published && (
										<Badge variant="warning" className={styles.hidden}>
											Hidden
										</Badge>
									)}
								</Link>
							</li>
						))}
					</ul>
				</section>
			)}

			<section>
				<h2 className={styles.heading}>Elsewhere</h2>
				<ul className={styles.links}>
					{LINKS.map((link) => (
						<li key={link.href}>
							<a
								href={link.href}
								className={styles.link}
								target="_blank"
								rel="noreferrer"
							>
								<span className={styles.link__label}>{link.label} ↗</span>
								<span className={styles.link__hint}>{link.hint}</span>
							</a>
						</li>
					))}
				</ul>
			</section>
		</AdminPage>
	);
}
