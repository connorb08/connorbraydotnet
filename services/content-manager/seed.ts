import { $ } from "bun";
import { consoleSink, createLogger } from "clog";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import process from "node:process";

const log = createLogger({
	level: process.env.DEBUG ? "Debug" : "Information",
	sinks: [consoleSink({ format: "text" })],
});

//#region setup
const IS_PROD = process.env.NODE_ENV === "production";
// Matches `r2_buckets` in wrangler.json.
const BUCKET_NAME = IS_PROD ? ("content" as const) : ("content-preview" as const);
const currentDirectory = import.meta.dir;
const seedDirectory = join(currentDirectory, "seed");
const persistDirectory = join(currentDirectory, "../../", ".wrangler", "state");
log.debug("Wrangler state directory", { persistDirectory });
//#endregion

//#region seeding
log.info("Seeding content manager…");

const filePaths = await readdir(seedDirectory, {
	recursive: true,
	withFileTypes: true,
});

const seedFiles = filePaths
	.filter((file) => file.isFile())
	.map((file) => {
		const relativePath = file.parentPath.replace(`${seedDirectory}/`, "");
		return join(relativePath, file.name);
	});

const result = await Promise.allSettled(
	Array.from(seedFiles).map(async (file) => {
		const sourcePath = resolve(seedDirectory, file);
		const destinationPath = `${BUCKET_NAME}/${file}`;
		const fileObject = Bun.file(file);
		const contentType = fileObject.type;
		try {
			const target = IS_PROD ? "--remote" : "--local";
			log.info("Uploading", { destination: destinationPath, contentType, target });
			// Each interpolation is passed as its own argument; a single command string would not be.
			await $`wrangler r2 object put ${destinationPath} -f ${sourcePath} --content-type ${contentType} --persist-to ${persistDirectory} ${target}`.quiet();
			return file;
		} catch {
			return Promise.reject(file);
		}
	}),
);

log.info("Seeding complete.");
//#endregion

//#region reporting

const uploadedFiles: string[] = [];

for (const res of result) {
	if (res.status === "fulfilled") {
		uploadedFiles.push(res.value);
	} else {
		log.error("Upload failed", { file: res.reason });
	}
}

log.info("Uploaded files", { files: uploadedFiles });

//#endregion
