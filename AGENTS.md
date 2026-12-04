# AGENTS.md

Inertia v3 client adapter for Effect UI (`effect/ui`, effect 4.2). Experimental, private, not published on npm. Building an app *with* the adapter instead: [skills/inertia-effect-ui/SKILL.md](skills/inertia-effect-ui/SKILL.md).

## Scripts

| Script | What | When |
|---|---|---|
| `bun run typecheck` | `tsc` over src, example(s), test, e2e | every change (CI) |
| `bun run test` | Vitest, `test/**/*.test.ts`, incl. the SKILL.md snippet guard | every change (CI) |
| `bun run build` | Vite lib → `dist/index.js`, `dist/server.js`; `tsc` → `.d.ts` | touching `src/`, exports, `package.json` (CI) |
| `bun run e2e` | Playwright on `example/`: starts SSR (:8014), fake server (:8013), Vite (:5174) | touching browser behaviour: router, SSR, hydration, scroll, forms. Needs Chromium (`bunx playwright install chromium` or `CHROMIUM=…`) |
| `bun run e2e:examples` | official adapter checklist on real Laravel servers | by hand, not in CI; needs Go or podman/docker. See [docs/development.md](docs/development.md) |
| `bun run demo` | records the README clip of `example/`; ffmpeg encodes it. See [docs/demo.md](docs/demo.md) | by hand, after a visible change to `example/` |

## Layout

- `src/`: the library. `index.ts` and `server.ts` are the only entries.
- `example/`: an app using every feature, against the fake server. `example/ssr.ts`: its SSR server. `example/wire.ts` + `style.css`: the demo look and request panel (fonts in `example/fonts/`, OFL).
- `examples/`: `client/` on real Laravel PHP / Laravel Go servers, `checklist.spec.ts`.
- `test/`: Vitest. `fakeInertia.ts` stubs the `Inertia` service; `fixtures/server.ts` is the fake protocol server.
- `e2e/`: Playwright specs against `example/`.
- `docs/`: guide, API reference, known gaps, development. `skills/`: the consumer skill.

## Public seam

- `inertia-effect-ui`: `Inertia` (service + `layer`), `InertiaApp` (`make`, `screen`, `layout`, `mount`), `Link`, `Form`, `InfiniteScroll`, `WhenVisible`, Commands `Visit`, `Reload`, `Prefetch`, `FormSubmit`, `ScrollLoad`, errors `ValidationError`, `HttpException`, `NetworkError`, `VisitCancelled`, `MissingInitialPage`, and types (`Page`, `VisitInput`, `VisitError`…). `test/smoke.test.ts` pins the value exports.
- `inertia-effect-ui/server`: `render`, `SsrError`, type `Rendered`.

Test through this seam, never internals: import from `src/index.ts` / `src/server.ts`, give a fake `Inertia` (`test/fakeInertia.ts`) or a real fake server. A new export = update `smoke.test.ts`, `docs/api.md`, the skill.

## Fake protocol server

`bun test/fixtures/server.ts` (PORT=8013; `INERTIA_SSR_URL=http://127.0.0.1:13714` with `bun example/ssr.ts` for SSR). From a test: `startServer(port?, ssrUrl?)` → `{ server, url }`. Its header comment lists every route and protocol case. Then `bun run dev` serves `example/` on :5174, proxied to it.

## Constraints

- No new dependency without a stated reason. `effect` and `@inertiajs/core` are peer deps (devDeps pin the tested versions), external in the build.
- Docs are state, not history: a change that makes a `.md` wrong fixes it in the same commit, `docs/known-gaps.md` included.
- Every ```` ```ts ```` block in `skills/inertia-effect-ui/SKILL.md` must compile (`test/skill.test.ts`); `// Name.ts` on its first line names the file.
