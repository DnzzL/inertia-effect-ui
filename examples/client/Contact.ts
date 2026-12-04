import { Schema } from "effect";
import { Component, Head } from "effect/ui";
import { Html } from "effect/ui/html";
import { Form, FormSubmit, Link, Prefetch, Visit } from "inertia-effect-ui";

const FIELDS = [
	["name", "Name"],
	["email", "Email"],
] as const;

// Contact: text inputs, a select, a textarea and a checkbox. The server validates, redirects back with props.errors on failure,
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
				props: {
					action: "/contact",
					defaults: { name: "", email: "", topic: "", message: "", terms: false },
				},
				view: (form) =>
					form.root(h.form.attr("aria-label", "Contact")).children(
						...FIELDS.map(([name, label]) =>
							h.div.children(
								form.field(h.input.attr("aria-label", label), name),
								form.error(name) !== undefined &&
									h.p.attr("role", "alert").children(form.error(name)),
							),
						),
						h.div.children(
							form.field(h.select.attr("aria-label", "Topic"), "topic").children(
								h.option.attr("value", "").children("Choose a topic"),
								h.option.attr("value", "sales").children("Sales"),
								h.option.attr("value", "support").children("Support"),
							),
							form.error("topic") !== undefined && h.p.attr("role", "alert").children(form.error("topic")),
						),
						form.field(h.textarea.attr("aria-label", "Message"), "message"),
						h.div.children(
							h.label.children(form.field(h.input.attr("type", "checkbox"), "terms"), " I accept the terms"),
							form.error("terms") !== undefined && h.p.attr("role", "alert").children(form.error("terms")),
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
