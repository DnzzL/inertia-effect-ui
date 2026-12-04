import { Deferred, Effect, PubSub, Schema, Stream } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { Locator, Play, TestHost } from "effect/ui/testing";
import { expect, test } from "vitest";
import { fakeInertia } from "./fakeInertia.ts";
import { InfiniteScroll, ScrollLoad, type Page, type ReloadInput, type Swap } from "../src/index.ts";

const scrolled = (previousPage: number | null, nextPage: number | null, reset = false): Page =>
	({
		component: "Feed",
		props: {},
		url: "/feed?page=2",
		version: "v1",
		scrollProps: { posts: { pageName: "page", currentPage: 2, previousPage, nextPage, reset } },
	}) as unknown as Page;

const Feed = Html.component({
	name: "Feed",
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		InfiniteScroll(h, {
			props: { data: "posts" },
			view: (scroll) =>
				h.div.children(
					scroll.button(h.button.attr("id", "previous"), "previous"),
					scroll.button(h.button.attr("id", "next"), "next"),
					h.p.children(
						[
							scroll.hasPrevious && "hasPrevious",
							scroll.hasNext && "hasNext",
							scroll.loadingPrevious && "loadingPrevious",
							scroll.loadingNext && "loadingNext",
						]
							.filter(Boolean)
							.join(" "),
					),
				),
		}),
}).pipe(Component.provide([ScrollLoad.layer]));

test("loads the next page on its side with the merge intent; a reset scroll prop starts over", async () => {
	const reloads: Array<ReloadInput> = [];
	await Effect.gen(function* () {
		const swaps = yield* PubSub.unbounded<Swap>({ replay: 1 });
		const push = (page: Page) => PubSub.publish(swaps, { page, preserveState: true });
		// Each reload waits for the test to answer it with a page.
		let answer = yield* Deferred.make<Page>();
		yield* push(scrolled(1, 3));
		const play = yield* Play.make(Feed, {}).pipe(
			Effect.provide(
				fakeInertia({
					swaps: Stream.fromPubSub(swaps),
					reload: (input = {}) =>
						Effect.sync(() => reloads.push(input)).pipe(Effect.andThen(Deferred.await(answer))),
				}),
			),
		);
		const state = () => Locator.textOf(play.root.get(Locator.tag("p")));
		yield* TestHost.settle;
		expect(state()).toBe("hasPrevious hasNext");

		yield* play.click(Locator.attr("id", "next"));
		expect(state()).toBe("hasPrevious hasNext loadingNext");
		// One load at a time.
		yield* play.click(Locator.attr("id", "previous"));
		expect(reloads).toEqual([
			{
				only: ["posts"],
				data: { page: 3 },
				preserveUrl: true,
				// The page's errors (an always prop) stay, as with core's useInfiniteScroll.
				preserveErrors: true,
				headers: { "X-Inertia-Infinite-Scroll-Merge-Intent": "append" },
			},
		]);
		// The last page: no next one. The swap of the load doesn't move the list.
		yield* push(scrolled(2, null));
		yield* Deferred.succeed(answer, scrolled(2, null));
		yield* TestHost.settle;
		expect(state()).toBe("hasPrevious");

		answer = yield* Deferred.make<Page>();
		yield* play.click(Locator.attr("id", "previous"));
		expect(reloads.at(-1)).toMatchObject({
			data: { page: 1 },
			headers: { "X-Inertia-Infinite-Scroll-Merge-Intent": "prepend" },
		});
		yield* Deferred.succeed(answer, scrolled(null, 2));
		yield* TestHost.settle;
		expect(state()).toBe("");
		yield* play.click(Locator.attr("id", "next"));
		expect(reloads).toHaveLength(2);

		// reload({ reset: ["posts"] }): the server says reset, the list starts over.
		yield* push(scrolled(1, 3, true));
		yield* TestHost.settle;
		expect(state()).toBe("hasPrevious hasNext");
	}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), (e) => Effect.runPromise(e as Effect.Effect<void>));
});
