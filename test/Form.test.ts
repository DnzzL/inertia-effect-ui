import { Deferred, Effect, Schema, Stream } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Locator, Play, TestHost } from "effect/ui/testing";
import { expect, test } from "vitest";
import { fakeInertia } from "./fakeInertia.ts";
import {
	Form,
	FormSubmit,
	HttpException,
	ValidationError,
	type Page,
	type VisitEvent,
	type VisitError,
	type VisitInput,
} from "../src/index.ts";

// A user form with a text field and a file field; the form's state is
// printed in <output> so a test reads it as text.
const UserForm = Html.component({
	name: "UserForm",
	props: Schema.Struct({ resetOnSuccess: Schema.optional(Schema.Boolean) }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		Form(h, {
			props: {
				action: "/users",
				method: "put",
				defaults: { name: "Ada", avatar: null },
				errorBag: "createUser",
				invalidateCacheTags: ["users"],
				...(h.props.resetOnSuccess !== undefined
					? { resetOnSuccess: h.props.resetOnSuccess }
					: {}),
			},
			view: (form) =>
				form.root(h.form).children(
					form.field(h.input.attr("aria-label", "Name"), "name"),
					form.field(h.input.attr("type", "file").attr("aria-label", "Avatar"), "avatar"),
					form.error("name") !== undefined && h.p.attr("role", "alert").children(form.error("name")),
					h.output.children(
						JSON.stringify({
							name: form.value("name"),
							avatar: form.value("avatar") instanceof File ? "file" : null,
							processing: form.processing,
							progress: form.progress,
							isDirty: form.isDirty,
							hasErrors: form.hasErrors,
							wasSuccessful: form.wasSuccessful,
							failure:
								form.failure === null
									? null
									: form.failure._tag === "HttpException"
										? form.failure.status
										: form.failure._tag,
						}),
					),
					form.reset(h.button.attr("type", "button")).children("Reset"),
					h.button.attr("type", "submit").children("Save"),
				),
		}),
}).pipe(Component.provide([FormSubmit.layer]));

type P = Play.Play<{}, never, never, { readonly resetOnSuccess?: boolean | undefined }>;

const input = (value: string, files: ReadonlyArray<File> = []) => ({
	value,
	files,
	checked: false,
	composing: false,
	inputType: "insertText",
	selectionStart: null,
	selectionEnd: null,
});

// Each visit plays `script`: what core would report, in order.
const run = (
	script: (gate: Deferred.Deferred<void>) => Stream.Stream<VisitEvent, VisitError>,
	body: (
		play: P,
		gate: Deferred.Deferred<void>,
	) => Effect.Effect<void, unknown, TestHost.TestHost>,
	props: { resetOnSuccess?: boolean } = {},
) => {
	const visits: Array<VisitInput> = [];
	return Effect.gen(function* () {
		const gate = yield* Deferred.make<void>();
		const FakeInertia = fakeInertia({ track: (i) => (visits.push(i), script(gate)) });
		yield* Effect.gen(function* () {
			const play = yield* Play.make(UserForm, props);
			yield* body(play, gate);
		}).pipe(Effect.provide(FakeInertia));
	}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), (e) =>
		Effect.runPromise(e as Effect.Effect<void>).then(() => visits),
	);
};

const state = (play: P) =>
	JSON.parse(Locator.textOf(play.root.get(Locator.tag("output"))));

const submit = (play: P) =>
	play.fire(Locator.tag("form"), "submit", { fields: {}, entries: [] });

const page = {} as Page;
const finished = Stream.make<Array<VisitEvent>>({ _tag: "Finished", page });

test("submits the values with the method, the error bag and preserveState; processing and progress while it runs", async () => {
	const avatar = new File(["png"], "ada.png");
	const visits = await run(
		(gate) =>
			Stream.concat(
				Stream.make<Array<VisitEvent>>({ _tag: "Progressed", percentage: 40 }),
				Stream.fromEffect(Deferred.await(gate)).pipe(Stream.flatMap(() => finished)),
			),
		(play, gate) =>
			Effect.gen(function* () {
				expect(state(play)).toMatchObject({ name: "Ada", isDirty: false, processing: false });
				yield* play.fire(Locator.attr("aria-label", "Name"), "input", input("Grace"));
				yield* play.fire(Locator.attr("aria-label", "Avatar"), "input", input("C:\\fakepath\\ada.png", [avatar]));
				expect(state(play)).toMatchObject({ name: "Grace", avatar: "file", isDirty: true });
				yield* submit(play);
				yield* TestHost.settle;
				expect(state(play)).toMatchObject({ processing: true, progress: 40 });
				// A second submit while one runs is ignored.
				yield* submit(play);
				yield* Deferred.succeed(gate, undefined);
				yield* TestHost.settle;
				expect(state(play)).toMatchObject({
					processing: false,
					progress: null,
					wasSuccessful: true,
					name: "Grace",
					// The File went to the server: not sent again.
					avatar: null,
				});
			}),
	);
	expect(visits).toEqual([
		{
			href: "/users",
			method: "put",
			data: { name: "Grace", avatar },
			errorBag: "createUser",
			invalidateCacheTags: ["users"],
			preserveState: true,
		},
	]);
});

test("validation errors (302 + props.errors, scoped by core to the bag) show per field; the values stay", async () => {
	await run(
		() => Stream.fail(new ValidationError({ errors: { name: "The name is taken." } })),
		(play) =>
			Effect.gen(function* () {
				yield* play.fire(Locator.attr("aria-label", "Name"), "input", input("Bob"));
				yield* submit(play);
				yield* TestHost.settle;
				expect(play.root.get(Locator.attr("role", "alert"))).toBeDefined();
				expect(Locator.textOf(play.root.get(Locator.attr("role", "alert")))).toBe("The name is taken.");
				expect(state(play)).toMatchObject({ name: "Bob", hasErrors: true, processing: false, wasSuccessful: false });
				// Reset: back to the defaults, errors cleared.
				yield* play.click(Locator.text("Reset"));
				expect(state(play)).toMatchObject({ name: "Ada", hasErrors: false, isDirty: false });
			}),
	);
});

test("raw 422 JSON (not an Inertia response): a failure with its status, no field errors", async () => {
	await run(
		() =>
			Stream.fail(
				new HttpException({ status: 422, body: { message: "Invalid", errors: { name: ["taken"] } } }),
			),
		(play) =>
			Effect.gen(function* () {
				yield* submit(play);
				yield* TestHost.settle;
				expect(state(play)).toMatchObject({ failure: 422, hasErrors: false, processing: false });
			}),
	);
});

test("resetOnSuccess: the values go back to the defaults after a success", async () => {
	await run(
		() => finished,
		(play) =>
			Effect.gen(function* () {
				yield* play.fire(Locator.attr("aria-label", "Name"), "input", input("Grace"));
				yield* submit(play);
				yield* TestHost.settle;
				expect(state(play)).toMatchObject({ name: "Ada", wasSuccessful: true });
			}),
		{ resetOnSuccess: true },
	);
});

const PrefsMessage = UiSchema.TaggedEnum({ ClickedCheck: { topics: Schema.Array(Schema.String) } });

// Fields beyond a text <input>, a transform, and the owner's errors (setError):
// the owner keeps them in its Model, here from a check it runs on a click.
const PrefsForm = Html.component({
	name: "PrefsForm",
	model: Schema.Struct({ errors: Schema.Record(Schema.String, Schema.String) }),
	message: PrefsMessage,
	restore: false,
}).make({
	init: () => ({ errors: {} }),
	update: {
		ClickedCheck: ($, { topics }) =>
			$.evolve({ errors: topics.length > 1 ? { topics: "Pick one topic." } : {} }),
	},
	view: (h, model) =>
		Form(h, {
			props: {
				action: "/preferences",
				defaults: { bio: "", timezone: "UTC", newsletter: false, topics: [], theme: "light" },
				errors: model.errors,
				transform: (values) => ({ ...values, bio: String(values["bio"]).trim() }),
			},
			view: (form) =>
				form.root(h.form).children(
					form.field(h.textarea.attr("aria-label", "Bio"), "bio"),
					form.field(h.select.attr("aria-label", "Timezone"), "timezone").children(
						h.option.attr("value", "UTC").children("UTC"),
						h.option.attr("value", "Europe/Paris").children("Paris"),
					),
					form.field(h.input.attr("type", "checkbox").attr("aria-label", "Newsletter"), "newsletter"),
					...["php", "go"].map((topic) =>
						form.field(
							h.input.key(topic).attr("type", "checkbox").attr("value", topic).attr("aria-label", topic),
							"topics",
						),
					),
					...["light", "dark"].map((theme) =>
						form.field(
							h.input.key(theme).attr("type", "radio").attr("value", theme).attr("aria-label", theme),
							"theme",
						),
					),
					h.p.attr("aria-label", "Bio error").children(form.error("bio") ?? ""),
					h.p.attr("aria-label", "Topics error").children(form.error("topics") ?? ""),
					h.button
						.attr("type", "button")
						.on("click", PrefsMessage.ClickedCheck({ topics: form.value("topics") as ReadonlyArray<string> }))
						.children("Check"),
					form.clearErrors(h.button.attr("type", "button"), "bio").children("Clear bio"),
					h.output.children(
						JSON.stringify({
							bio: form.value("bio"),
							timezone: form.value("timezone"),
							newsletter: form.value("newsletter"),
							topics: form.value("topics"),
							theme: form.value("theme"),
							isDirty: form.isDirty,
							hasErrors: form.hasErrors,
						}),
					),
				),
		}),
}).pipe(Component.provide([FormSubmit.layer]));

type Q = Play.Play<
	{ readonly errors: { readonly [x: string]: string } },
	typeof PrefsMessage.Type,
	never,
	{}
>;

const runPrefs = (
	script: Stream.Stream<VisitEvent, VisitError>,
	body: (play: Q) => Effect.Effect<void, unknown, TestHost.TestHost>,
) => {
	const visits: Array<VisitInput> = [];
	return Effect.gen(function* () {
		yield* Effect.gen(function* () {
			yield* body(yield* Play.make(PrefsForm, {}));
		}).pipe(Effect.provide(fakeInertia({ track: (i) => (visits.push(i), script) })));
	}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), (e) =>
		Effect.runPromise(e as Effect.Effect<void>).then(() => visits),
	);
};

const prefs = (play: Q) => JSON.parse(Locator.textOf(play.root.get(Locator.tag("output"))));
const checkbox = (checked: boolean) => ({ ...input("on"), checked });
const label = (play: Q, name: string) => Locator.textOf(play.root.get(Locator.attr("aria-label", name)));

test("textarea, select, checkbox, checkbox group, radio: each holds its value; transform maps what is sent, not the values", async () => {
	const visits = await runPrefs(finished, (play) =>
		Effect.gen(function* () {
			yield* play.fire(Locator.attr("aria-label", "Bio"), "input", input("  Hi  "));
			yield* play.fire(Locator.attr("aria-label", "Timezone"), "change", input("Europe/Paris"));
			yield* play.fire(Locator.attr("aria-label", "Newsletter"), "change", checkbox(true));
			yield* play.fire(Locator.attr("aria-label", "go"), "change", checkbox(true));
			yield* play.fire(Locator.attr("aria-label", "php"), "change", checkbox(true));
			yield* play.fire(Locator.attr("aria-label", "go"), "change", checkbox(false));
			yield* play.fire(Locator.attr("aria-label", "dark"), "change", checkbox(true));
			expect(prefs(play)).toEqual({
				bio: "  Hi  ",
				timezone: "Europe/Paris",
				newsletter: true,
				topics: ["php"],
				theme: "dark",
				isDirty: true,
				hasErrors: false,
			});
			yield* submit(play as never);
			yield* TestHost.settle;
			// The values stay as typed: transform only shapes the request.
			expect(prefs(play)).toMatchObject({ bio: "  Hi  " });
		}),
	);
	expect(visits[0]?.data).toEqual({
		bio: "Hi",
		timezone: "Europe/Paris",
		newsletter: true,
		topics: ["php"],
		theme: "dark",
	});
});

test("the owner's errors (setError) show over the server's; clearErrors clears the server's of the named fields", async () => {
	await runPrefs(
		Stream.fail(new ValidationError({ errors: { bio: "Too long.", topics: "Unknown topic." } })),
		(play) =>
			Effect.gen(function* () {
				yield* submit(play as never);
				yield* TestHost.settle;
				expect(label(play, "Bio error")).toBe("Too long.");
				expect(label(play, "Topics error")).toBe("Unknown topic.");
				yield* play.fire(Locator.attr("aria-label", "go"), "change", checkbox(true));
				yield* play.fire(Locator.attr("aria-label", "php"), "change", checkbox(true));
				yield* play.click(Locator.text("Check"));
				expect(label(play, "Topics error")).toBe("Pick one topic.");
				yield* play.click(Locator.text("Clear bio"));
				expect(label(play, "Bio error")).toBe("");
				expect(prefs(play)).toMatchObject({ hasErrors: true });
				// The owner clears its own: the server's shows again.
				yield* play.fire(Locator.attr("aria-label", "go"), "change", checkbox(false));
				yield* play.click(Locator.text("Check"));
				expect(label(play, "Topics error")).toBe("Unknown topic.");
			}),
	);
});
