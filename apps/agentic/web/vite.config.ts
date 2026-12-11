import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [reactRouter()],
	server: {
		port: 3005,
		host: true,
	},
});
