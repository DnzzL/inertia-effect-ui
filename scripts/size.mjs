// Minified + gzip size of an entry, built by Vite (lib mode, no emit).
import { build } from "vite";
import { gzipSync } from "node:zlib";
import { writeFileSync, rmSync } from "node:fs";

const core = "src/.size-core.ts";
writeFileSync(
	core,
	'import { router } from "@inertiajs/core"; (globalThis as any).x = router;\n',
);
for (const [name, entry] of [
	["app (effect/ui + adapter + core)", "example/main.ts"],
	["@inertiajs/core alone (router)", core],
]) {
	const out = await build({
		configFile: false,
		logLevel: "silent",
		build: { write: false, lib: { entry, formats: ["es"], fileName: "o" } },
	});
	const code = out[0].output[0].code;
	console.log(
		`${name}: ${(code.length / 1024).toFixed(1)} kB min, ${(gzipSync(code).length / 1024).toFixed(1)} kB gzip`,
	);
}
rmSync(core);
