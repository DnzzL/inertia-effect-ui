import { parsePage, stringifyPage } from "@inertiajs/core/json";
import { Effect, Option, Result, Schema, SchemaGetter, Stream } from "effect";
import { type Component, Head, type Renderer, Subscription, UiSchema, type View } from "effect/ui";
import { BrowserHost, Html, HtmlHydrate } from "effect/ui/html";
import { Inertia, type Page } from "./inertia.ts";

/** A component that renders a page, with props the server doesn't send fixed here. */
export interface Screen<in out P, out R> {
	readonly component: Component.Mountable<P, any, R>;
	readonly fixed: Partial<P>;
}

type Entry = Component.Mountable<any, any, any> | Screen<any, any>;

type RequirementsOf<E> =
	E extends Screen<any, infer R>
		? R
		: E extends Component.Mountable<any, any, infer R>
			? R
			: never;

// Opaque here; each screen's props Schema decodes them. Encoded as core
// writes a page, BigInts as {"$bigint": "…"}: the server's state is JSON and
// the client hydrates it.
const PageProps = Schema.Unknown.pipe(
	Schema.decodeTo(Schema.Record(Schema.String, Schema.Unknown), {
		decode: SchemaGetter.transform((json) => parsePage(JSON.stringify(json)).props),
		encode: SchemaGetter.transform((props) => JSON.parse(stringifyPage({ props } as Page))),
	}),
);

const CurrentPage = Schema.Struct({
	component: Schema.String,
	url: Schema.String,
	props: PageProps,
});

const AppProps = Schema.Struct({ page: Schema.optional(CurrentPage) });

/** An app `make` built, `R` what its screens need. */
export type App<R> = Component.Members<
	"InertiaApp",
	typeof AppProps.Type,
	any,
	any,
	any,
	R,
	any,
	any
> &
	BrowserHost.HtmlRoot<any>;

const AppMessage = UiSchema.TaggedEnum({
	Swapped: { page: CurrentPage, preserveState: Schema.Boolean },
});

/**
 * `component` renders the page `name`; `fixed` fills the props the server
 * doesn't send, such as a mode shared by two pages.
 */
export const screen = <P, E, R>(
	component: Component.Mountable<P, E, R>,
	fixed: Partial<P>,
): Screen<P, R> => ({ component, fixed });

/** Options of `make`. */
export interface Options {
	/**
	 * Inertia's title callback: maps the title the screen sets, `""` when it
	 * sets none, with the current page (props undecoded). `""` sets no title.
	 */
	readonly title?: (
		title: string,
		page: { readonly component: string; readonly url: string; readonly props: Record<string, unknown> },
	) => string;
}

/**
 * The root of an Inertia app: follows `Inertia.swaps` and renders the screen
 * mapped to `page.component`, with `page.props` decoded by the screen's props
 * Schema. A swap without preserveState mounts the screen anew (fresh state),
 * as the official adapters do, but the first one, the current page again,
 * doesn't. An unknown component or props that don't decode render an alert
 * saying so, not a crash. Its `page` prop renders that page before the first
 * swap: the server render has no swaps. `options.title` maps the document's
 * title, as Inertia's title callback.
 */
export const make = <const S extends Record<string, Entry>>(screens: S, options: Options = {}) =>
	Html.component({
		name: "InertiaApp",
		model: Schema.Struct({
			page: Schema.NullOr(CurrentPage),
			generation: Schema.Number,
			swapped: Schema.Boolean,
		}),
		props: AppProps,
		message: AppMessage,
		restore: false,
	}).make({
		init: ($) => ({ page: $.props.page ?? null, generation: 0, swapped: false }),
		update: {
			Swapped: ($, { page, preserveState }) =>
				$.evolve({
					page,
					generation:
						preserveState || !$.model.swapped ? $.model.generation : $.model.generation + 1,
					swapped: true,
				}),
		},
		head: ({ model }) => {
			const { title } = options;
			if (title === undefined || model.page === null) return [];
			const page = model.page;
			return [Head.reduce((below) => ({ title: title(below.title ?? "", page) || undefined }))];
		},
		subscriptions: () => [
			Subscription.make(
				"inertia/swaps",
				Stream.unwrap(Effect.map(Inertia, (i) => i.swaps)).pipe(
					Stream.map(({ page, preserveState }) =>
						AppMessage.Swapped({
							page: { component: page.component, url: page.url, props: page.props },
							preserveState,
						}),
					),
				),
			),
		],
		view: (h, { page, generation }) => {
			// Before the first swap, which the replayed current page sends at once.
			if (page === null) return h.div;
			const entry: Entry | undefined = Object.hasOwn(screens, page.component)
				? screens[page.component]
				: undefined;
			if (entry === undefined)
				return h.p.attr("role", "alert").children(`Unknown page: ${page.component}`);
			const { component, fixed } =
				"fixed" in entry ? entry : { component: entry, fixed: {} };
			const props = Schema.decodeUnknownResult(component.props)({
				...page.props,
				...fixed,
			});
			if (Result.isFailure(props))
				return h.p
					.attr("role", "alert")
					.children(`Invalid props for ${page.component}: ${props.failure.message}`);
			return component(h, {
				key: String(generation),
				props: props.success,
			}) as View.Child<typeof AppMessage.Type, RequirementsOf<S[keyof S]>>;
		},
	});

// The effect/ui state `render` puts beside the server's HTML.
const readState = () => {
	const script = document.querySelector(`script[data-state="app"]`);
	try {
		return script?.textContent ? (JSON.parse(script.textContent) as Renderer.State) : undefined;
	} catch {
		return undefined;
	}
};

/**
 * Runs `app` in `#app` on the current page: hydrates the server's
 * HTML when the element is `data-server-rendered` with its state
 * (`render` from `inertia-effect-ui/server`), else renders it. A page the SSR
 * server failed on comes without them and renders on the client.
 */
export const mount = <R>(app: App<R>) => {
	const container = document.getElementById("app");
	if (container === null) throw new Error("InertiaApp.mount: no element #app");
	// The current page: the router replays it as the first swap.
	const props = Effect.flatMap(Inertia, (i) => Stream.runHead(i.swaps)).pipe(
		Effect.map((swap) => ({ page: Option.getOrThrow(swap).page })),
	);
	const state = container.dataset["serverRendered"] === "true" ? readState() : undefined;
	if (state !== undefined) return HtmlHydrate.hydrate(app, props, container, state);
	// Server HTML without a usable state: render over it.
	container.replaceChildren();
	return BrowserHost.mount(app, props, container);
};
