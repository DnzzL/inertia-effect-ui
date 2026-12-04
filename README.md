# inertia-effect-ui

[![CI](https://github.com/DnzzL/inertia-effect-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/DnzzL/inertia-effect-ui/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Status: experimental](https://img.shields.io/badge/status-experimental-orange.svg)

**[Inertia v3](https://inertiajs.com/docs/v3/core-concepts/the-protocol) client adapter for [Effect UI](https://effect.website) (`effect/ui`)**: server-driven pages, rendered by typed Effect components.

For teams with an Inertia server (Laravel, Laravel Go, any v3 adapter) who want an Effect UI front end instead of React, Vue or Svelte.

![Demo of example/ on the fake server. Left, the app; right, a panel listing each request the client sends and the server's answer. The login page shows from the server's HTML with the app's JavaScript blocked, then hydrates; a link click to the register page sends one GET; the form comes back with per-field errors, then succeeds and redirects to the workspace; a page is created; Load stats sends a partial reload asking only for the stats prop](docs/assets/demo.gif)

Also as a [WebM video](docs/assets/demo.webm); [how it is recorded](docs/demo.md).

> **Experimental**: the API may change. Not published on npm.

## Why

Inertia lets the server pick the page and its props: no API layer, no client router. Effect UI gives typed components, Schemas and Commands. `@inertiajs/core` alone is a framework-agnostic router: you still wire page swaps, links, forms and SSR yourself. This adapter adds:

- **Screens decoded by Schema**: the server's component name maps to an Effect UI component; `page.props` are decoded by its props Schema.
- **Visits as Effects**: typed errors (`ValidationError`, `HttpException`, `NetworkError`), interruption cancels the request.
- **Headless `Link`, `Form`, `InfiniteScroll`, `WhenVisible`**: prefetch, error bags, uploads with progress, merge props; you keep your markup.
- **SSR and hydration**: `render` plugs into core's `createServer`; `InertiaApp.mount` adopts the server's HTML.

## Quick start

**Install.** No npm release ([why](docs/known-gaps.md)). Each commit on `main` or a PR gets a [preview package](https://pkg.pr.new/~/DnzzL/inertia-effect-ui) on pkg.pr.new; install one by commit SHA:

```bash
# peer deps: effect ≥ 4.2, @inertiajs/core ^3
bun add https://pkg.pr.new/DnzzL/inertia-effect-ui/inertia-effect-ui@<sha> effect @inertiajs/core
```

Or build from a clone, then depend on that folder:

```bash
git clone git@github.com:DnzzL/inertia-effect-ui.git
cd inertia-effect-ui && bun install && bun run build   # → dist/
# in your app (peer deps: effect ≥ 4.2, @inertiajs/core ^3):
bun add file:../inertia-effect-ui effect @inertiajs/core
```

**Server.** Install your Inertia v3 server adapter as usual; its root template must render the page in `#app` ([root template](docs/guide.md#server-side-root-template)).

**Client.** One screen, one entry:

```ts
// Home.ts
import { Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { Link, Prefetch, Visit } from "inertia-effect-ui";

// page.props are decoded by this Schema; `appName` can be shared data.
export const Home = Html.component({
	name: "Home",
	props: Schema.Struct({ appName: Schema.String, time: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.main.children(
			h.h1.children(h.props.appName),
			h.p.children(h.props.time),
			Link(h, { props: { href: "/contact" }, view: (link) => link.root(h.a).children("Contact") }),
		),
}).pipe(Component.provide([Visit.layer, Prefetch.layer]));
```

```ts
// main.ts
import { Effect, Layer } from "effect";
import { Inertia, InertiaApp } from "inertia-effect-ui";
import { Home } from "./Home.ts";

// Component name sent by the server → screen.
const App = InertiaApp.make({ Home });

Layer.launch(InertiaApp.mount(App).pipe(Layer.provide(Inertia.layer()))).pipe(Effect.runFork);
```

Trimmed from [`examples/client/`](examples/client), which runs against real Laravel PHP and Laravel Go servers.

## Supported features

| Inertia v3 feature | Status | API | Proven by |
|---|---|---|---|
| First render from `<script data-page>`, `X-Inertia` visits, history, scroll | ✓ | `Inertia`, `InertiaApp`, `Link` | `e2e/inertia.spec.ts`, `test/Link.test.ts` |
| Validation errors, error bags, file uploads, upload progress | ✓ | `Form`, `ValidationError` | `e2e/forms.spec.ts`, `test/Form.test.ts` |
| Form helper: `transform`, `setError`/`clearErrors`, `<textarea>`, `<select>`, checkbox (boolean or group), radio | ✓ | `Form` (`transform`, `errors`, `clearErrors`, `field`) | `e2e/forms.spec.ts`, `test/Form.test.ts`, `examples/checklist.spec.ts` |
| Partial reloads (`only`/`except`, dot paths, `reset`), optional and always props | ✓ | `Reload`, `VisitInput` | `e2e/partial.spec.ts`, `test/Visit.test.ts` |
| Asset version change (409 + `X-Inertia-Location`), `X-Inertia-Redirect` | ✓ | core | `e2e/forms.spec.ts` |
| Deferred, merge, once props, infinite scroll, polling, flash data, big integers | ✓ | core, `InfiniteScroll`, `poll`, `flashes` | `e2e/feed.spec.ts`, `test/InfiniteScroll.test.ts` |
| Load props when visible (`<WhenVisible>`: `buffer`, `always`, `params`) | ✓ | `WhenVisible` | `e2e/feed.spec.ts`, `test/WhenVisible.test.ts` |
| Prefetching and its cache | ✓ | `Link`, `Prefetch` | `e2e/partial.spec.ts`, `test/Link.test.ts` |
| History encryption | ✓ | core | `e2e/history.spec.ts` |
| SSR and hydration | ✓ | `render`, `InertiaApp.mount` | `e2e/ssr.spec.ts`, `test/ssr.test.ts` |
| Title and meta (`<Head>`, `head-key`, title callback), SSR included | ✓ | a screen's `head` (effect/ui `Head`, `HtmlHead`), `InertiaApp.make(…, { title })` | `e2e/head.spec.ts`, `test/Head.test.ts` |
| Persistent and nested layouts, default layout, static layout props, SSR included | ✓ | `InertiaApp.layout`, `InertiaApp.screen(…, { layout })`, `InertiaApp.make(…, { layout })` | `e2e/layouts.spec.ts`, `test/Layout.test.ts` |
| Live props, dynamic layout props (`setLayoutProps`), Precognition, optimistic updates, view transitions, remembered state | ✗ | — | [known gaps](docs/known-gaps.md) |

## Usage highlights

**Forms and errors**: headless `Form`; server errors scoped to its error bag, a `File` value sends multipart.

```ts
Form(h, {
	props: { action: "/contact", defaults: { name: "", email: "" } },
	view: (form) =>
		form.root(h.form).children(
			form.field(h.input.attr("aria-label", "Name"), "name"),
			form.error("name") !== undefined && h.p.attr("role", "alert").children(form.error("name")),
			h.button.attr("type", "submit").attr("disabled", form.processing ? "" : undefined).children("Send"),
		),
})
```

**Partial reloads**: a Command; `Command.interrupt(Reload)` cancels the request.

```ts
ClickedRefreshTime: ($) => $.run(Reload.make({ only: ["time"] }).pipe(Command.asNoop)),
```

**SSR**: core's SSR server, with this adapter's `render`.

```ts
import createServer from "@inertiajs/core/server";
import { render } from "inertia-effect-ui/server";

createServer((page) => Effect.runPromise(render(App, page)));
```

More: [guide](docs/guide.md) (root template, shared data, every feature in a screen) and [API reference](docs/api.md).

## Compatibility

| | Range | Tested with |
|---|---|---|
| `effect` | ≥ 4.2 (peer) | 4.2.0 |
| `@inertiajs/core` | ^3 (peer) | 3.11.0 |
| Inertia protocol | v3 only (not v2 servers) | — |
| Server adapters | any v3 adapter | Laravel PHP (`inertiajs/inertia-laravel` 3.8, Laravel 13), Laravel Go (`go.laravel.com` 0.2.0), via the [official adapter checklist](https://inertiajs.com/docs/v3/advanced/building-an-adapter#verifying-your-adapter) in [`examples/checklist.spec.ts`](examples/checklist.spec.ts) |

## Status and known gaps

Experimental, unreleased. Main limits:

- Not wrapped: live props, dynamic layout props (`setLayoutProps`), Precognition, optimistic updates, view transitions, remembered state.
- `Form`: no `<select multiple>`, no nested values (`user.name`); `setError` is the `errors` prop (the owner's Model), not a call.
- No npm release (by choice); [preview packages](https://pkg.pr.new/~/DnzzL/inertia-effect-ui) per commit on `main` or a PR (pkg.pr.new).
- `e2e:examples` (real Laravel servers) runs by hand, not in CI.

Full list: [docs/known-gaps.md](docs/known-gaps.md).

## Contributing

Agents: [AGENTS.md](AGENTS.md) to work on this repo, [skills/inertia-effect-ui](skills/inertia-effect-ui/SKILL.md) to build an app with it.

```bash
bun install
bun run typecheck   # tsc
bun run test        # Vitest
bun run e2e         # Playwright: fake server + Vite (needs Chromium)
bun run build       # dist/
```

CI runs `typecheck`, `test` and `build`. Dev server, SSR and real-server e2e: [docs/development.md](docs/development.md).

Maintainer: [@DnzzL](https://github.com/DnzzL).

## License

[MIT](LICENSE)
