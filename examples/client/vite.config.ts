import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// The client of examples/laravel-go and examples/laravel-php. The server's root
// template loads /main.ts from here: write this server's URL to the app's
// public/hot. `inertia-effect-ui` points at src/, so no build is needed.
export default defineConfig({
	root: fileURLToPath(new URL(".", import.meta.url)),
	resolve: {
		alias: { "inertia-effect-ui": fileURLToPath(new URL("../../src/index.ts", import.meta.url)) },
	},
	server: { port: 5175, strictPort: true, origin: "http://localhost:5175" },
});
