import { Schema } from "effect";
import { Component, Head } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { Form, FormSubmit, Link, Prefetch, Visit } from "../src/index.ts";

const FIELDS = {
	login: [
		["email", "Email", "email"],
		["password", "Password", "password"],
	],
	register: [
		["name", "Name", "text"],
		["email", "Email", "email"],
		["password", "Password", "password"],
		["password_confirmation", "Confirm password", "password"],
	],
} as const;

// Auth/Login and Auth/Register: same form, different fields and target.
// Form keeps the values, processing and the server's errors.
export const AuthScreenNoDeps = Html.component({
	name: "AuthScreen",
	props: Schema.Struct({ mode: Schema.Literals(["login", "register"]) }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	// The document head: the title goes through App's title callback; `key`
	// is Inertia's head-key. Another screen's tags replace these on a visit.
	head: ($) => [
		Head.title($.props.mode === "login" ? "Log in" : "Create an account"),
		HtmlHead.meta({ name: "description", content: `Account: ${$.props.mode}`, key: "description" }),
		HtmlHead.meta({ name: "robots", content: "noindex" }),
	],
	view: (h) => {
		const { mode } = h.props;
		const login = mode === "login";
		return h.main.class("card").children(
			h.h1.children(login ? "Log in" : "Create an account"),
			Form(h, {
				props: {
					action: `/${mode}`,
					defaults: Object.fromEntries(FIELDS[mode].map(([name]) => [name, ""])),
				},
				view: (form) =>
					form
						.root(h.form.attr("aria-label", login ? "Log in" : "Register"))
						.children(
							...FIELDS[mode].map(([name, label, type]) =>
								h.div.class("field").children(
									form.field(
										h.input
											.attr("type", type)
											.attr("aria-label", label)
											.attr("placeholder", label),
										name,
									),
									form.error(name) !== undefined &&
										h.p.class("error").attr("role", "alert").children(form.error(name)),
								),
							),
							h.button
								.attr("type", "submit")
								.attr("disabled", form.processing ? "" : undefined)
								.children(login ? "Log in" : "Create account"),
						),
			}),
			Link(h, {
				props: { href: login ? "/register" : "/login" },
				view: (link) =>
					link
						.root(h.a)
						.children(login ? "Create an account" : "I already have an account"),
			}),
		);
	},
});

export const AuthScreen = AuthScreenNoDeps.pipe(
	Component.provide([FormSubmit.layer, Visit.layer, Prefetch.layer]),
);
