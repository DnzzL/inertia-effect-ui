import { Effect, Schema, Stream } from "effect";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import {
	Form,
	FormSubmit,
	InfiniteScroll,
	Inertia,
	Link,
	Prefetch,
	Reload,
	ScrollLoad,
	Visit,
	WhenVisible,
} from "../src/index.ts";

const FeedMessage = UiSchema.TaggedEnum({
	Flashed: { toast: Schema.String },
	ClickedRefresh: {},
	ClickedReset: {},
});

// Feed/Index: every kind of prop of the protocol's later half. Posts come
// page by page (scroll prop, merged by id); activity and trending are
// deferred, in two groups; suggestions load once scrolled into view
// (WhenVisible); metrics are polled and deep-merged, their views a BigInt;
// categories are a once prop; publishing flashes a toast.
export const FeedScreen = Html.component({
	name: "FeedScreen",
	props: Schema.Struct({
		posts: Schema.Array(Schema.Struct({ id: Schema.Number, title: Schema.String, served: Schema.Number })),
		metrics: Schema.Struct({
			views: Schema.BigInt,
			live: Schema.Struct({ online: Schema.Number, polls: Schema.Number }),
		}),
		categories: Schema.Array(Schema.String),
		// Deferred: undefined until core's reload for their group answers.
		activity: Schema.optional(Schema.Array(Schema.String)),
		trending: Schema.optional(Schema.Array(Schema.String)),
		// Optional: sent only when WhenVisible asks for it.
		suggestions: Schema.optional(Schema.Array(Schema.String)),
	}),
	model: Schema.Struct({ toast: Schema.NullOr(Schema.String) }),
	message: FeedMessage,
	restore: false,
}).make({
	init: () => ({ toast: null }),
	update: {
		Flashed: ($, { toast }) => $.evolve({ toast }),
		// Posts sent again are matched by id (matchPropsOn), not appended twice.
		ClickedRefresh: ($) => $.run(Reload.make({ only: ["posts"] }).pipe(Command.asNoop)),
		// X-Inertia-Reset: replaced, not merged; the list starts over.
		ClickedReset: ($) =>
			$.run(Reload.make({ only: ["posts"], reset: ["posts"] }).pipe(Command.asNoop)),
	},
	subscriptions: () => [
		Subscription.make(
			"flash",
			Stream.unwrap(Effect.map(Inertia, (i) => i.flashes)).pipe(
				Stream.filter((flash) => typeof flash["toast"] === "string"),
				Stream.map((flash) => FeedMessage.Flashed({ toast: String(flash["toast"]) })),
			),
		),
		// While the screen is up.
		Subscription.make(
			"metrics",
			Stream.unwrap(Effect.map(Inertia, (i) => i.poll("1 second", { only: ["metrics"] }))),
		),
	],
	view: (h, { toast }) => {
		const { posts, metrics, categories, activity, trending, suggestions } = h.props;
		const list = (label: string, items: ReadonlyArray<string> | undefined) =>
			h.section.attr("aria-label", label).children(
				h.h2.children(label),
				items === undefined
					? h.p.attr("role", "status").children(`Loading ${label.toLowerCase()}…`)
					: h.ul.children(...items.map((item) => h.li.key(item).children(item))),
			);
		return h.main.class("card wide").children(
			h.header.children(
				h.h1.children("Feed"),
				h.button.attr("type", "button").on("click", FeedMessage.ClickedRefresh()).children("Refresh"),
				h.button.attr("type", "button").on("click", FeedMessage.ClickedReset()).children("Reset"),
			),
			toast !== null && h.p.attr("role", "alert").children(toast),
			h.p
				.attr("aria-label", "Metrics")
				.children(`${String(metrics.views)} views · ${metrics.live.online} online · polled ${metrics.live.polls}`),
			h.p.attr("aria-label", "Categories").children(categories.join(", ")),
			list("Activity", activity),
			list("Trending", trending),
			WhenVisible(h, {
				props: { data: "suggestions" },
				view: (visible) =>
					h.div.children(
						list("Who to follow", visible.loaded ? suggestions : undefined),
						!visible.loaded && visible.sentinel(h.div),
					),
			}),
			Form(h, {
				props: { action: "/feed/posts", defaults: { title: "" }, resetOnSuccess: true },
				view: (form) =>
					form.root(h.form.attr("aria-label", "Publish")).children(
						form.field(h.input.attr("aria-label", "Title").attr("placeholder", "New post"), "title"),
						h.button.attr("type", "submit").children("Publish"),
					),
			}),
			InfiniteScroll(h, {
				props: { data: "posts" },
				view: (scroll) =>
					h.section.attr("aria-label", "Posts").children(
						scroll.hasPrevious &&
							scroll
								.button(h.button.attr("disabled", scroll.loadingPrevious ? "" : undefined), "previous")
								.children("Load previous"),
						h.ul.children(
							...posts.map((post) =>
								h.li
									.key(String(post.id))
									.style({ minHeight: "150px" })
									.children(`${post.title} (served ${post.served})`),
							),
						),
						scroll.loadingNext && h.p.attr("role", "status").children("Loading more…"),
						scroll.hasNext ? scroll.sentinel(h.div, "next") : h.p.children("The end."),
					),
			}),
			Link(h, { props: { href: "/dashboard" }, view: (link) => link.root(h.a).children("Pages") }),
		);
	},
}).pipe(Component.provide([FormSubmit.layer, Visit.layer, Prefetch.layer, Reload.layer, ScrollLoad.layer]));
