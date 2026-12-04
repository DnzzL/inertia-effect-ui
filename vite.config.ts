import { defineConfig } from "vitest/config";

// Library build: dist/index.js and dist/server.js, peers left as imports. Types: tsc (see "build").
export default defineConfig({
	build: {
		lib: { entry: { index: "src/index.ts", server: "src/server.ts" }, formats: ["es"] },
		rolldownOptions: { external: [/^effect(\/|$)/, /^@inertiajs\/core(\/|$)/] },
		sourcemap: true,
		minify: false,
	},
	test: { include: ["test/**/*.test.ts"] },
});
