import { Effect, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Locator, Play, TestHost } from "effect/ui/testing";
import { expect, test } from "vitest";
import { fakeInertia } from "./fakeInertia.ts";
import { Reload, Visit, type Page, type ReloadInput, type VisitInput } from "../src/index.ts";

// A component that only runs Visit.to: what a link does.
const Message = UiSchema.TaggedEnum({ ClickedLink: {} });
const Link = Component.define({
	name: "Link",
	model: Schema.Struct({}),
	message: Message,
}).make({
	init: () => ({}),
	update: { ClickedLink: ($) => $.run(Visit.to("/next")) },
	view: (h) => h.el("a").on("click", Message.ClickedLink()).children("next"),
}).pipe(Component.provide([Visit.layer]));

test("Visit.to: a GET visit, no partial reload; only/except are optional", async () => {
	// Type-level: a visit names only what it sets.
	expect(Visit.make({ href: "/logout", method: "post" })).toBeDefined();
	const visits: Array<VisitInput> = [];
	const FakeInertia = fakeInertia({
		visit: (input) => Effect.sync(() => (visits.push(input), {} as Page)),
	});
	await Effect.gen(function* () {
		const play = yield* Play.make(Link, {});
		yield* play.click(Locator.tag("a"));
	}).pipe(
		Effect.scoped,
		Effect.provide([TestHost.layer(), FakeInertia]),
		Effect.runPromise,
	);
	expect(visits).toEqual([{ href: "/next", method: "get" }]);
});

// A screen that reloads one prop, and cancels it.
const StatsMessage = UiSchema.TaggedEnum({ ClickedLoad: {}, ClickedCancel: {} });
const Stats = Component.define({
	name: "Stats",
	model: Schema.Struct({}),
	message: StatsMessage,
}).make({
	init: () => ({}),
	update: {
		ClickedLoad: ($) => $.run(Reload.make({ only: ["stats"] }).pipe(Command.asNoop)),
		ClickedCancel: ($) => $.run(Command.interrupt(Reload)),
	},
	view: (h) =>
		h.el("div").children(
			h.el("button").attr("id", "load").on("click", StatsMessage.ClickedLoad()),
			h.el("button").attr("id", "cancel").on("click", StatsMessage.ClickedCancel()),
			h.isRunning(Reload) ? "loading" : "idle",
		),
}).pipe(Component.provide([Reload.layer]));

test("Reload: only the asked props; Command.interrupt cancels it", async () => {
	const reloads: Array<ReloadInput> = [];
	let cancelled = 0;
	await Effect.gen(function* () {
		const play = yield* Play.make(Stats, {});
		yield* play.click(Locator.attr("id", "load"));
		expect(Locator.textOf(play.root.get(Locator.tag("div")))).toBe("loading");
		yield* play.click(Locator.attr("id", "cancel"));
		yield* TestHost.settle;
		expect(Locator.textOf(play.root.get(Locator.tag("div")))).toBe("idle");
	}).pipe(
		Effect.scoped,
		Effect.provide([
			TestHost.layer(),
			fakeInertia({
				reload: (input = {}) =>
					Effect.sync(() => reloads.push(input)).pipe(
						Effect.andThen(Effect.never),
						Effect.onInterrupt(() => Effect.sync(() => cancelled++)),
					),
			}),
		]),
		Effect.runPromise,
	);
	expect(reloads).toEqual([{ only: ["stats"] }]);
	expect(cancelled).toBe(1);
});
