import type { Database } from "../schema";
import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

const DatabaseMigration = {
	up: async (db: Kysely<Database>) => {
		await db.schema
			.createTable("Gallery_Photo")
			.ifNotExists()
			.addColumn("Id", "text", (col) => col.notNull().primaryKey())
			.addColumn("Key", "text", (col) => col.notNull().unique())
			.addColumn("Source", "text", (col) => col.unique())
			.addColumn("ContentType", "text", (col) => col.notNull())
			.addColumn("Size", "integer", (col) => col.notNull())
			.addColumn("Width", "integer", (col) => col.notNull())
			.addColumn("Height", "integer", (col) => col.notNull())
			.addColumn("Alt", "text", (col) => col.notNull())
			.addColumn("Title", "text")
			.addColumn("Description", "text")
			.addColumn("TakenAt", "text")
			.addColumn("UploadedAt", "text", (col) => col.notNull())
			.addColumn("SortAt", "text", (col) => col.notNull())
			.addColumn("Exif", "text")
			.addColumn("Published", "integer", (col) => col.notNull().defaultTo(1))
			.execute();
		// Keyset pagination: newest first, ties broken by Id.
		await db.schema
			.createIndex("Gallery_Photo_Feed")
			.ifNotExists()
			.on("Gallery_Photo")
			.columns(["Published", "SortAt desc", "Id desc"])
			.execute();

		await db.schema
			.createTable("Gallery_Album")
			.ifNotExists()
			.addColumn("Id", "text", (col) => col.notNull().primaryKey())
			.addColumn("Slug", "text", (col) => col.notNull().unique())
			.addColumn("Title", "text", (col) => col.notNull())
			.addColumn("Description", "text")
			.addColumn("CoverPhotoId", "text", (col) =>
				col.references("Gallery_Photo.Id").onDelete("set null"),
			)
			.addColumn("Position", "integer", (col) => col.notNull().defaultTo(0))
			.execute();

		await db.schema
			.createTable("Gallery_PhotoAlbum")
			.ifNotExists()
			.addColumn("PhotoId", "text", (col) =>
				col.notNull().references("Gallery_Photo.Id").onDelete("cascade"),
			)
			.addColumn("AlbumId", "text", (col) =>
				col.notNull().references("Gallery_Album.Id").onDelete("cascade"),
			)
			.addPrimaryKeyConstraint("Gallery_PhotoAlbum_PK", ["PhotoId", "AlbumId"])
			.execute();
		await db.schema
			.createIndex("Gallery_PhotoAlbum_Album")
			.ifNotExists()
			.on("Gallery_PhotoAlbum")
			.column("AlbumId")
			.execute();

		await db.schema
			.createTable("Gallery_Label")
			.ifNotExists()
			.addColumn("Id", "text", (col) => col.notNull().primaryKey())
			.addColumn("Slug", "text", (col) => col.notNull().unique())
			.addColumn("Name", "text", (col) => col.notNull())
			.execute();

		await db.schema
			.createTable("Gallery_PhotoLabel")
			.ifNotExists()
			.addColumn("PhotoId", "text", (col) =>
				col.notNull().references("Gallery_Photo.Id").onDelete("cascade"),
			)
			.addColumn("LabelId", "text", (col) =>
				col.notNull().references("Gallery_Label.Id").onDelete("cascade"),
			)
			.addPrimaryKeyConstraint("Gallery_PhotoLabel_PK", ["PhotoId", "LabelId"])
			.execute();
		await db.schema
			.createIndex("Gallery_PhotoLabel_Label")
			.ifNotExists()
			.on("Gallery_PhotoLabel")
			.column("LabelId")
			.execute();
	},
	down: async (db: Kysely<Database>) => {
		await db.schema.dropTable("Gallery_PhotoLabel").ifExists().execute();
		await db.schema.dropTable("Gallery_Label").ifExists().execute();
		await db.schema.dropTable("Gallery_PhotoAlbum").ifExists().execute();
		await db.schema.dropTable("Gallery_Album").ifExists().execute();
		await db.schema.dropTable("Gallery_Photo").ifExists().execute();
	},
} satisfies Migration;

export default DatabaseMigration;
