import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { defineConfig } from "@playwright/test";

// The examples/ checklist against a real Inertia server: EXAMPLE_SERVER=laravel-go
// (default; Go ≥ 1.21 fetches the 1.27 toolchain) or laravel-php (podman or docker).
// Vite serves examples/client on :5175; public/hot tells the server where.
const server = process.env["EXAMPLE_SERVER"] ?? "laravel-go";
const dir = `examples/${server}`;
const appKey = `base64:${randomBytes(32).toString("base64")}`;
mkdirSync(`${dir}/public`, { recursive: true });
writeFileSync(`${dir}/public/hot`, "http://localhost:5175");

const commands: Record<string, string> = {
	"laravel-go": `cd ${dir} && APP_KEY=${appKey} APP_NAME=Example go run . serve --port 8015`,
	"laravel-php": `${dir}/serve.sh 8015 ${appKey}`,
};

export default defineConfig({
	testDir: "examples",
	testMatch: "checklist.spec.ts",
	workers: 1,
	timeout: 60_000,
	use: {
		baseURL: "http://localhost:8015",
		launchOptions: process.env["CHROMIUM"] ? { executablePath: process.env["CHROMIUM"] } : {},
	},
	webServer: [
		{
			command: "bunx vite --config examples/client/vite.config.ts",
			url: "http://localhost:5175/main.ts",
			reuseExistingServer: false,
		},
		{
			command: commands[server]!,
			url: "http://localhost:8015/",
			reuseExistingServer: false,
			timeout: 600_000,
			// SIGTERM reaches the container (podman/docker run forwards it); a SIGKILL would leave it up.
			gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
		},
	],
});
