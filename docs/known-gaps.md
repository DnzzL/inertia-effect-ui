# Known gaps

Open limits of the adapter, beyond the unsupported features listed in the [README](../README.md#supported-features).

- `Inertia` service itself is covered by e2e only (`router` needs a DOM); unit tests cover `InertiaApp`, `Link`, `Visit`, `Reload`, `Form`, `InfiniteScroll`, `WhenVisible` (fake `Inertia`; their sentinels' IntersectionObserver by e2e only) and the fake server.
- Scroll restore relies on effect/ui rendering the swapped page before core restores the position: proven by e2e on small pages, not on slow-rendering screens.
- `InertiaApp`: no custom fallback for unknown components or invalid props (a screen's or a layout's).
- Layouts: no dynamic layout props (`setLayoutProps`/`resetLayoutProps`), so no named layouts either (they only name targets for it); no callback props (a layout decodes the page's props itself) and no props-only object for the default layout.
- Layouts: kept by depth and component name, not identity (SSR and client must agree on keys): two different layout components with the same name at the same depth count as one, the second not remounted.
- Head: the root template's `data-inertia` tags are not adopted: a shell tag stays, and a screen's tag of the same name is added beside it. Put defaults in the screens' `head` (a shared child component's works too), not in the template.
- Head: Laravel Go/Rust's server-managed head (`serverHead: true`, the `head` prop) is not followed: only the first load's `{{.Head}}` shows it, visits don't update it.
- Head: meta, link and JSON-LD only (effect/ui's `HtmlHead`): no arbitrary `<script>`/`<style>`/`<base>` tag. The title callback gets the page's props undecoded.
- Prefetch: a sent prefetch isn't cancelled by an interruption, only one still waiting (hover delay). A prefetch sent during a visit makes core hide the progress bar: `Link` drops its waiting prefetch on click for that.
- Live props (`liveProps`, websockets) not wired: no channel, nothing on the fake server.
- `InfiniteScroll`: the URL doesn't follow the page in view (core's query-string sync), and a prepended page pushes the content down (no scroll anchoring).
- `WhenVisible`: `data` is required (Inertia's is optional, the reload then picked by `params.only`), and `params` takes `data`, `except`, `reset` only (no `only`, `headers`, `preserveUrl`, visit callbacks). With `always`, a sentinel kept in view while a page drops the props loads them only when it comes into view again (Inertia's re-created observer reloads at once). With SSR, props already on the first page still render the fallback on the server: `loaded` comes from the client's first swap.
- `flashes` only reports flash data that came with a page: `router.flash()` on the client is not covered.
- `poll` is proven by e2e only (`router.poll` needs a DOM), as the rest of `Inertia`.
- `Link` prefetches on `pointerenter` only: no keyboard focus prefetch (not checked against the official adapters).
- `Form`: no `recentlySuccessful`, Precognition, `<select multiple>` (effect/ui's `change` carries one value), nested values (`user.name`, arrays of objects: the values are flat; `transform` can nest what is sent). `setError` is the `errors` prop, not a call: the owner keeps them in its Model, the form can't drop them (`clearErrors`, `reset` and a submit clear the server's only).
- `Form` state exposes accessors (`value(name)`, `error(name)`), not records: a record in a headless component's parts makes effect/ui infer its requirements as `unknown`.
- With `errorDialog: false`, a fire-and-forget `Visit`/`Link` that hits a non-Inertia error shows nothing: its error is ignored.
- Upload progress is proven by e2e with an 8 MB file on localhost; small uploads may finish before a progress render.
- SSR: effect/ui's `htmlAttributes`/`bodyAttributes` (`HtmlHead.lang`…) are dropped: Inertia's `{ head, body }` has no place for them.
- SSR fallback proven by e2e with an unreachable SSR server only; a render failure (`SsrError` → `createServer`'s 500) by unit test, not in a browser.
- Hydration of the root itself (BigInt props kept in its state) is proven by unit test only: it has no nodes of its own, the e2e can't tell it apart.
- `router.clearHistory()`/`decryptHistory()` (client side) not wrapped: the server's `clearHistory` covers logout.
- `Inertia.layer` starts core's router and progress bar for good: core has no teardown for either, so building the layer twice (HMR, a second app) stacks a second set of progress listeners.
- SSR sends the props twice: in `<script data-page>` and in the root's effect/ui state (`<script data-state>`). A large page weighs about twice its props in HTML.
- `.d.ts` keep `.ts` import paths: fine with `moduleResolution: Bundler`, not checked under NodeNext (`@inertiajs/core`'s own types fail there).
- The root element's id is fixed to `app` (`<script data-page="app">`, `#app`): a server's custom `RootID`/`<x-inertia::app id>` is not followed.
- Not on npm, by choice: the [community adapters](https://inertiajs.com/docs/v3/installation/community-adapters) listing asks for a release on the registry.
- Not wrapped: optimistic updates, view transitions, remembered state (`router.remember`/`restore`); core's own history state still works.
- `e2e:examples` is not in CI (it needs Go or a container runtime); run by hand.
