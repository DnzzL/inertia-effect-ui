import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";

// The README demo (docs/demo.md): scripts/demo.spec.ts on example/, the e2e
// servers on their own ports (SSR :8024, fake server :8023, Vite :5184), so a
// running `bun run e2e` or `dev` doesn't block it.
export default defineConfig({
	...base,
	testDir: "scripts",
	testMatch: "demo.spec.ts",
	timeout: 120_000,
	use: { ...base.use, baseURL: "http://localhost:5184" },
	webServer: [
		{
			command: "PORT=8024 bun example/ssr.ts",
			url: "http://127.0.0.1:8024/health",
			reuseExistingServer: false,
		},
		{
			command: "PORT=8023 INERTIA_SSR_URL=http://127.0.0.1:8024 bun test/fixtures/server.ts",
			url: "http://127.0.0.1:8023/login",
			reuseExistingServer: false,
		},
		{
			command: "INERTIA_SERVER=http://127.0.0.1:8023 bunx vite --config example/vite.config.ts --port 5184",
			url: "http://localhost:5184/login",
			reuseExistingServer: false,
		},
	],
});
