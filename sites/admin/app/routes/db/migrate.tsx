import type { Route } from "./+types/migrate";
import { env } from "cloudflare:workers";
import { log } from "~/log.server";

type MigrationResult = {
	error: boolean;
	message: string;
};

export async function action(_: Route.ActionArgs): Promise<MigrationResult> {
	try {
		using result = await env.DB.RunMigrations();
		if (result.error) {
			return { error: true, message: result.error };
		}
		return {
			error: false,
			message: result.data ?? "Migrations didn't fail but didn't return a message.",
		};
	} catch (error) {
		log.error("Migration RPC failed", { error });
		return { error: true, message: "Migration failed." };
	}
}
