import { Deferred, Effect, PubSub, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";
import { Html } from "effect/ui/html";
import { Locator, Play, TestHost } from "effect/ui/testing";
import { expect, test } from "vitest";
import { fakeInertia } from "./fakeInertia.ts";
import { Reload, WhenVisible, type Page, type ReloadInput, type Swap } from "../src/index.ts";

// TestHost runs no mount body: `play.mounted` sends what the browser's
// IntersectionObserver would. A definition matches by name, so this stand-in
// names the adapter's mount without importing it.
const Visible = Mount.makeStream("inertia/Visible", { args: { buffer: Schema.Number } }, () =>
	Stream.empty as Stream.Stream<boolean>,
);

const dashboard = (props: Record<string, unknown>): Page =>
	({ component: "Dashboard", props, url: "/dashboard", version: "v1" }) as unknown as Page;

const Dashboard = Html.component({
	name: "Dashboard",
	props: Schema.Struct({ always: Schema.Boolean }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		WhenVisible(h, {
			props: {
				data: ["stats", "team.members"],
				params: { data: { range: "week" } },
				buffer: 200,
				always: h.props.always,
			},
			view: (visible) =>
				h.div.children(
					h.p.children(
						[visible.loaded ? "loaded" : "fallback", visible.fetching && "fetching"].filter(Boolean).join(" "),
					),
					// Inertia's default: the sentinel only while there is something to load.
					(h.props.always || !visible.loaded) && visible.sentinel(h.div),
				),
		}),
}).pipe(Component.provide([Reload.layer]));

// Mounts Dashboard on `first`, each reload waiting for the test's answer.
const setup = (first: Page, always: boolean) =>
	Effect.gen(function* () {
		const reloads: Array<ReloadInput> = [];
		const swaps = yield* PubSub.unbounded<Swap>({ replay: 1 });
		const push = (page: Page) => PubSub.publish(swaps, { page, preserveState: true });
		const answers: Array<Deferred.Deferred<Page>> = [];
		yield* push(first);
		const play = yield* Play.make(Dashboard, { always }).pipe(
			Effect.provide(
				fakeInertia({
					swaps: Stream.fromPubSub(swaps),
					reload: (input = {}) =>
						Effect.gen(function* () {
							reloads.push(input);
							const answer = yield* Deferred.make<Page>();
							answers.push(answer);
							return yield* Deferred.await(answer);
						}),
				}),
			),
		);
		yield* TestHost.settle;
		const state = () => Locator.textOf(play.root.get(Locator.tag("p")));
		// The reload's page: swapped in, then the reload ends.
		const answer = (page: Page) =>
			push(page).pipe(
				Effect.andThen(Deferred.succeed(answers.at(-1)!, page)),
				Effect.andThen(TestHost.settle),
			);
		return { play, state, reloads, push, answer };
	});

const run = (body: Effect.Effect<void, unknown, any>) =>
	body.pipe(Effect.scoped, Effect.provide(TestHost.layer()), (e) => Effect.runPromise(e as Effect.Effect<void>));

test("draws the fallback, loads the props once in view, then the content", () =>
	run(
		Effect.gen(function* () {
			const { play, state, reloads, answer } = yield* setup(dashboard({}), false);
			expect(state()).toBe("fallback");
			// The observer's margin is the buffer.
			yield* play.expectMount(Visible({ buffer: 200 }));

			yield* play.mounted(Visible, true);
			expect(state()).toBe("fallback fetching");
			expect(reloads).toEqual([
				{ data: { range: "week" }, only: ["stats", "team.members"], preserveErrors: true },
			]);
			// Out and in again during the load: one load at a time.
			yield* play.mounted(Visible, false);
			yield* play.mounted(Visible, true);
			expect(reloads).toHaveLength(1);

			yield* answer(dashboard({ stats: { count: 3 }, team: { members: [] } }));
			expect(state()).toBe("loaded");
			expect(reloads).toHaveLength(1);
		}),
	));

test("props already on the page: loaded at once, nothing loaded", () =>
	run(
		Effect.gen(function* () {
			const { state, reloads } = yield* setup(dashboard({ stats: { count: 3 }, team: { members: [] } }), false);
			expect(state()).toBe("loaded");
			expect(reloads).toEqual([]);
		}),
	));

test("a load that brings nothing still ends the fallback (no retry loop)", () =>
	run(
		Effect.gen(function* () {
			const { play, state, reloads, answer } = yield* setup(dashboard({}), false);
			yield* play.mounted(Visible, true);
			yield* answer(dashboard({}));
			expect(state()).toBe("loaded");
			expect(reloads).toHaveLength(1);
		}),
	));

test("always: loads again each time it comes into view, the content kept meanwhile", () =>
	run(
		Effect.gen(function* () {
			const loaded = dashboard({ stats: { count: 3 }, team: { members: [] } });
			const { play, state, reloads, answer } = yield* setup(loaded, true);
			expect(state()).toBe("loaded");
			yield* play.mounted(Visible, true);
			expect(state()).toBe("loaded fetching");
			yield* answer(loaded);
			expect(state()).toBe("loaded");
			yield* play.mounted(Visible, false);
			yield* play.mounted(Visible, true);
			expect(reloads).toHaveLength(2);
		}),
	));

test("the props gone from a later page: the fallback back, loaded once the new sentinel is in view", () =>
	run(
		Effect.gen(function* () {
			const { play, state, reloads, push, answer } = yield* setup(dashboard({}), false);
			yield* play.mounted(Visible, true);
			yield* answer(dashboard({ stats: { count: 3 }, team: { members: [] } }));
			// The sentinel is gone, its last report "in view": a later page without
			// the props (a visit, a mutation's redirect) loads nothing by itself.
			yield* push(dashboard({}));
			yield* TestHost.settle;
			expect(state()).toBe("fallback");
			expect(reloads).toHaveLength(1);
			// Drawn again, the sentinel reports where it is.
			yield* play.mounted(Visible, true);
			expect(state()).toBe("fallback fetching");
			expect(reloads).toHaveLength(2);
		}),
	));
