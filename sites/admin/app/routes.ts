import type { RouteConfig } from "@react-router/dev/routes";
import { index, route } from "@react-router/dev/routes";

export default [
	index("routes/home.tsx"),
	route("database", "routes/database.tsx"),
	route("db/migrate", "routes/db/migrate.tsx"),
	route("db/rollback", "routes/db/rollback.tsx"),
	route("gallery", "routes/gallery/index.tsx"),
	route("gallery/albums", "routes/gallery/albums.tsx"),
	route("gallery/page", "routes/gallery/page.ts"),
	route("gallery/upload", "routes/gallery/upload.ts"),
	route("gallery/import", "routes/gallery/import.ts"),
	route("gallery/:id", "routes/gallery/photo.tsx"),
	route("photos/*", "routes/photos.ts"),
] satisfies RouteConfig;
