import { Schema } from "effect";
import { Component, Head } from "effect/ui";
import { Html } from "effect/ui/html";
import { Form, FormSubmit, Link, Prefetch, Visit } from "inertia-effect-ui";

const FIELDS = [
	["name", "Name"],
	["email", "Email"],
] as const;

// Contact: the server validates, redirects back with props.errors on failure,
// to / on success.
export const Contact = Html.component({
	name: "Contact",
	props: Schema.Struct({ appName: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: () => [Head.title("Contact")],
	view: (h) =>
		h.main.children(
			h.h1.children("Contact"),
			Form(h, {
				props: { action: "/contact", defaults: { name: "", email: "" } },
				view: (form) =>
					form.root(h.form.attr("aria-label", "Contact")).children(
						...FIELDS.map(([name, label]) =>
							h.div.children(
								form.field(h.input.attr("aria-label", label), name),
								form.error(name) !== undefined &&
									h.p.attr("role", "alert").children(form.error(name)),
							),
						),
						h.button
							.attr("type", "submit")
							.attr("disabled", form.processing ? "" : undefined)
							.children("Send"),
					),
			}),
			Link(h, { props: { href: "/" }, view: (link) => link.root(h.a).children("Home") }),
		),
}).pipe(Component.provide([FormSubmit.layer, Visit.layer, Prefetch.layer]));
