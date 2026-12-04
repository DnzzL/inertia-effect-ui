import { Effect, Schema, Stream } from "effect";
import type { RequestPayload } from "@inertiajs/core";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { defined, HttpException, Inertia, NetworkError, type VisitInput } from "./inertia.ts";

// A File goes to core as is: a File in the data makes it send FormData.
// A string array is a checkbox group's.
const FormValue = Schema.Union([
	Schema.String,
	Schema.Boolean,
	Schema.Array(Schema.String),
	Schema.instanceOf(File),
	Schema.Null,
]);
const Values = Schema.Record(Schema.String, FormValue);
const Errors = Schema.Record(Schema.String, Schema.String);
type Values = typeof Values.Type;
// A function, not data: the props of a child aren't encoded.
const Transform = Schema.declare(
	(u): u is (values: Values) => Readonly<Record<string, unknown>> => typeof u === "function",
);
const Failure = Schema.Union([HttpException, NetworkError]);

const Outcome = UiSchema.TaggedEnum({
	Succeeded: {},
	Invalid: { errors: Errors },
	Failed: { failure: Failure },
	Cancelled: {},
});

const FormMessage = UiSchema.TaggedEnum({
	Changed: { name: Schema.String, value: FormValue },
	Submitted: {},
	ClickedReset: {},
	ClickedClearErrors: { names: Schema.Array(Schema.String) },
	Progressed: { percentage: Schema.Number },
	Finished: { outcome: Outcome },
});

// The submit of a Form: the visit's progress, then how it ended. Interrupted
// (the form unmounts) → the request is cancelled.
export class FormSubmit extends Command.Service<FormSubmit>()("inertia/FormSubmit", {
	args: {
		href: Schema.String,
		method: Schema.Literals(["post", "put", "patch", "delete"]),
		data: Schema.Record(Schema.String, Schema.Unknown),
		errorBag: Schema.optional(Schema.String),
		preserveScroll: Schema.optional(Schema.Boolean),
		forceFormData: Schema.optional(Schema.Boolean),
		invalidateCacheTags: Schema.optional(Schema.Array(Schema.String)),
	},
	success: FormMessage,
	stream: true,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const inertia = yield* Inertia;
			return ({ data, ...rest }) =>
				inertia
					.track({
						...defined(rest),
						data: data as RequestPayload,
						// A validation error comes back to this page: keep what was typed.
						preserveState: true,
					} as VisitInput)
					.pipe(
						Stream.map((event) =>
							event._tag === "Progressed"
								? FormMessage.Progressed({ percentage: event.percentage })
								: FormMessage.Finished({ outcome: Outcome.Succeeded() }),
						),
						Stream.catchTags({
							ValidationError: ({ errors }) =>
								Stream.succeed(FormMessage.Finished({ outcome: Outcome.Invalid({ errors }) })),
							HttpException: (failure) =>
								Stream.succeed(FormMessage.Finished({ outcome: Outcome.Failed({ failure }) })),
							NetworkError: (failure) =>
								Stream.succeed(FormMessage.Finished({ outcome: Outcome.Failed({ failure }) })),
							VisitCancelled: () =>
								Stream.succeed(FormMessage.Finished({ outcome: Outcome.Cancelled() })),
						}),
					);
		}),
	);
}

// Narrows a builder of several tags to one, by its tag.
const isTag = <N extends { readonly tag: string }, T extends string>(
	node: N,
	tag: T,
): node is Extract<N, { readonly "~Tag"?: T }> => node.tag === tag;

const sameValue = (a: typeof FormValue.Type, b: typeof FormValue.Type) =>
	Array.isArray(a) && Array.isArray(b)
		? a.length === b.length && a.every((v, i) => v === b[i])
		: a === b;
const sameValues = (a: Values, b: Values) =>
	Object.keys({ ...a, ...b }).every((k) => sameValue(a[k] ?? null, b[k] ?? null));

/**
 * A form that submits through Inertia, as `useForm`/`<Form>` do:
 * `Form(h, { props: { action, defaults }, view: (form) =>
 * form.root(h.form).children(form.field(h.input, "email"), ...) })`.
 * Headless: `root` handles the submit, `field` binds an `<input>`,
 * `<textarea>` or `<select>` to a value (a checkbox to a boolean, or to its
 * `value` in a string array; a radio to its `value`; a file input to its
 * first File, emptied after a success), `reset` puts the defaults back and
 * clears the errors, `clearErrors` clears the server's errors of some
 * fields (all without names). `transform` maps the values to what is sent.
 * `errors` are the owner's (Inertia's `setError`), shown over the server's.
 * `view` also reads the state: `value(name)`,
 * `error(name)` (the owner's, else the server's, scoped to `errorBag`), `hasErrors`,
 * `processing`, `progress`
 * (upload, 0–100, or null), `isDirty`, `wasSuccessful`, `failure` (an
 * HttpException, such as a raw 422 JSON or a 500, or a NetworkError).
 * Submits with preserveState, one at a time. Requires `FormSubmit`: the
 * component that draws it provides `FormSubmit.layer`.
 */
export const Form = Html.component({
	name: "InertiaForm",
	props: Schema.Struct({
		action: Schema.String,
		method: Schema.optional(Schema.Literals(["post", "put", "patch", "delete"])),
		defaults: Values,
		/** X-Inertia-Error-Bag: errors of this form only, on a page with several. */
		errorBag: Schema.optional(Schema.String),
		/** After a success, the values go back to the defaults. */
		resetOnSuccess: Schema.optional(Schema.Boolean),
		preserveScroll: Schema.optional(Schema.Boolean),
		/** Multipart even without a File. */
		forceFormData: Schema.optional(Schema.Boolean),
		/** After a success, the prefetched pages with these tags are dropped. */
		invalidateCacheTags: Schema.optional(Schema.Array(Schema.String)),
		/** The values → what is sent (the values stay). */
		transform: Schema.optional(Transform),
		/** The owner's errors (`setError`): shown over the server's, the owner clears them. */
		errors: Schema.optional(Errors),
	}),
	model: Schema.Struct({
		values: Values,
		errors: Errors,
		processing: Schema.Boolean,
		progress: Schema.NullOr(Schema.Number),
		wasSuccessful: Schema.Boolean,
		failure: Schema.NullOr(Failure),
	}),
	message: FormMessage,
	// Files can't go to history.
	restore: false,
}).make({
	init: ($) => ({
		values: $.props.defaults,
		errors: {},
		processing: false,
		progress: null,
		wasSuccessful: false,
		failure: null,
	}),
	update: {
		Changed: ($, { name, value }) => $.evolve({ values: { ...$.model.values, [name]: value } }),
		Submitted: ($) => {
			if ($.model.processing) return $.model;
			const { action, method, defaults, resetOnSuccess, transform, errors, ...options } = $.props;
			return $.evolve({
				processing: true,
				progress: null,
				wasSuccessful: false,
				failure: null,
			}).run(
				FormSubmit.make({
					...defined(options),
					href: action,
					method: method ?? "post",
					data: transform === undefined ? $.model.values : transform($.model.values),
				}),
			);
		},
		ClickedReset: ($) => $.evolve({ values: $.props.defaults, errors: {} }),
		ClickedClearErrors: ($, { names }) =>
			$.evolve({
				errors:
					names.length === 0
						? {}
						: Object.fromEntries(Object.entries($.model.errors).filter(([k]) => !names.includes(k))),
			}),
		Progressed: ($, { percentage }) => $.evolve({ progress: percentage }),
		Finished: ($, { outcome }) => {
			const done = { processing: false, progress: null };
			return Outcome.match(outcome, {
				Succeeded: () =>
					$.evolve({
						...done,
						errors: {},
						wasSuccessful: true,
						// A File sent is the server's now: its field empties, so the
						// form isn't dirty and the next submit doesn't send it again.
						values:
							$.props.resetOnSuccess === true
								? $.props.defaults
								: Object.fromEntries(
										Object.entries($.model.values).map(([k, v]) => [
											k,
											v instanceof File ? ($.props.defaults[k] ?? null) : v,
										]),
									),
					}),
				Invalid: ({ errors }) => $.evolve({ ...done, errors }),
				Failed: ({ failure }) => $.evolve({ ...done, failure }),
				Cancelled: () => $.evolve(done),
			});
		},
	},
	parts: (p, model) => ({
		// Accessors, not records: a record in parts makes effect/ui infer R = unknown.
		value: (name: string): typeof FormValue.Type => model.values[name] ?? null,
		error: (name: string): string | undefined => p.props.errors?.[name] ?? model.errors[name],
		hasErrors: Object.keys({ ...model.errors, ...p.props.errors }).length > 0,
		processing: model.processing,
		progress: model.progress,
		isDirty: !sameValues(model.values, p.props.defaults),
		wasSuccessful: model.wasSuccessful,
		failure: model.failure,
		// The server validates, not the browser.
		root: p.part("form", (form) =>
			form.attr("novalidate", "").on("submit", FormMessage.Submitted()),
		),
		// The input's type and value are only known on the finished element.
		field: p.part<"input" | "textarea" | "select", [name: string]>(
			["input", "textarea", "select"],
			(field, name) =>
				field.attr("name", name).forward((node) => {
					const value = model.values[name] ?? null;
					const changed = (value: typeof FormValue.Type) => FormMessage.Changed({ name, value });
					if (isTag(node, "select"))
						return node
							.value(typeof value === "string" ? value : "")
							.on("change", ({ value }) => changed(value));
					if (!isTag(node, "input"))
						return node
							.value(typeof value === "string" ? value : "")
							.on("input", ({ value }) => changed(value));
					// The browser's value of a checkbox without one.
					const own = node.elementAttrs["value"] ?? "on";
					switch (node.elementAttrs["type"]) {
						case "file":
							// A file input can only be emptied: done when the value goes back to null (reset, success).
							return (value instanceof File ? node : node.value("")).on("input", ({ files }) =>
								changed(files[0] ?? null),
							);
						case "checkbox":
							return Array.isArray(value)
								? node
										.checked(value.includes(own))
										.on("change", ({ checked }) =>
											changed(checked ? [...value.filter((v) => v !== own), own] : value.filter((v) => v !== own)),
										)
								: node.checked(value === true).on("change", ({ checked }) => changed(checked));
						case "radio":
							return node.checked(value === own).on("change", () => changed(own));
						default:
							return node
								.value(typeof value === "string" ? value : "")
								.on("input", ({ value }) => changed(value));
					}
				}),
		),
		reset: p.part("button", (button) => button.on("click", FormMessage.ClickedReset())),
		clearErrors: p.part<"button", ReadonlyArray<string>>("button", (button, ...names) =>
			button.on("click", FormMessage.ClickedClearErrors({ names })),
		),
	}),
});
