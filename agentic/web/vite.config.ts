import { reactRouter } from "@react-router/dev/vite";
import path from "node:path";
import { defineConfig } from "vite-plus";

const monorepoRoot = path.resolve(import.meta.dirname, "../..");
const agenticPackagesDir = path.resolve(import.meta.dirname, "../packages");
const componentsDir = path.resolve(monorepoRoot, "packages/components");
const themesDir = path.resolve(monorepoRoot, "packages/themes");

export default defineConfig({
	plugins: [reactRouter()],
	resolve: {
		alias: [
			{
				find: /^@agent-stack\/resources$/,
				replacement: path.resolve(agenticPackagesDir, "resources/src/index.ts"),
			},
			{
				find: /^@agent-stack\/auth$/,
				replacement: path.resolve(agenticPackagesDir, "auth/src/index.ts"),
			},
			{
				find: /^@agent-stack\/secrets$/,
				replacement: path.resolve(agenticPackagesDir, "secrets/src/index.ts"),
			},
			{ find: /^components$/, replacement: path.resolve(componentsDir, "src/index.ts") },
			{ find: /^components\/(.*)$/, replacement: path.resolve(componentsDir, "src/$1") },
			{
				find: /^themes\/base\.css$/,
				replacement: path.resolve(themesDir, "src/base.css"),
			},
			{
				find: /^themes\/tokens\.css$/,
				replacement: path.resolve(themesDir, "src/tokens.css"),
			},
			{
				find: /^themes\/fonts\.css$/,
				replacement: path.resolve(themesDir, "src/fonts.css"),
			},
			{ find: /^themes\/theme\.css$/, replacement: path.resolve(themesDir, "theme.css") },
			{ find: /^themes\/(.*)$/, replacement: path.resolve(themesDir, "src/$1") },
		],
	},
	server: {
		port: 3005,
		host: true,
		fs: {
			allow: [monorepoRoot],
		},
	},
});
