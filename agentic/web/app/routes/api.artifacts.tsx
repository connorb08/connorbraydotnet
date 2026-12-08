import type { LoaderFunctionArgs } from "react-router";
import { proxyArtifactDownload } from "../lib/adk.server";

export async function loader({ params }: LoaderFunctionArgs) {
	const { app, user, session, filename } = params;
	if (!app || !user || !session || !filename) {
		return new Response("Missing artifact path parameters", { status: 400 });
	}
	return proxyArtifactDownload(app, user, session, filename);
}
