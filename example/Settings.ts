import { Schema } from "effect";
import { Component, Head, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Link, Prefetch, Visit } from "../src/index.ts";

const SECTIONS = [
	["/settings/account", "Account"],
	["/settings/notifications", "Notifications"],
	["/settings/help", "Help"],
] as const;

const LayoutMessage = UiSchema.TaggedEnum({ ClickedPin: {} });

// The outer persistent layout of Settings/*: its Model (pinned), its DOM
// (the menu's scroll, the search box's text, focus) survive visits between
// the screens it wraps. `appName` is shared data, in every page's props.
// The menu isn't a `scroll-region`: core resets those on a visit.
export const SettingsLayout = Html.component({
	name: "SettingsLayout",
	props: Schema.Struct({ appName: Schema.String }),
	model: Schema.Struct({ pinned: Schema.Boolean }),
	message: LayoutMessage,
	slots: ["page"],
	restore: false,
}).make({
	init: () => ({ pinned: false }),
	update: { ClickedPin: ($) => $.evolve({ pinned: (p) => !p }) },
	view: (h, { pinned }) =>
		h.div.class("settings").children(
			h.header.children(
				h.strong.children(`${h.props.appName} settings`),
				h.input.attr("aria-label", "Search settings").attr("placeholder", "Search settings"),
				h.button
					.attr("type", "button")
					.attr("aria-pressed", pinned ? "true" : "false")
					.on("click", LayoutMessage.ClickedPin())
					.children(pinned ? "Unpin menu" : "Pin menu"),
				// Out to a screen without layouts: this one unmounts.
				Link(h, { key: "login", props: { href: "/login" }, view: (link) => link.root(h.a).children("Log in") }),
			),
			h.nav
				.attr("aria-label", "Settings menu")
				.style({ height: "120px", overflow: "auto", border: "1px solid #ccc" })
				.children(
					// The sections last: reaching them scrolls the menu.
					h.ul.children(
						...Array.from({ length: 30 }, (_, i) => h.li.key(`more-${i}`).children(`More ${i + 1}`)),
						...SECTIONS.map(([href, label]) =>
							h.li.key(href).children(
								Link(h, { key: href, props: { href }, view: (link) => link.root(h.a).children(label) }),
							),
						),
					),
				),
			h.div.children(h.slots.page),
		),
}).pipe(Component.provide([Visit.layer, Prefetch.layer]));

const GroupMessage = UiSchema.TaggedEnum({ ClickedExpand: {} });

// The inner layout of Account and Notifications, nested in SettingsLayout:
// `group` is a fixed prop (`InertiaApp.layout(SettingsGroup, { group })`).
export const SettingsGroup = Html.component({
	name: "SettingsGroup",
	props: Schema.Struct({ group: Schema.String }),
	model: Schema.Number,
	message: GroupMessage,
	slots: ["page"],
	restore: false,
}).make({
	init: () => 0,
	update: { ClickedExpand: ($) => $.model + 1 },
	view: (h, expanded) =>
		h.section.attr("aria-label", `${h.props.group} group`).children(
			h.h2.children(h.props.group),
			h.button
				.attr("type", "button")
				.on("click", GroupMessage.ClickedExpand())
				.children(`Expanded ${expanded} times`),
			h.slots.page,
		),
});

// A settings screen: a title and a draft, typed text that a remount drops.
export const settingsScreen = (title: string) =>
	Html.component({
		name: `Settings${title}`,
		props: Schema.Struct({}),
		model: Schema.Struct({}),
		message: Schema.Never,
		restore: false,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		head: () => [Head.title(title)],
		view: (h) =>
			h.main.children(h.h1.children(title), h.input.attr("aria-label", `${title} draft`)),
	});
