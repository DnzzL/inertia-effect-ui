import { Schema } from "effect";
import { Html } from "effect/ui/html";

// The persistent layout of every page: its notes box keeps what was typed
// across visits, the screen in `page` changes.
export const Layout = Html.component({
	name: "Layout",
	props: Schema.Struct({ appName: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	slots: ["page"],
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div.children(
			h.header.children(h.input.attr("aria-label", "Notes").attr("placeholder", `${h.props.appName} notes`)),
			h.slots.page,
		),
});
