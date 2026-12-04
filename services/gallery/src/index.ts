import type {
	Album,
	AlbumInput,
	ImportResult,
	Label,
	Photo,
	PhotoInput,
	PhotoPage,
	PhotoQuery,
	UploadFile,
} from "gallery-ui/types";
import { ready } from "./db";
import { http } from "./http";
import { importLegacy } from "./import";
import { getPhoto, listAlbums, listLabels, listPhotos } from "./read";
import { createPhoto, deleteAlbum, deletePhoto, saveAlbum, updatePhoto } from "./write";
import { WorkerEntrypoint } from "cloudflare:workers";

const published = { includeUnpublished: false };
const everything = { includeUnpublished: true };

/** Read-only access to published photos: what the main site binds. */
export class PublicGallery extends WorkerEntrypoint<CloudflareBindings> {
	override fetch(request: Request): Response | Promise<Response> {
		return http.fetch(request, this.env, this.ctx);
	}

	listPhotos(query: PhotoQuery = {}): Promise<PhotoPage> {
		return ready(this.env).then((db) => listPhotos(db, query, published));
	}

	getPhoto(id: string): Promise<Photo | null> {
		return ready(this.env).then((db) => getPhoto(db, id, published));
	}

	listAlbums(): Promise<Album[]> {
		return ready(this.env).then((db) => listAlbums(db, published));
	}

	listLabels(): Promise<Label[]> {
		return ready(this.env).then((db) => listLabels(db, published));
	}
}

/**
 * Everything, unpublished photos included, plus writes. Only the admin site (behind
 * Cloudflare Access) binds this entrypoint.
 */
export class AdminGallery extends WorkerEntrypoint<CloudflareBindings> {
	override fetch(request: Request): Response | Promise<Response> {
		return http.fetch(request, this.env, this.ctx);
	}

	listPhotos(query: PhotoQuery = {}): Promise<PhotoPage> {
		return ready(this.env).then((db) => listPhotos(db, query, everything));
	}

	getPhoto(id: string): Promise<Photo | null> {
		return ready(this.env).then((db) => getPhoto(db, id, everything));
	}

	listAlbums(): Promise<Album[]> {
		return ready(this.env).then((db) => listAlbums(db, everything));
	}

	listLabels(): Promise<Label[]> {
		return ready(this.env).then((db) => listLabels(db, everything));
	}

	uploadPhoto(file: UploadFile, input: PhotoInput = {}): Promise<Photo> {
		return ready(this.env).then((db) => createPhoto(this.env, db, file, input));
	}

	updatePhoto(id: string, input: PhotoInput): Promise<Photo> {
		return ready(this.env).then((db) => updatePhoto(this.env, db, id, input));
	}

	deletePhoto(id: string): Promise<void> {
		return ready(this.env).then((db) => deletePhoto(this.env, db, id));
	}

	saveAlbum(input: AlbumInput): Promise<void> {
		return ready(this.env).then((db) => saveAlbum(db, input));
	}

	deleteAlbum(slug: string): Promise<void> {
		return ready(this.env).then((db) => deleteAlbum(db, slug));
	}

	/** Copies the next few photos from content-manager's `gallery/` folder. */
	importLegacy(): Promise<ImportResult> {
		return ready(this.env).then((db) => importLegacy(this.env, db));
	}
}

/** Default entrypoint: same as the public one. */
export default PublicGallery;
