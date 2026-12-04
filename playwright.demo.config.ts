import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";

// The README demo (docs/demo.md): scripts/demo.spec.ts on example/, same servers as e2e.
export default defineConfig({
	...base,
	testDir: "scripts",
	testMatch: "demo.spec.ts",
	timeout: 120_000,
});
