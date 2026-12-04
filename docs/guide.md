# Guide

Setup and usage of `inertia-effect-ui`. Overview: [README](../README.md). Full API: [api.md](api.md).

## Server side: root template

Nothing Effect-specific on the server: install the server adapter as its docs say ([server-side setup](https://inertiajs.com/docs/v3/installation/server-side-setup)). The root template must hold the page as `<script data-page="app" type="application/json">` and an element `#app` (what v3 adapters render by default; the id `app` is fixed here), and load your client entry. Laravel PHP, `resources/views/app.blade.php`:

```blade
<html>
    <head>
        @vite('resources/js/app.ts')
        <x-inertia::head />
    </head>
    <body>
        <x-inertia::app />
    </body>
</html>
```

Laravel Go, `resources/views/app.html`:

```html
<html>
    <head>
        {{vite "resources/js/app.ts"}}
        {{.Head}}
    </head>
    <body>
        {{.Body}}
    </body>
</html>
```

No `viteReactRefresh`: screens are not React. The screens own `<title>` and the meta/link tags they set (see `head` below); keep app-wide tags such as the viewport in the template. With SSR, the server's `{head, body}` replace both parts (see [Screens and SSR](#screens-and-ssr), `render` in [api.md](api.md)).

## Shared data

Shared data is the server's (`share()` in Laravel PHP's `HandleInertiaRequests`, `Share` in Laravel Go's `inertia.Middleware`): it arrives merged into `page.props`, next to the page's own props. A screen reads it like any prop, by declaring it in its props Schema; props a Schema doesn't declare are ignored. `errors` is always there (validation errors, see `Form` in [api.md](api.md)).

```ts
// Server: share() returns ['appName' => config('app.name')]; Inertia::render('Home', ['time' => …])
const Home = Html.component({
	name: "Home",
	props: Schema.Struct({ appName: Schema.String, time: Schema.String }), // shared + own
	// …
});
```

A partial reload (`only`/`except`) filters shared props too: core keeps the current value of each one the server leaves out.

## Screens and SSR

```ts
import { Effect, Layer } from "effect";
import { Inertia, InertiaApp } from "inertia-effect-ui";

// Server component name → screen. page.props are decoded by the screen's props Schema.
const App = InertiaApp.make(
	{
		"Auth/Login": InertiaApp.screen(AuthScreen, { mode: "login" }), // props the server doesn't send
		"Pages/Index": PagesIndex,
	},
	// Inertia's title callback: "" when the screen sets no title.
	{ title: (title, page) => (title ? `${title} - ${page.props["appName"]}` : "My App") },
);

// Inertia.layer() reads <script data-page="app" type="application/json">;
// mount hydrates the SSR server's HTML in #app, or renders when there is none.
Layer.launch(InertiaApp.mount(App).pipe(Layer.provide(Inertia.layer()))).pipe(Effect.runFork);
```

The SSR server (`POST /render`, port 13714, what Laravel's SSR gateway calls) is core's `createServer` with `render`:

```ts
import createServer from "@inertiajs/core/server";
import { render } from "inertia-effect-ui/server";

createServer((page) => Effect.runPromise(render(App, page)));
```

In a screen:

```ts
// Inertia's <Head>: the head option. On a visit the new screen's tags replace these;
// `key` is head-key; the SSR server renders them too.
head: ($) => [
	Head.title($.props.post.title), // Head from effect/ui
	HtmlHead.meta({ name: "description", content: $.props.post.summary, key: "description" }), // effect/ui/html
	HtmlHead.link({ rel: "canonical", href: $.props.post.url }),
],
// Headless link: a plain click visits, ctrl/⌘/shift/alt, middle click or target≠_self go to the browser.
// prefetch: the page is fetched on hover (75 ms), the click takes it from the cache.
Link(h, {
	props: { href: "/profile", prefetch: "hover", cacheFor: "1m", cacheTags: ["profile"] },
	view: (link) => link.root(h.a).children("Profile"),
})
// Partial reload of an optional prop, cancellable; h.isRunning(Reload) while it loads.
$.run(Reload.make({ only: ["stats"] }).pipe(Command.asNoop))
$.run(Command.interrupt(Reload))
// A form: values, server errors (scoped to its error bag), processing, upload progress.
Form(h, {
	props: { action: "/profile", defaults: { name: "", avatar: null }, errorBag: "profile" },
	view: (form) =>
		form.root(h.form).children(
			form.field(h.input.attr("aria-label", "Name"), "name"),
			form.error("name") !== undefined && h.p.attr("role", "alert").children(form.error("name")),
			form.field(h.input.attr("type", "file"), "avatar"), // a File → multipart FormData
			form.progress !== null && h.progress.attr("value", String(form.progress)),
			h.button.attr("type", "submit").attr("disabled", form.processing ? "" : undefined),
			form.reset(h.button.attr("type", "button")).children("Reset"),
		),
})
// textarea, select, checkbox (a boolean; with a string[] value, a group), radio; transform, setError.
Form(h, {
	props: {
		action: "/preferences",
		defaults: { bio: "", timezone: "UTC", newsletter: false, topics: [] },
		errors: model.errors, // the screen's own errors (setError), shown over the server's
		transform: (values) => ({ ...values, bio: String(values["bio"]).trim() }), // what is sent
	},
	view: (form) =>
		form.root(h.form).children(
			form.field(h.textarea, "bio"),
			form.field(h.select, "timezone").children(h.option.attr("value", "UTC").children("UTC")),
			form.field(h.input.attr("type", "checkbox"), "newsletter"),
			form.field(h.input.attr("type", "checkbox").attr("value", "php"), "topics"),
			form.clearErrors(h.button.attr("type", "button"), "bio").children("Clear"),
		),
})
// A scroll prop (Inertia::scroll), page by page: the sentinel loads the next page once in view,
// the button the previous one; core appends or prepends it to the screen's `posts` prop.
InfiniteScroll(h, {
	props: { data: "posts" },
	view: (scroll) => h.section.children(
		scroll.hasPrevious && scroll.button(h.button, "previous").children("Load previous"),
		h.ul.children(...posts.map((post) => h.li.key(String(post.id)).children(post.title))),
		scroll.hasNext && scroll.sentinel(h.div, "next"),
	),
})
// Inertia's <WhenVisible>: reloads `only: ["suggestions"]` once the sentinel comes into view
// (200 px early); the screen draws its fallback until `loaded`.
WhenVisible(h, {
	props: { data: "suggestions", buffer: 200 },
	view: (visible) => h.section.children(
		visible.loaded ? h.ul.children(...(suggestions ?? []).map((name) => h.li.key(name).children(name))) : "Loading…",
		!visible.loaded && visible.sentinel(h.div),
	),
})
// Polling and flash data are Subscriptions: they run while the screen is up.
subscriptions: () => [
	Subscription.make("metrics", Stream.unwrap(Effect.map(Inertia, (i) => i.poll("1 second", { only: ["metrics"] })))),
	Subscription.make("flash", Stream.unwrap(Effect.map(Inertia, (i) => i.flashes)).pipe(Stream.map((flash) => Flashed({ flash })))),
]
// The screen provides the layers of the Commands it and its Links/Forms run:
// effect/ui services don't flow down to children. Two Forms (or Links) in one view each need a `key`.
Screen.pipe(Component.provide([Visit.layer, Prefetch.layer, Reload.layer, FormSubmit.layer, ScrollLoad.layer]))
```

## Examples

- `example/`: every feature of the [README table](../README.md#supported-features), against the fake server in `test/fixtures/server.ts` (`example/ssr.ts`: its SSR server).
- `examples/client/` on a real server: `examples/laravel-php/` (the files that differ from a new Laravel 13 app with `inertiajs/inertia-laravel`) and `examples/laravel-go/` (`go.laravel.com`). Same component names and props on both. `examples/checklist.spec.ts` runs the [official adapter checklist](https://inertiajs.com/docs/v3/advanced/building-an-adapter#verifying-your-adapter) against them: first render, Link without a full reload, validation errors, partial reload (only the asked props and `errors`), asset version change.

