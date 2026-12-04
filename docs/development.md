# Development

`bun install && bun run test`.
Scripts: `typecheck` (tsc), `test` (Vitest), `e2e` (Playwright, starts the fake server and Vite), `e2e:examples` (the checklist on a real server, below), `build` (Vite library mode + tsc for `.d.ts`), `dev`, `demo` (records the README clip, [demo.md](demo.md)).
`dev` proxies to the fake server: start `bun test/fixtures/server.ts` first (with SSR: `bun example/ssr.ts` and `INERTIA_SSR_URL=http://127.0.0.1:13714`). e2e runs every page through SSR and hydration.
e2e needs a Chromium: `bunx playwright install chromium`, or `CHROMIUM=/path/to/chromium bun run e2e`.
`bun run e2e:examples` starts Vite for `examples/client` (:5175) and Laravel Go (:8015; needs Go, which fetches the 1.27 toolchain); `EXAMPLE_SERVER=laravel-php` starts Laravel PHP in a container instead (podman or docker; the first run creates the app, a few minutes). By hand: `bunx vite --config examples/client/vite.config.ts`, `echo -n http://localhost:5175 > examples/laravel-go/public/hot`, then `APP_KEY=base64:… go run . serve` in `examples/laravel-go` or `examples/laravel-php/serve.sh 8015 base64:…`.
