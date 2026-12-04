import { defineConfig } from "@playwright/test";

// Starts the SSR server (example/ssr.ts, :8014), the fake Inertia server (:8013,
// rendering through it; never an already running one) and Vite for example/ (:5174).
// CHROMIUM=/path/to/chromium when Playwright's own browser is not installed.
export default defineConfig({
	testDir: "e2e",
	workers: 1,
	use: {
		baseURL: "http://localhost:5174",
		launchOptions: process.env["CHROMIUM"]
			? { executablePath: process.env["CHROMIUM"] }
			: {},
	},
	webServer: [
		{
			command: "PORT=8014 bun example/ssr.ts",
			url: "http://127.0.0.1:8014/health",
			reuseExistingServer: false,
		},
		{
			command: "INERTIA_SSR_URL=http://127.0.0.1:8014 bun test/fixtures/server.ts",
			url: "http://127.0.0.1:8013/login",
			reuseExistingServer: false,
		},
		{
			command: "bun run dev",
			url: "http://localhost:5174/login",
			reuseExistingServer: false,
		},
	],
});
