import { Effect, PubSub, Schema, Stream } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Locator, Play, TestHost } from "effect/ui/testing";
import { expect, test } from "vitest";
import { fakeInertia } from "./fakeInertia.ts";
import { InertiaApp, type Page, type Swap } from "../src/index.ts";

const page = (component: string, props: Record<string, unknown>): Page =>
	({ component, props, url: "/", version: "v1" }) as unknown as Page;

// A screen with local state: a counter, to see whether a swap keeps it.
const Msg = UiSchema.TaggedEnum({ Clicked: {} });
const Greeting = Html.component({
	name: "Greeting",
	props: Schema.Struct({ name: Schema.String, punct: Schema.String }),
	model: Schema.Number,
	message: Msg,
	restore: false,
}).make({
	init: () => 0,
	update: { Clicked: ($) => $.model + 1 },
	view: (h, clicks) =>
		h.button
			.on("click", Msg.Clicked())
			.children(`Hello ${h.props.name}${h.props.punct} ${clicks}`),
});

const App = InertiaApp.make({
	Greeting: InertiaApp.screen(Greeting, { punct: "!" }),
});

// The test drives the router's swaps; visits are not used here.
const run = (body: (push: (s: Swap) => Effect.Effect<void>) => Effect.Effect<void, unknown, any>) =>
	Effect.gen(function* () {
		const swaps = yield* PubSub.unbounded<Swap>({ replay: 1 });
		const push = (s: Swap) => PubSub.publish(swaps, s).pipe(Effect.asVoid);
		const FakeInertia = fakeInertia({ swaps: Stream.fromPubSub(swaps) });
		yield* body(push).pipe(Effect.provide(FakeInertia));
	}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), (e) => Effect.runPromise(e as Effect.Effect<void>));

test("renders the screen mapped to page.component, props decoded by its Schema", () =>
	run((push) =>
		Effect.gen(function* () {
			yield* push({ page: page("Greeting", { name: "Ada" }), preserveState: false });
			const play = yield* Play.make(App, {});
			expect(play.root.text()).toBe("Hello Ada! 0");
		}),
	));

test("unknown component and invalid props: a fallback, not a crash", () =>
	run((push) =>
		Effect.gen(function* () {
			yield* push({ page: page("Nope", {}), preserveState: false });
			const play = yield* Play.make(App, {});
			expect(play.root.text()).toContain("Unknown page: Nope");
			yield* push({ page: page("Greeting", { name: 42 }), preserveState: false });
			yield* TestHost.settle;
			expect(play.root.text()).toContain("Invalid props for Greeting");
		}),
	));

test("preserveState keeps the screen's state; a plain swap remounts it", () =>
	run((push) =>
		Effect.gen(function* () {
			yield* push({ page: page("Greeting", { name: "Ada" }), preserveState: false });
			const play = yield* Play.make(App, {});
			yield* play.click(Locator.tag("button"));
			expect(play.root.text()).toBe("Hello Ada! 1");
			yield* push({ page: page("Greeting", { name: "Bob" }), preserveState: true });
			yield* TestHost.settle;
			expect(play.root.text()).toBe("Hello Bob! 1");
			yield* push({ page: page("Greeting", { name: "Bob" }), preserveState: false });
			yield* TestHost.settle;
			expect(play.root.text()).toBe("Hello Bob! 0");
		}),
	));

test("the page prop renders before any swap; the first swap, that page again, keeps the state", () =>
	run((push) =>
		Effect.gen(function* () {
			const play = yield* Play.make(App, { page: page("Greeting", { name: "Ada" }) });
			expect(play.root.text()).toBe("Hello Ada! 0");
			yield* play.click(Locator.tag("button"));
			yield* push({ page: page("Greeting", { name: "Ada" }), preserveState: false });
			yield* TestHost.settle;
			expect(play.root.text()).toBe("Hello Ada! 1");
		}),
	));
