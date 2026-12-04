import { Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Form, FormSubmit, Link, Prefetch, Visit } from "../src/index.ts";

const asTopics = (value: unknown): ReadonlyArray<string> => (Array.isArray(value) ? value : []);

const failed = (failure: { readonly _tag: string; readonly status?: number } | null) =>
	failure === null
		? null
		: failure._tag === "HttpException"
			? `The request failed (${failure.status}).`
			: "The server can't be reached.";

const ProfileMessage = UiSchema.TaggedEnum({ ClickedCheck: { topics: Schema.Array(Schema.String) } });

const TOPICS = ["php", "go", "rust"];

// Profile/Edit: preferences with a textarea, a select, a checkbox, a checkbox
// group and radios, trimmed by `transform`, checked by this screen (its own
// errors, Inertia's setError); two forms with a `name` field each, kept apart by error bags;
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
		preferences: Schema.Struct({
			bio: Schema.String,
			timezone: Schema.String,
			newsletter: Schema.Boolean,
			topics: Schema.Array(Schema.String),
			theme: Schema.String,
		}),
	}),
	model: Schema.Struct({ errors: Schema.Record(Schema.String, Schema.String) }),
	message: ProfileMessage,
	restore: false,
}).make({
	init: () => ({ errors: {} }),
	update: {
		ClickedCheck: ($, { topics }) =>
			$.evolve({ errors: topics.length > 2 ? { topics: "Pick at most two topics." } : {} }),
	},
	view: (h, model) => {
		const { user, team, pageCount, preferences } = h.props;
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
				key: "preferences",
				props: {
					action: "/preferences",
					defaults: preferences,
					errorBag: "preferences",
					errors: model.errors,
					transform: (values) => ({ ...values, bio: String(values["bio"]).trim() }),
				},
				view: (form) =>
					form.root(h.form.attr("aria-label", "Preferences")).children(
						form.field(h.textarea.attr("aria-label", "Bio"), "bio"),
						form.error("bio") !== undefined &&
							h.p.class("error").attr("role", "alert").children(form.error("bio")),
						form.field(h.select.attr("aria-label", "Timezone"), "timezone").children(
							h.option.attr("value", "UTC").children("UTC"),
							h.option.attr("value", "Europe/Paris").children("Europe/Paris"),
							h.option.attr("value", "America/New_York").children("America/New_York"),
						),
						h.label.children(
							form.field(h.input.attr("type", "checkbox"), "newsletter"),
							" Newsletter",
						),
						h.fieldset.children(
							h.legend.children("Topics"),
							...TOPICS.map((topic) =>
								h.label.key(topic).children(
									form.field(h.input.attr("type", "checkbox").attr("value", topic), "topics"),
									` ${topic}`,
								),
							),
						),
						form.error("topics") !== undefined &&
							h.p.class("error").attr("role", "alert").children(form.error("topics")),
						h.fieldset.children(
							h.legend.children("Theme"),
							...["light", "dark"].map((theme) =>
								h.label.key(theme).children(
									form.field(h.input.attr("type", "radio").attr("value", theme), "theme"),
									` ${theme}`,
								),
							),
						),
						h.button
							.attr("type", "button")
							.on("click", ProfileMessage.ClickedCheck({ topics: [...asTopics(form.value("topics"))] }))
							.children("Check"),
						form.clearErrors(h.button.attr("type", "button")).children("Clear errors"),
						h.button.attr("type", "submit").children("Save preferences"),
						form.wasSuccessful && h.span.attr("role", "status").children(" Saved."),
					),
			}),
			h.p
				.attr("aria-label", "Saved preferences")
				.children(
					`${JSON.stringify(preferences.bio)}, ${preferences.timezone}, newsletter ${preferences.newsletter ? "on" : "off"}, ${preferences.topics.join("+") || "no topics"}, ${preferences.theme}`,
				),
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
