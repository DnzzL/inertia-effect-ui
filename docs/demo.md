# Demo clip

`docs/assets/demo.gif` and `docs/assets/demo.webm` (README top): `example/` on the fake server, through SSR, recorded by Playwright at 1280x720. Not `examples/client`: it has no SSR, and the fake server only serves `example/`.

The app is on the left. On the right, "On the wire" (`example/wire.ts`) lists every request core sends and what came back, read around core's HTTP client (`http.setClient` wrapping the default one): each answer is shown under its own request, whatever order concurrent requests answer in (`test/wire.test.ts`). Its first entry, the document request, is written into the HTML by `example/vite.config.ts`, so it shows before any script runs. The panel is `aria-hidden`. Core follows redirects inside its XHR, so the panel shows the final status (a failed form: `200` with an `errors` line, not the server's 302).

[scripts/demo.spec.ts](../scripts/demo.spec.ts) plays six beats, each asserted, with a caption bar:

1. App script (`/example/main.ts`) blocked: the SSR server's HTML alone (`#app[data-server-rendered]`).
2. Script allowed, reload: the app hydrates that HTML (the server's `h1` kept, no node removed).
3. Link to the register page: a client-side visit (a `window` marker survives).
4. Register with a bad email and a short password: the server's errors, per field.
5. Fixed and resubmitted: redirect to the workspace; a page is created.
6. Load stats: a partial reload (`X-Inertia-Partial-Data: stats`).

## Regenerate

Needs Chromium and Playwright's ffmpeg (video capture), and any ffmpeg with libvpx-vp9 on `PATH` for the encoding (e.g. your package manager, or `nix shell nixpkgs#ffmpeg-headless`).

```bash
bunx playwright install chromium ffmpeg   # or CHROMIUM=/path/to/chromium, plus `install ffmpeg`
bun run demo                               # → test-results/demo.webm (~30 s)
ffmpeg -y -i test-results/demo.webm -c:v libvpx-vp9 -crf 34 -b:v 0 -an docs/assets/demo.webm
ffmpeg -y -i test-results/demo.webm -vf "fps=10,split[a][b];[a]palettegen=max_colors=32:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" docs/assets/demo.gif
```

`bun run demo` starts its own servers on 8023, 8024 and 5184, so a running `bun run e2e` or `dev` doesn't block it. `bun run e2e` empties `test-results/`: encode before running it. Keep the GIF under ~3 MB (lower `max_colors` or `fps` if it grows).
