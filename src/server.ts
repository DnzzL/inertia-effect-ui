import { buildSSRBody, type Page } from "@inertiajs/core";
import { Cause, Effect, Schema, Stream } from "effect";
import { type Html, HtmlServer } from "effect/ui/html";
import { Inertia } from "./inertia.ts";
import type * as InertiaApp from "./InertiaApp.ts";

/** What the SSR server answers `POST /render`, as core's `createServer` sends it. */
export interface Rendered {
	readonly head: Array<string>;
	readonly body: string;
}

/**
 * The server render of a page failed: a screen's view or init threw, or a
 * Layer it provides failed. The SSR server answers 500 and the Inertia server
 * sends the page without SSR: it renders on the client.
 */
export class SsrError extends Schema.TaggedError<SsrError>()("SsrError", {
	component: Schema.String,
	failures: Schema.Array(Schema.Struct({ path: Schema.String, message: Schema.String })),
}) {
	override get message() {
		return `${this.component}: ${this.failures.map((f) => `${f.path}: ${f.message}`).join("; ")}`;
	}
}

// The router doesn't run on the server, and neither do Commands nor
// Subscriptions: the screens only need Inertia to build their Command layers.
const serverInertia = (page: Page) =>
	Effect.provideService(
		Inertia,
		Inertia.of({
			swaps: Stream.make({ page, preserveState: false }),
			flashes: Stream.empty,
			track: () => Stream.die("Inertia: no visit during a server render"),
			visit: () => Effect.die("Inertia: no visit during a server render"),
			reload: () => Effect.die("Inertia: no reload during a server render"),
			prefetch: () => Effect.void,
			flush: () => Effect.void,
			poll: () => Stream.empty,
		}),
	);

/**
 * Renders `page` with `app` (`InertiaApp.make`) for the SSR server: `body`
 * holds the page (`<script data-page="app">`), the HTML in `#app`
 * (`data-server-rendered`) and the state `InertiaApp.mount` hydrates; `head`
 * the screens' `<title>`, meta and link tags. Fails with SsrError if any part
 * failed to render, so the page falls back to a client render.
 *
 * ```ts
 * import createServer from "@inertiajs/core/server";
 * createServer((page) => Effect.runPromise(render(App, page)));
 * ```
 */
export const render = <R>(
	app: InertiaApp.App<R>,
	page: Page,
): Effect.Effect<Rendered, SsrError, Exclude<Exclude<R, Html.Host>, Inertia>> =>
	HtmlServer.renderToHtml(app, { page }).pipe(
		serverInertia(page),
		Effect.flatMap((rendered) =>
			rendered.failures.length > 0
				? Effect.fail(
						new SsrError({
							component: page.component,
							failures: rendered.failures.map((f) => ({
								path: f.path,
								message: Cause.pretty(f.cause),
							})),
						}),
					)
				: Effect.succeed<Rendered>({
						head: rendered.head === "" ? [] : [rendered.head],
						body:
							buildSSRBody("app", page, rendered.html) +
							`<script type="application/json" data-state="app">${HtmlServer.serializeState(rendered.state)}</script>`,
					}),
		),
	);
