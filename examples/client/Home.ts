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
