import { Effect, Queue, Schema, Stream } from "effect";
import { Command, Mount, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Inertia } from "./inertia.ts";

const PageId = Schema.NullOr(Schema.Union([Schema.String, Schema.Number]));
const Side = Schema.Literals(["previous", "next"]);
type Side = typeof Side.Type;

const ScrollMessage = UiSchema.TaggedEnum({
	/** The scroll prop of a page swapped in. */
	Synced: { pageName: Schema.String, previousPage: PageId, nextPage: PageId, reset: Schema.Boolean },
	Seen: { side: Side, visible: Schema.Boolean },
	Clicked: { side: Side },
	/** A page loaded; `page` is the next one to load on that side. */
	Loaded: { side: Side, page: PageId },
	Failed: { side: Side },
});

const sideKey = (side: Side) => (side === "next" ? "nextPage" : "previousPage");

// Loads one more page of a scroll prop, as core's useInfiniteScroll does: a
// partial reload of the prop with the page in the query, the URL kept, and
// the merge intent the server answers with mergeProps or prependProps.
// Interrupted (the list unmounts) → the request is cancelled.
export class ScrollLoad extends Command.Service<ScrollLoad>()("inertia/ScrollLoad", {
	args: {
		data: Schema.String,
		side: Side,
		pageName: Schema.String,
		page: Schema.Union([Schema.String, Schema.Number]),
	},
	success: ScrollMessage,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const inertia = yield* Inertia;
			return ({ data, side, pageName, page }) =>
				inertia
					.reload({
						only: [data],
						data: { [pageName]: page },
						preserveUrl: true,
						preserveErrors: true,
						headers: {
							"X-Inertia-Infinite-Scroll-Merge-Intent": side === "previous" ? "prepend" : "append",
						},
					})
					.pipe(
						Effect.map((loaded) =>
							ScrollMessage.Loaded({
								side,
								page: (loaded.scrollProps?.[data]?.[sideKey(side)] as typeof PageId.Type) ?? null,
							}),
						),
						Effect.orElseSucceed(() => ScrollMessage.Failed({ side })),
					);
		}),
	);
}

const Model = Schema.Struct({
	// null until the first swap says where the list stands.
	pageName: Schema.NullOr(Schema.String),
	previousPage: PageId,
	nextPage: PageId,
	loading: Schema.NullOr(Side),
	visible: Schema.Struct({ previous: Schema.Boolean, next: Schema.Boolean }),
});

// What to load on `side`: nothing while a load runs or when there is no page.
const loadArgs = (data: string, model: typeof Model.Type, side: Side) => {
	const page = model[sideKey(side)];
	return model.loading !== null || model.pageName === null || page === null
		? null
		: { data, side, pageName: model.pageName, page };
};

// Reports whether the element is in the viewport, each time that changes.
const Watch = Mount.makeStream("inertia/ScrollWatch", {}, (node: Element) =>
	Stream.callback<boolean>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const observer = new IntersectionObserver((entries) => {
					for (const entry of entries) Queue.offerUnsafe(queue, entry.isIntersecting);
				});
				observer.observe(node);
				return observer;
			}),
			(observer) => Effect.sync(() => observer.disconnect()),
		),
	),
);

/**
 * A list fed page by page from a scroll prop (`Inertia::scroll()`):
 * `InfiniteScroll(h, { props: { data: "posts" }, view: (scroll) => [
 * scroll.button(h.button, "previous"), ...items, scroll.sentinel(h.div, "next")] })`.
 * Headless: the screen draws the items from its own props, which core merges
 * (appends the next page, prepends the previous one). `sentinel` loads the
 * page on its side once it comes into view, and again while it stays there;
 * `button` loads it on click. State: `hasNext`, `hasPrevious`, `loadingNext`,
 * `loadingPrevious`. A response whose scroll prop says `reset` (a reload with
 * `reset: [data]`) starts it over from that page. One load at a time.
 * Requires `ScrollLoad`: the component that draws it provides `ScrollLoad.layer`.
 */
export const InfiniteScroll = Html.component({
	name: "InertiaInfiniteScroll",
	props: Schema.Struct({ data: Schema.String }),
	model: Model,
	message: ScrollMessage,
}).make({
	init: () => ({
		pageName: null,
		previousPage: null,
		nextPage: null,
		loading: null,
		visible: { previous: false, next: false },
	}),
	update: {
		Synced: ($, { pageName, previousPage, nextPage, reset }) =>
			// Later swaps (this list's loads, other reloads) don't move it.
			$.model.pageName === null || reset
				? $.evolve({ pageName, previousPage, nextPage })
				: $.model,
		Seen: ($, { side, visible }) => {
			const model = { ...$.model, visible: { ...$.model.visible, [side]: visible } };
			const args = visible ? loadArgs($.props.data, model, side) : null;
			return args === null
				? $.evolve(model)
				: $.evolve({ ...model, loading: side }).run(ScrollLoad.make(args));
		},
		Clicked: ($, { side }) => {
			const args = loadArgs($.props.data, $.model, side);
			return args === null ? $.model : $.evolve({ loading: side }).run(ScrollLoad.make(args));
		},
		// Still in view: the page was too short to push it out, load on.
		Loaded: ($, { side, page }) => {
			const model = { ...$.model, loading: null, [sideKey(side)]: page };
			const args = model.visible[side] ? loadArgs($.props.data, model, side) : null;
			return args === null
				? $.evolve(model)
				: $.evolve({ ...model, loading: side }).run(ScrollLoad.make(args));
		},
		Failed: ($) => $.evolve({ loading: null }),
	},
	subscriptions: ({ props }) => [
		Subscription.make("inertia/scroll", props.data, (data) =>
			Stream.unwrap(Effect.map(Inertia, (i) => i.swaps)).pipe(
				Stream.map(({ page }) => page.scrollProps?.[data]),
				Stream.filter((scroll) => scroll !== undefined),
				Stream.map((scroll) =>
					ScrollMessage.Synced({
						pageName: scroll.pageName,
						previousPage: scroll.previousPage,
						nextPage: scroll.nextPage,
						reset: scroll.reset,
					}),
				),
			),
		),
	],
	parts: (p, model) => ({
		hasNext: model.nextPage !== null,
		hasPrevious: model.previousPage !== null,
		loadingNext: model.loading === "next",
		loadingPrevious: model.loading === "previous",
		sentinel: p.part<"div", [side: Side]>("div", (div, side) =>
			div.onMount(Watch().pipe(Mount.map((visible) => ScrollMessage.Seen({ side, visible })))),
		),
		button: p.part<"button", [side: Side]>("button", (button, side) =>
			button.attr("type", "button").on("click", ScrollMessage.Clicked({ side })),
		),
	}),
});
