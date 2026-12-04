import type { Route } from "./+types/upload";
import { env } from "cloudflare:workers";
import { MAX_UPLOAD_BYTES } from "gallery-ui/types";
import { list } from "~/form";
import { log } from "~/log.server";

/**
 * One photo per request (`file`, plus optional `albums`, `labels`, `published`), so each
 * upload stays under the RPC size cap and the page can show progress file by file.
 */
export async function action({ request }: Route.ActionArgs) {
	const form = await request.formData();
	const file = form.get("file");
	if (!(file instanceof File)) {
		return Response.json({ error: "No file." }, { status: 400 });
	}
	if (file.size > MAX_UPLOAD_BYTES) {
		return Response.json(
			{ error: `${file.name} is over ${MAX_UPLOAD_BYTES / 1024 / 1024} MiB.` },
			{ status: 413 },
		);
	}
	try {
		const photo = await env.GALLERY.uploadPhoto(
			{ name: file.name, type: file.type, bytes: await file.arrayBuffer() },
			{
				albums: list(form, "albums"),
				labels: list(form, "labels"),
				published: form.get("published") !== "false",
			},
		);
		return Response.json({ id: photo.id });
	} catch (error) {
		log.error("Photo upload failed", { file: file.name, error });
		const message = error instanceof Error ? error.message : "Upload failed.";
		return Response.json({ error: message }, { status: 500 });
	}
}
