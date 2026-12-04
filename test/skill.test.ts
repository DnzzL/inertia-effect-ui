// Drift guard for skills/inertia-effect-ui/SKILL.md: every ```ts block is a
// module, compiled with tsc against src/ as the package `inertia-effect-ui`.
// A block whose first line is `// Name.ts` is written as Name.ts, so blocks can
// import each other (`./Home.ts`); the others get snippet-N.ts.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";

const root = resolve(import.meta.dirname, "..");
const skill = join(root, "skills/inertia-effect-ui/SKILL.md");

test("SKILL.md ts snippets typecheck against src/", () => {
	const blocks = [...readFileSync(skill, "utf8").matchAll(/^```ts\n([\s\S]*?)^```$/gm)].map((m) => m[1]!);
	expect(blocks.length).toBeGreaterThan(0);

	// Under node_modules: effect and @inertiajs/core resolve, git ignores it.
	const dir = join(root, "node_modules/.cache/skill-snippets");
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	const names = blocks.map((code, i) => code.match(/^\/\/ (\w+\.ts)\n/)?.[1] ?? `snippet-${i + 1}.ts`);
	expect(new Set(names).size, `duplicate file names: ${names}`).toBe(names.length);
	blocks.forEach((code, i) => writeFileSync(join(dir, names[i]!), code));
	writeFileSync(
		join(dir, "tsconfig.json"),
		JSON.stringify({
			extends: join(root, "tsconfig.json"),
			compilerOptions: {
				paths: {
					"inertia-effect-ui": [join(root, "src/index.ts")],
					"inertia-effect-ui/server": [join(root, "src/server.ts")],
				},
			},
			include: ["*.ts"],
		}),
	);

	try {
		execFileSync(join(root, "node_modules/.bin/tsc"), ["-p", dir, "--pretty", "false"], { encoding: "utf8" });
	} catch (e) {
		const { stdout, stderr } = e as { stdout: string; stderr: string };
		expect.fail(`SKILL.md snippets don't typecheck (files in ${dir}):\n${stdout}${stderr}`);
	}
}, 60_000);
