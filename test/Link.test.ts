import { Effect, Schema } from "effect";
import { TestClock } from "effect/testing";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { Locator, Play, TestHost } from "effect/ui/testing";
import { expect, test } from "vitest";
import { fakeInertia } from "./fakeInertia.ts";
import { Link, Prefetch, Visit, type Page, type PrefetchCache, type VisitInput } from "../src/index.ts";

const Nav = Html.component({
	name: "Nav",
	props: Schema.Struct({ target: Schema.optional(Schema.String) }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		Link(h, {
			props: { href: "/pages/1", method: "put", data: { title: "A" }, except: ["tree"], reset: ["tree"], async: true },
			view: (link) =>
				link.root(h.a.attr("target", h.props.target)).children("Edit"),
		}),
}).pipe(Component.provide([Visit.layer, Prefetch.layer]));

const click = { button: 0, x: 0, y: 0, shift: false, ctrl: false, alt: false, meta: false, pointerId: -1, pointerType: "mouse" };

const run = (props: { target?: string }, body: (play: Play.Play<{}, never, never, { readonly target?: string | undefined }>) => Effect.Effect<void, unknown>) => {
	const visits: Array<VisitInput> = [];
	const FakeInertia = fakeInertia({
		visit: (input) => Effect.sync(() => (visits.push(input), {} as Page)),
	});
	return Effect.gen(function* () {
		const play = yield* Play.make(Nav, props);
		yield* body(play);
	}).pipe(
		Effect.scoped,
		Effect.provide([TestHost.layer(), FakeInertia]),
		(e) => Effect.runPromise(e as Effect.Effect<void>),
	).then(() => visits);
};

test("renders a real link: href set, so it still works without JS or in a new tab", async () => {
	await run({}, (play) =>
		Effect.sync(() => {
			expect(play.root.get(Locator.tag("a"))).toMatchObject({ attrs: { href: "/pages/1" } });
		}),
	);
});

test("a plain click becomes a visit with the link's options", async () => {
	const visits = await run({}, (play) => play.click(Locator.tag("a")));
	expect(visits).toEqual([
		{ href: "/pages/1", method: "put", data: { title: "A" }, except: ["tree"], reset: ["tree"], async: true },
	]);
});

test.each([
	["ctrl", { ctrl: true }],
	["meta", { meta: true }],
	["shift", { shift: true }],
	["alt", { alt: true }],
	["middle button", { button: 1 }],
])("%s-click is left to the browser", async (_, mod) => {
	const visits = await run({}, (play) =>
		play.fire(Locator.tag("a"), "click", { ...click, ...mod }).pipe(
			Effect.andThen(play.expectIgnored()),
		),
	);
	expect(visits).toEqual([]);
});

test("target=_blank is left to the browser", async () => {
	const visits = await run({ target: "_blank" }, (play) =>
		play.click(Locator.tag("a")).pipe(Effect.andThen(play.expectIgnored())),
	);
	expect(visits).toEqual([]);
});

// prefetch: what the Link asked Inertia to prefetch, under a TestClock.
const prefetching = (
	props: Partial<typeof Link.props.Type>,
	body: (play: Play.Play<{}, never, never, {}>, calls: ReadonlyArray<unknown>) => Effect.Effect<void, unknown>,
) => {
	const calls: Array<{ input: VisitInput; cache: PrefetchCache | undefined }> = [];
	const Prefetching = Html.component({
		name: "Prefetching",
		model: Schema.Struct({}),
		message: Schema.Never,
		restore: false,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			Link(h, {
				props: { href: "/profile", ...props },
				view: (link) => link.root(h.a).children("Profile"),
			}),
	}).pipe(Component.provide([Visit.layer, Prefetch.layer]));
	return Effect.gen(function* () {
		const play = yield* Play.make(Prefetching, {});
		yield* body(play, calls);
	}).pipe(
		Effect.scoped,
		Effect.provide([
			TestHost.layer(),
			TestClock.layer(),
			fakeInertia({
				prefetch: (input, cache) => Effect.sync(() => void calls.push({ input, cache })),
				visit: () => Effect.succeed({} as Page),
			}),
		]),
		(e) => Effect.runPromise(e as Effect.Effect<void>),
	).then(() => calls);
};

test("prefetch hover: after 75 ms over the link, with the cache options", async () => {
	const calls = await prefetching(
		{ prefetch: "hover", only: ["user"], cacheFor: ["30s", "1m"], cacheTags: ["profile"] },
		(play, calls) =>
			Effect.gen(function* () {
				yield* play.fire(Locator.tag("a"), "pointerenter", click);
				yield* TestClock.adjust("74 millis");
				expect(calls).toEqual([]);
				yield* TestClock.adjust("1 millis");
			}),
	);
	expect(calls).toEqual([
		{ input: { href: "/profile", only: ["user"] }, cache: { cacheFor: ["30s", "1m"], cacheTags: ["profile"] } },
	]);
});

test("prefetch hover: a pointer that leaves before 75 ms asks for nothing", async () => {
	const calls = await prefetching({ prefetch: true }, (play) =>
		Effect.gen(function* () {
			yield* play.fire(Locator.tag("a"), "pointerenter", click);
			yield* TestClock.adjust("50 millis");
			yield* play.fire(Locator.tag("a"), "pointerleave", click);
			yield* TestClock.adjust("1 second");
		}),
	);
	expect(calls).toEqual([]);
});

test("prefetch mount: on mount; click: on mousedown; none for a non-GET link or without prefetch", async () => {
	expect(await prefetching({ prefetch: "mount" }, () => Effect.void)).toEqual([
		{ input: { href: "/profile" }, cache: {} },
	]);
	expect(
		await prefetching({ prefetch: ["click"] }, (play) =>
			Effect.gen(function* () {
				yield* play.fire(Locator.tag("a"), "pointerenter", click);
				yield* TestClock.adjust("1 second");
				yield* play.fire(Locator.tag("a"), "mousedown", click);
			}),
		),
	).toEqual([{ input: { href: "/profile" }, cache: {} }]);
	expect(
		await prefetching({ prefetch: "mount", method: "post" }, () => Effect.void),
	).toEqual([]);
	expect(
		await prefetching({}, (play) =>
			Effect.gen(function* () {
				yield* play.fire(Locator.tag("a"), "pointerenter", click);
				yield* TestClock.adjust("1 second");
			}),
		),
	).toEqual([]);
});

test("prefetch hover: a click before 75 ms drops the waiting prefetch, the visit is enough", async () => {
	const calls = await prefetching({ prefetch: "hover" }, (play) =>
		Effect.gen(function* () {
			yield* play.fire(Locator.tag("a"), "pointerenter", click);
			yield* play.click(Locator.tag("a"));
			yield* TestClock.adjust("1 second");
		}),
	);
	expect(calls).toEqual([]);
});
