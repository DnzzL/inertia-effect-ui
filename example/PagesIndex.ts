import { Schema } from "effect";
import { Command, Component, Head, UiSchema, type View } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { Form, FormSubmit, Link, Prefetch, Reload, Visit } from "../src/index.ts";

interface PageNode {
	readonly id: string;
	readonly title: string;
	readonly children: ReadonlyArray<PageNode>;
}
const PageNode: Schema.Codec<PageNode> = Schema.Struct({
	id: Schema.String,
	title: Schema.String,
	children: Schema.Array(Schema.suspend(() => PageNode)),
});

export const IndexMessage = UiSchema.TaggedEnum({
	ClickedLogout: {},
	ClickedRefresh: {},
	ClickedTrash: { id: Schema.String },
	ClickedLoadStats: {},
	ClickedCancelStats: {},
});

export const PagesIndexNoDeps = Html.component({
	name: "PagesIndex",
	props: Schema.Struct({
		workspace: Schema.Struct({ slug: Schema.String, name: Schema.String }),
		pages: Schema.Array(PageNode),
		// Always sent, even in a partial reload.
		auth: Schema.Struct({ name: Schema.String }),
		// Optional: the server sends it only when a partial reload asks for it.
		stats: Schema.optional(Schema.Struct({ count: Schema.Number })),
	}),
	model: Schema.Struct({}),
	message: IndexMessage,
	restore: false,
}).make({
	init: () => ({}),
	head: () => [
		Head.title("Pages"),
		HtmlHead.meta({ name: "description", content: "Your pages", key: "description" }),
	],
	update: {
		ClickedLogout: ($) =>
			$.run(Visit.make({ href: "/logout", method: "post" }).pipe(Command.asNoop)),
		// Partial reload: only `pages` and the nested `workspace.name` are asked
		// for (X-Inertia-Partial-Data), core merges them into the current props;
		// the history entry is replaced instead of pushed.
		ClickedRefresh: ($) =>
			$.run(
				Visit.make({
					href: `/w/${$.props.workspace.slug}/pages`,
					method: "get",
					only: ["pages", "workspace.name"],
					replace: true,
				}).pipe(Command.asNoop),
			),
		// The optional prop, slow: async, cancellable, `h.isRunning(Reload)` meanwhile.
		ClickedLoadStats: ($) => $.run(Reload.make({ only: ["stats"] }).pipe(Command.asNoop)),
		ClickedCancelStats: ($) => $.run(Command.interrupt(Reload)),
		ClickedTrash: ($, { id }) =>
			$.run(
				Visit.make({
					href: `/w/${$.props.workspace.slug}/pages/${id}`,
					method: "delete",
				}).pipe(Command.asNoop),
			),
	},
	view: (h) => {
		const { workspace, pages, auth, stats } = h.props;
		const node = (page: PageNode): View.Content<typeof IndexMessage.Type> =>
			h.li.key(page.id).children(
				h.span.children(page.title),
				" ",
				h.button
					.attr("type", "button")
					.attr("aria-label", `Trash ${page.title}`)
					.on("click", IndexMessage.ClickedTrash({ id: page.id }))
					.children("Trash"),
				page.children.length > 0 && h.ul.children(...page.children.map(node)),
			);
		return h.main.class("card wide").children(
			h.header.children(
				h.h1.children(workspace.name),
				h.button
					.attr("type", "button")
					.on("click", IndexMessage.ClickedRefresh())
					.children("Refresh"),
				h.button
					.attr("type", "button")
					.on("click", IndexMessage.ClickedLogout())
					.children("Log out"),
			),
			h.p.attr("aria-label", "Signed in as").children(`Signed in as ${auth.name}`),
			h.section.attr("aria-label", "Stats").children(
				h.isRunning(Reload)
					? [
							h.span.attr("role", "status").children("Loading stats… "),
							h.button
								.attr("type", "button")
								.on("click", IndexMessage.ClickedCancelStats())
								.children("Cancel"),
						]
					: [
							stats !== undefined && h.span.children(`${stats.count} ${stats.count === 1 ? "page" : "pages"} `),
							h.button
								.attr("type", "button")
								.on("click", IndexMessage.ClickedLoadStats())
								.children("Load stats"),
						],
			),
			// Prefetched on hover, kept a minute; adding a page invalidates it.
			Link(h, {
				key: "profile",
				props: { href: "/profile", prefetch: "hover", cacheFor: "1m", cacheTags: ["profile"] },
				view: (link) => link.root(h.a).children("Profile"),
			}),
			" ",
			Link(h, { key: "feed", props: { href: "/feed" }, view: (link) => link.root(h.a).children("Feed") }),
			// A success redirects back (302 → GET): the new tree is in the next
			// page, and resetOnSuccess empties the field.
			Form(h, {
				props: {
					action: `/w/${workspace.slug}/pages`,
					defaults: { title: "" },
					resetOnSuccess: true,
					invalidateCacheTags: ["profile"],
				},
				view: (form) =>
					form.root(h.form.attr("aria-label", "New page")).children(
						form.field(h.input.attr("aria-label", "Title").attr("placeholder", "Page title"), "title"),
						h.button.attr("type", "submit").children("Create page"),
						// Live region always there, so the success is announced.
						h.p.class("toast").attr("aria-live", "polite").children(form.wasSuccessful ? "Page created" : ""),
						form.error("title") !== undefined &&
							h.p.class("error").attr("role", "alert").children(form.error("title")),
					),
			}),
			h.ul.attr("aria-label", "Pages").children(...pages.map(node)),
		);
	},
});

export const PagesIndex = PagesIndexNoDeps.pipe(
	Component.provide([FormSubmit.layer, Visit.layer, Prefetch.layer, Reload.layer]),
);
