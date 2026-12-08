import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
	index("routes/home.tsx"),
	route("workspace/:section?", "routes/workspace.tsx"),
	route("resources", "routes/resources.tsx"),
	route("providers", "routes/providers.tsx"),
	route("secrets", "routes/secrets.tsx"),
	route("io", "routes/io.tsx"),
	route("api/artifacts/:app/:user/:session/:filename", "routes/api.artifacts.tsx"),
	route("api/workspace/export", "routes/api.workspace.export.tsx"),
	route("api/io/chat", "routes/api.io.chat.tsx"),
	route("api/io/openai", "routes/api.io.openai.tsx"),
	route("api/io/webhook/:channel", "routes/api.io.webhook.tsx"),
] satisfies RouteConfig;
