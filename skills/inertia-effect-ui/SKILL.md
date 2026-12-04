---
name: inertia-effect-ui
description: Build an Inertia v3 front end with Effect UI (`effect/ui`) using the `inertia-effect-ui` adapter. Use when an app imports `inertia-effect-ui`, when wiring Effect UI screens to an Inertia server (Laravel, Laravel Go, any v3 adapter), or when writing its Link, Form, partial reload, infinite scroll, load-when-visible or SSR code.
---

# inertia-effect-ui

Client adapter: the Inertia server picks the page (component name + props), an Effect UI component renders it, its props decoded by a Schema. Experimental; the API may change. Inertia protocol v3 only. Peers: `effect` ≥ 4.2, `@inertiajs/core` ^3.

Every `ts` block below typechecks against the library (`test/skill.test.ts`). Depth: [guide](../../docs/guide.md) (root template, shared data, every feature in a screen), [API](../../docs/api.md), [known gaps](../../docs/known-gaps.md).

## Install

Not on npm. A preview package per commit on `main` or a PR, on pkg.pr.new ([list](https://pkg.pr.new/~/DnzzL/inertia-effect-ui)):

```bash
bun add https://pkg.pr.new/DnzzL/inertia-effect-ui/inertia-effect-ui@<sha> effect @inertiajs/core
```

Or build a clone, depend on its folder:

```bash
git clone git@github.com:DnzzL/inertia-effect-ui.git
cd inertia-effect-ui && bun install && bun run build   # → dist/
# in the app:
bun add file:../inertia-effect-ui effect @inertiajs/core
```

The app's tsconfig needs `moduleResolution: "Bundler"`: the `.d.ts` keep `.ts` import paths.

## Minimal app

The server adapter installs as its docs say; its root template renders the page in `#app`. Client, from `examples/client/` (`App.ts` split out of its `main.ts`, as `example/App.ts`) (run against Laravel PHP and Laravel Go by `examples/checklist.spec.ts`):

```ts
// Home.ts
import { Schema } from "effect";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Link, Prefetch, Reload, Visit } from "inertia-effect-ui";

const HomeMessage = UiSchema.TaggedEnum({ ClickedRefreshTime: {} });

// Home: `appName` is shared data (every page has it), `server` and `time` are
// this page's props. Refresh = partial reload of `time` only.
export const Home = Html.component({
	name: "Home",
	props: Schema.Struct({ appName: Schema.String, server: Schema.String, time: Schema.String }),
	model: Schema.Struct({}),
	message: HomeMessage,
	restore: false,
}).make({
	init: () => ({}),
	update: {
		ClickedRefreshTime: ($) => $.run(Reload.make({ only: ["time"] }).pipe(Command.asNoop)),
	},
	head: () => [Head.title("Home")],
	view: (h) =>
		h.main.children(
			h.h1.children(`${h.props.appName} on ${h.props.server}`),
			h.p.attr("aria-label", "Server time").children(h.props.time),
			h.button
				.attr("type", "button")
				.on("click", HomeMessage.ClickedRefreshTime())
				.children("Refresh time"),
			Link(h, {
				props: { href: "/contact" },
				view: (link) => link.root(h.a).children("Contact"),
			}),
		),
}).pipe(Component.provide([Visit.layer, Prefetch.layer, Reload.layer]));
```

```ts
// Contact.ts
import { Schema } from "effect";
import { Component, Head } from "effect/ui";
import { Html } from "effect/ui/html";
import { Form, FormSubmit, Link, Prefetch, Visit } from "inertia-effect-ui";

const FIELDS = [
	["name", "Name"],
	["email", "Email"],
] as const;

// Contact: text inputs, a select, a textarea and a checkbox. The server validates, redirects back with props.errors on failure,
// to / on success.
export const Contact = Html.component({
	name: "Contact",
	props: Schema.Struct({ appName: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: () => [Head.title("Contact")],
	view: (h) =>
		h.main.children(
			h.h1.children("Contact"),
			Form(h, {
				props: {
					action: "/contact",
					defaults: { name: "", email: "", topic: "", message: "", terms: false },
				},
				view: (form) =>
					form.root(h.form.attr("aria-label", "Contact")).children(
						...FIELDS.map(([name, label]) =>
							h.div.children(
								form.field(h.input.attr("aria-label", label), name),
								form.error(name) !== undefined &&
									h.p.attr("role", "alert").children(form.error(name)),
							),
						),
						h.div.children(
							form.field(h.select.attr("aria-label", "Topic"), "topic").children(
								h.option.attr("value", "").children("Choose a topic"),
								h.option.attr("value", "sales").children("Sales"),
								h.option.attr("value", "support").children("Support"),
							),
							form.error("topic") !== undefined && h.p.attr("role", "alert").children(form.error("topic")),
						),
						form.field(h.textarea.attr("aria-label", "Message"), "message"),
						h.div.children(
							h.label.children(form.field(h.input.attr("type", "checkbox"), "terms"), " I accept the terms"),
							form.error("terms") !== undefined && h.p.attr("role", "alert").children(form.error("terms")),
						),
						h.button
							.attr("type", "submit")
							.attr("disabled", form.processing ? "" : undefined)
							.children("Send"),
					),
			}),
			Link(h, { props: { href: "/" }, view: (link) => link.root(h.a).children("Home") }),
		),
}).pipe(Component.provide([FormSubmit.layer, Visit.layer, Prefetch.layer]));
```

```ts
// App.ts
import { InertiaApp } from "inertia-effect-ui";
import { Contact } from "./Contact.ts";
import { Home } from "./Home.ts";

// Component name sent by the server → screen. Kept apart from main.ts: the
// SSR server imports it, and must not mount. The title callback adds the
// shared appName to each screen's title.
export const App = InertiaApp.make(
	{ Home, Contact },
	{ title: (title, page) => `${title} - ${page.props["appName"]}` },
);
```

```ts
// main.ts
import { Effect, Layer } from "effect";
import { Inertia, InertiaApp } from "inertia-effect-ui";
import { App } from "./App.ts";

Layer.launch(InertiaApp.mount(App).pipe(Layer.provide(Inertia.layer()))).pipe(Effect.runFork);
```

SSR server (`POST /render`, port 13714, as Laravel's SSR gateway expects), from `example/ssr.ts`:

```ts
// ssr.ts
import createServer from "@inertiajs/core/server";
import { Effect } from "effect";
import { render } from "inertia-effect-ui/server";
import { App } from "./App.ts";

createServer((page) => Effect.runPromise(render(App, page)), 13714);
```

## Features

| Feature | API | Proven by |
|---|---|---|
| First render, `X-Inertia` visits, history, scroll | `Inertia`, `InertiaApp`, `Link` | `e2e/inertia.spec.ts`, `test/Link.test.ts` |
| Validation errors, error bags, file uploads, progress, `transform`, `setError`/`clearErrors`, textarea/select/checkbox/radio | `Form`, `ValidationError` | `e2e/forms.spec.ts`, `test/Form.test.ts` |
| Partial reloads (`only`/`except`, dot paths, `reset`), optional and always props | `Reload`, `Visit` | `e2e/partial.spec.ts`, `test/Visit.test.ts` |
| Asset version 409, `X-Inertia-Redirect` | core | `e2e/forms.spec.ts` |
| Deferred, merge, once props, infinite scroll, polling, flash data, BigInts | core, `InfiniteScroll`, `poll`, `flashes` (members of the `Inertia` service: `(yield* Inertia).poll(…)`) | `e2e/feed.spec.ts`, `test/InfiniteScroll.test.ts` |
| Load props when visible (`<WhenVisible>`) | `WhenVisible` | `e2e/feed.spec.ts`, `test/WhenVisible.test.ts` |
| Prefetching and its cache | `Link`, `Prefetch` | `e2e/partial.spec.ts`, `test/Link.test.ts` |
| History encryption | core | `e2e/history.spec.ts` |
| SSR and hydration | `render`, `InertiaApp.mount` | `e2e/ssr.spec.ts`, `test/ssr.test.ts` |
| Title and meta (`<Head>`), title callback, SSR included | a screen's `head`, `InertiaApp.make(…, { title })` | `e2e/head.spec.ts`, `test/Head.test.ts` |
| Persistent, nested, default layouts | `InertiaApp.layout`, `screen(…, { layout })`, `make(…, { layout })` | `e2e/layouts.spec.ts`, `test/Layout.test.ts` |

Not supported: live props, dynamic layout props (`setLayoutProps`), Precognition, optimistic updates, view transitions, remembered state. Write these yourself, or tell the user they are missing.

## Persistent layouts

Inertia's `Page.layout`. A layout declares `slots: ["page"]` and places the screen with `h.slots.page`; its props Schema decodes the page's props (shared data), with fixed ones over them. It stays mounted, Model and DOM kept, across visits between screens that share it at the same depth; only the screen remounts.

```ts
// AppLayout.ts
import { Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Link, Prefetch, Visit } from "inertia-effect-ui";

const AppLayoutMessage = UiSchema.TaggedEnum({ ClickedMenu: {} });

export const AppLayout = Html.component({
	name: "AppLayout",
	props: Schema.Struct({ appName: Schema.String, section: Schema.optional(Schema.String) }),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: AppLayoutMessage,
	slots: ["page"],
	restore: false,
}).make({
	init: () => ({ open: false }),
	update: { ClickedMenu: ($) => $.evolve({ open: (open) => !open }) },
	view: (h, { open }) =>
		h.div.children(
			h.header.children(
				`${h.props.appName} ${h.props.section ?? ""}`,
				h.button.attr("type", "button").on("click", AppLayoutMessage.ClickedMenu()).children("Menu"),
				open && Link(h, { props: { href: "/" }, view: (link) => link.root(h.a).children("Home") }),
			),
			h.main.children(h.slots.page),
		),
}).pipe(Component.provide([Visit.layer, Prefetch.layer]));
```

```ts
// LayoutApp.ts
import { InertiaApp } from "inertia-effect-ui";
import { AppLayout } from "./AppLayout.ts";
import { Contact } from "./Contact.ts";
import { Home } from "./Home.ts";

// Default layout for every screen without its own; Contact nests AppLayout
// (fixed `section`) and nothing else; `layout: null` opts a screen out.
export const App = InertiaApp.make(
	{
		Home,
		Contact: InertiaApp.screen(Contact, {}, {
			layout: [InertiaApp.layout(AppLayout, { section: "Contact" })],
		}),
	},
	{ layout: () => AppLayout },
);
```

Home → Contact keeps AppLayout (same component at depth 0, props updated). A different component at that depth, or none, remounts it and every layout inside. Core resets a `scroll-region` on each visit, as with the official adapters: a sidebar keeping its scroll is a plain overflowing element. No `setLayoutProps`.

## Forms

Inertia's form helper, headless. `field` binds by the element: text `<input>`, `<textarea>`, `<select>` → a string; checkbox → a boolean, or, with a `string[]` value, its `value` attribute toggled in the array (checkbox group); radio → its `value`; file → a `File`. No `<select multiple>`. `transform` shapes what is sent (the values stay). `setError` is the `errors` prop: errors the screen keeps in its Model, shown over the server's until it drops them; `clearErrors(builder, ...names)` clears the server's.

```ts
// Preferences.ts
import { Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Form, FormSubmit } from "inertia-effect-ui";

const Message = UiSchema.TaggedEnum({ ClickedCheck: { topics: Schema.Array(Schema.String) } });

export const Preferences = Html.component({
	name: "Preferences",
	model: Schema.Struct({ errors: Schema.Record(Schema.String, Schema.String) }),
	message: Message,
	restore: false,
}).make({
	init: () => ({ errors: {} }),
	update: {
		// setError: the screen's own check, shown by form.error("topics").
		ClickedCheck: ($, { topics }) =>
			$.evolve({ errors: topics.length > 2 ? { topics: "Pick at most two topics." } : {} }),
	},
	view: (h, model) =>
		Form(h, {
			props: {
				action: "/preferences",
				defaults: { bio: "", timezone: "UTC", newsletter: false, topics: [] },
				errors: model.errors,
				transform: (values) => ({ ...values, bio: String(values["bio"]).trim() }),
			},
			view: (form) =>
				form.root(h.form).children(
					form.field(h.textarea.attr("aria-label", "Bio"), "bio"),
					form.field(h.select.attr("aria-label", "Timezone"), "timezone").children(
						h.option.attr("value", "UTC").children("UTC"),
						h.option.attr("value", "Europe/Paris").children("Paris"),
					),
					h.label.children(form.field(h.input.attr("type", "checkbox"), "newsletter"), " Newsletter"),
					...["php", "go", "rust"].map((topic) =>
						h.label.key(topic).children(
							form.field(h.input.attr("type", "checkbox").attr("value", topic), "topics"),
							` ${topic}`,
						),
					),
					form.error("topics") !== undefined && h.p.attr("role", "alert").children(form.error("topics")),
					h.button
						.attr("type", "button")
						.on("click", (_) => {
							const topics = form.value("topics");
							return Message.ClickedCheck({ topics: Array.isArray(topics) ? topics : [] });
						})
						.children("Check"),
					form.clearErrors(h.button.attr("type", "button")).children("Clear errors"),
					h.button.attr("type", "submit").children("Save"),
				),
		}),
}).pipe(Component.provide([FormSubmit.layer]));
```

## Load when visible

Inertia's `<WhenVisible>`, headless. The server sends the prop only when asked (`Inertia::optional`); in view, the sentinel reloads it (`only: [data]`).

```ts
// Stats.ts
import { Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { Reload, WhenVisible } from "inertia-effect-ui";

// `buffer`: loads 200 px before it shows. `always: true` would reload each
// time it comes back into view. `params: { data, except, reset }` adds to it.
export const Stats = Html.component({
	name: "Stats",
	props: Schema.Struct({ stats: Schema.optional(Schema.Struct({ visits: Schema.Number })) }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		WhenVisible(h, {
			props: { data: "stats", buffer: 200 },
			view: (visible) =>
				h.section.children(
					visible.loaded && h.props.stats !== undefined
						? h.p.children(`${h.props.stats.visits} visits`)
						: h.p.attr("role", "status").children("Loading stats…"),
					!visible.loaded && visible.sentinel(h.div),
				),
		}),
}).pipe(Component.provide([Reload.layer]));
```

`loaded` is true once every `data` prop is on the page, or a load ended (failed too: no retry loop). `fetching` while a load runs. No `as`/`fallback` props: the builder given to `sentinel` and the `!loaded` branch are them.

## Typed errors

`Visit`, `Reload`, `Link` and `Form` are fire-and-forget Commands: their errors land on the next page (`props.errors`, `form.error(name)`, `form.failure`) or in core's error dialog. For a typed `VisitError` (`ValidationError { errors }`, `HttpException { status, body }`, `NetworkError { message }`, `VisitCancelled`), call the `Inertia` service:

```ts
// save.ts
import { Effect } from "effect";
import { Inertia } from "inertia-effect-ui";

export const save = (name: string) =>
	Effect.gen(function* () {
		const inertia = yield* Inertia;
		return yield* inertia.visit({ href: "/profile", method: "post", data: { name } });
	}).pipe(
		Effect.catchTags({
			ValidationError: (e) => Effect.logWarning("invalid", e.errors),
			HttpException: (e) => Effect.logError("http", e.status, e.body),
		}),
	);
```

`Inertia.layer()` fails with `MissingInitialPage` when the document has no `<script data-page="app">`; `render` fails with `SsrError`, and the page falls back to a client render.

## Pitfalls

- **Root template**: the page must sit in `<script data-page="app" type="application/json">` plus an element `#app` (v3 server defaults). The id is fixed to `app`: a custom `RootID` or `<x-inertia::app id>` is not followed, client or SSR. No `viteReactRefresh`. Blade and Go templates: [guide](../../docs/guide.md#server-side-root-template).
- **Shared data** arrives merged into `page.props`: declare it in each screen's props Schema (`appName` above). Undeclared props are ignored; a prop the Schema requires but the page lacks → the screen shows an alert instead of rendering.
- **Optional, deferred props**: declare with `Schema.optional`, draw a fallback while `undefined`.
- **Layers**: each screen provides the layers of the Commands it and its children run; effect/ui services don't flow down. `Link` needs `Visit.layer` + `Prefetch.layer`, `Form` `FormSubmit.layer`, `InfiniteScroll` `ScrollLoad.layer`, `WhenVisible` and `Reload.make` `Reload.layer`. Two `Form`s or `Link`s in one view each need a `key`.
- **`Form`**: no `<select multiple>`, `recentlySuccessful` or Precognition. `setError` is the `errors` prop (the screen's Model), not a call; `clearErrors` and `reset` clear the server's errors only.
- **`Inertia.layer`** builds once per page load: core has no teardown, a second build (HMR, a second app) stacks progress listeners.
- **SSR**: no Command, Subscription or router runs on the server: deferred props render their fallback, polls start on the client. `htmlAttributes`/`bodyAttributes` are dropped.
- **Head** (Inertia's `<Head>`): a screen's `head` option, `[Head.title(…), HtmlHead.meta({ name, content, key }), HtmlHead.link({ rel, href })]` (`Head` from `effect/ui`, `HtmlHead` from `effect/ui/html`; `key` = `head-key`). A visit swaps the tags, SSR renders them. Shell tags with `data-inertia` are not adopted: keep defaults out of the root template. `serverHead` (Laravel Go's `head` prop) not followed.
- **`errorDialog: false`**: a fire-and-forget visit hitting a non-Inertia error (raw 422, 500 HTML) shows nothing.
