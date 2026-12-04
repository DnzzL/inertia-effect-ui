import { Effect, PubSub, Schema, Stream } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Locator, Play, TestHost } from "effect/ui/testing";
import { expect, test } from "vitest";
import { fakeInertia } from "./fakeInertia.ts";
import { InertiaApp, type Page, type Swap } from "../src/index.ts";

const page = (component: string, props: Record<string, unknown> = {}): Page =>
	({ component, props: { user: "Ada", ...props }, url: "/", version: "v1" }) as unknown as Page;

const Msg = UiSchema.TaggedEnum({ Clicked: {} });

// A layout with local state: a click counter, to see whether a swap keeps it.
// `user` is shared data, `label` a fixed prop.
const layoutNamed = (name: string) =>
	Html.component({
		name,
		props: Schema.Struct({ user: Schema.String, label: Schema.optional(Schema.String) }),
		model: Schema.Number,
		message: Msg,
		slots: ["page"],
		restore: false,
	}).make({
		init: () => 0,
		update: { Clicked: ($) => $.model + 1 },
		view: (h, clicks) =>
			h.section.attr("aria-label", name).children(
				h.button
					.attr("aria-label", `${name} button`)
					.on("click", Msg.Clicked())
					.children(`[${name}${h.props.label ?? ""} ${h.props.user} ${clicks}]`),
				h.slots.page,
			),
	});

const Outer = layoutNamed("Outer");
const Inner = layoutNamed("Inner");
const Other = layoutNamed("Other");

// A screen with a counter too: it remounts on a plain swap.
const screenNamed = (name: string) =>
	Html.component({
		name,
		props: Schema.Struct({}),
		model: Schema.Number,
		message: Msg,
		restore: false,
	}).make({
		init: () => 0,
		update: { Clicked: ($) => $.model + 1 },
		view: (h, clicks) =>
			h.button.attr("aria-label", `${name} button`).on("click", Msg.Clicked()).children(`${name} ${clicks}`),
	});

const A = screenNamed("A");
const B = screenNamed("B");

const run = (
	body: (push: (s: Swap) => Effect.Effect<void, unknown, any>) => Effect.Effect<void, unknown, any>,
) =>
	Effect.gen(function* () {
		const swaps = yield* PubSub.unbounded<Swap>({ replay: 1 });
		const push = (s: Swap) => PubSub.publish(swaps, s).pipe(Effect.asVoid, Effect.andThen(TestHost.settle));
		yield* body(push).pipe(Effect.provide(fakeInertia({ swaps: Stream.fromPubSub(swaps) })));
	}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), (e) => Effect.runPromise(e as Effect.Effect<void>));

const click = (play: { click: (l: Locator.Locator) => Effect.Effect<void, any, any> }, label: string) =>
	play.click(Locator.attr("aria-label", `${label} button`));

test("a layout wraps the screen, its props decoded from the page's with fixed ones over them", () =>
	run((push) =>
		Effect.gen(function* () {
			const App = InertiaApp.make({
				A: InertiaApp.screen(A, {}, { layout: InertiaApp.layout(Outer, { label: ":a" }) }),
			});
			yield* push({ page: page("A"), preserveState: false });
			const play = yield* Play.make(App, {});
			expect(play.root.text()).toBe("[Outer:a Ada 0]A 0");
		}),
	));

test("a layout shared by two screens keeps its state across visits; the screen remounts", () =>
	run((push) =>
		Effect.gen(function* () {
			const App = InertiaApp.make({
				A: InertiaApp.screen(A, {}, { layout: Outer }),
				B: InertiaApp.screen(B, {}, { layout: Outer }),
			});
			yield* push({ page: page("A"), preserveState: false });
			const play = yield* Play.make(App, {});
			yield* click(play, "Outer");
			yield* click(play, "A");
			expect(play.root.text()).toBe("[Outer Ada 1]A 1");
			yield* push({ page: page("B", { user: "Bob" }), preserveState: false });
			expect(play.root.text()).toBe("[Outer Bob 1]B 0");
			yield* push({ page: page("A"), preserveState: false });
			expect(play.root.text()).toBe("[Outer Ada 1]A 0");
		}),
	));

test("nested layouts: the outer one survives when only the inner one changes", () =>
	run((push) =>
		Effect.gen(function* () {
			const App = InertiaApp.make({
				A: InertiaApp.screen(A, {}, { layout: [Outer, Inner] }),
				B: InertiaApp.screen(B, {}, { layout: [Outer, Other] }),
			});
			yield* push({ page: page("A"), preserveState: false });
			const play = yield* Play.make(App, {});
			expect(play.root.text()).toBe("[Outer Ada 0][Inner Ada 0]A 0");
			yield* click(play, "Outer");
			yield* click(play, "Inner");
			yield* push({ page: page("B"), preserveState: false });
			expect(play.root.text()).toBe("[Outer Ada 1][Other Ada 0]B 0");
			yield* push({ page: page("A"), preserveState: false });
			expect(play.root.text()).toBe("[Outer Ada 1][Inner Ada 0]A 0");
		}),
	));

test("another layout at the outer depth remounts it and the ones inside", () =>
	run((push) =>
		Effect.gen(function* () {
			const App = InertiaApp.make({
				A: InertiaApp.screen(A, {}, { layout: [Outer, Inner] }),
				B: InertiaApp.screen(B, {}, { layout: [Other, Inner] }),
			});
			yield* push({ page: page("A"), preserveState: false });
			const play = yield* Play.make(App, {});
			yield* click(play, "Inner");
			yield* push({ page: page("B"), preserveState: false });
			expect(play.root.text()).toBe("[Other Ada 0][Inner Ada 0]B 0");
		}),
	));

test("the default layout applies to screens without one; a screen's own, or null, wins", () =>
	run((push) =>
		Effect.gen(function* () {
			const App = InertiaApp.make(
				{
					A,
					B: InertiaApp.screen(B, {}, { layout: null }),
					C: InertiaApp.screen(A, {}, { layout: Other }),
				},
				{ layout: (name) => (name === "A" ? [Outer, Inner] : Outer) },
			);
			yield* push({ page: page("A"), preserveState: false });
			const play = yield* Play.make(App, {});
			expect(play.root.text()).toBe("[Outer Ada 0][Inner Ada 0]A 0");
			yield* push({ page: page("B"), preserveState: false });
			expect(play.root.text()).toBe("B 0");
			yield* push({ page: page("C"), preserveState: false });
			expect(play.root.text()).toBe("[Other Ada 0]A 0");
		}),
	));

test("a layout whose props don't decode renders an alert, not a crash", () =>
	run((push) =>
		Effect.gen(function* () {
			const App = InertiaApp.make({ A: InertiaApp.screen(A, {}, { layout: Outer }) });
			yield* push({ page: page("A", { user: 42 }), preserveState: false });
			const play = yield* Play.make(App, {});
			expect(play.root.text()).toContain("Invalid props for layout Outer");
		}),
	));
