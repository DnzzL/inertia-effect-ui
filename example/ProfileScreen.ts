import { Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { Form, FormSubmit, Link, Prefetch, Visit } from "../src/index.ts";

const failed = (failure: { readonly _tag: string; readonly status?: number } | null) =>
	failure === null
		? null
		: failure._tag === "HttpException"
			? `The request failed (${failure.status}).`
			: "The server can't be reached.";

// Profile/Edit: two forms with a `name` field each, kept apart by error bags;
// an avatar upload with its progress; a save the server answers with a raw
// 422 JSON; links to a 500 and to a moved page (409 X-Inertia-Redirect).
export const ProfileScreen = Html.component({
	name: "ProfileScreen",
	props: Schema.Struct({
		user: Schema.Struct({
			name: Schema.String,
			avatar: Schema.NullOr(Schema.Struct({ name: Schema.String, size: Schema.Number })),
		}),
		team: Schema.String,
		pageCount: Schema.Number,
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const { user, team, pageCount } = h.props;
		return h.main.class("card wide").children(
			h.h1.children("Profile"),
			h.p.attr("aria-label", "Page count").children(`${pageCount} pages in your workspace`),
			h.p.attr("aria-label", "Current avatar").children(
				user.avatar === null ? "No avatar" : `${user.avatar.name} (${user.avatar.size} bytes)`,
			),
			Form(h, {
				key: "profile",
				props: {
					action: "/profile",
					defaults: { name: user.name, avatar: null },
					errorBag: "profile",
				},
				view: (form) =>
					form.root(h.form.attr("aria-label", "Profile")).children(
						form.field(h.input.attr("aria-label", "Name"), "name"),
						form.error("name") !== undefined &&
							h.p.class("error").attr("role", "alert").children(form.error("name")),
						form.field(h.input.attr("type", "file").attr("aria-label", "Avatar"), "avatar"),
						form.progress !== null &&
							h.progress.attr("max", "100").attr("value", String(form.progress)),
						h.button
							.attr("type", "submit")
							.attr("disabled", form.processing ? "" : undefined)
							.children("Save profile"),
						form.reset(h.button.attr("type", "button")).children("Reset"),
						form.isDirty && h.span.children(" Unsaved changes"),
						form.wasSuccessful && h.span.attr("role", "status").children(" Saved."),
					),
			}),
			Form(h, {
				key: "team",
				props: { action: "/team", defaults: { name: team }, errorBag: "team" },
				view: (form) =>
					form.root(h.form.attr("aria-label", "Team")).children(
						form.field(h.input.attr("aria-label", "Team name"), "name"),
						form.error("name") !== undefined &&
							h.p.class("error").attr("role", "alert").children(form.error("name")),
						h.button.attr("type", "submit").children("Save team"),
					),
			}),
			Form(h, {
				key: "strict",
				props: { action: "/profile/strict", defaults: {} },
				view: (form) =>
					form.root(h.form.attr("aria-label", "Strict")).children(
						h.button.attr("type", "submit").children("Save strictly"),
						form.failure !== null &&
							h.p.class("error").attr("role", "alert").children(failed(form.failure)),
					),
			}),
			// The server answers 409 + X-Inertia-Redirect: core follows it, the submit succeeds.
			Form(h, {
				key: "moved",
				props: { action: "/old-profile", defaults: {} },
				view: (form) =>
					form.root(h.form.attr("aria-label", "Old address")).children(
						h.button.attr("type", "submit").children("Save at the old address"),
						form.wasSuccessful && h.span.attr("role", "status").children(" Saved."),
						form.failure !== null &&
							h.p.class("error").attr("role", "alert").children(failed(form.failure)),
					),
			}),
			h.nav.children(
				Link(h, { key: "pages", props: { href: "/dashboard" }, view: (link) => link.root(h.a).children("Pages") }),
				" ",
				Link(h, { key: "crash", props: { href: "/crash" }, view: (link) => link.root(h.a).children("Crash") }),
				" ",
				Link(h, {
					key: "old",
					props: { href: "/old-profile" },
					view: (link) => link.root(h.a).children("Old profile address"),
				}),
			),
		);
	},
}).pipe(Component.provide([FormSubmit.layer, Visit.layer, Prefetch.layer]));
