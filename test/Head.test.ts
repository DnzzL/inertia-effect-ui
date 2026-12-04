import { Effect, PubSub, Schema, Stream } from "effect";
import { Head } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { Play, TestHost } from "effect/ui/testing";
import { expect, test } from "vitest";
import { fakeInertia } from "./fakeInertia.ts";
import { InertiaApp, type Page, type Swap } from "../src/index.ts";
import { render } from "../src/server.ts";

const page = (component: string, props: Record<string, unknown>): Page =>
	({ component, props, url: `/${component.toLowerCase()}`, version: "v1", flash: {} }) as unknown as Page;

// A screen with a title and a keyed description, one without either.
const Article = Html.component({
	name: "Article",
	props: Schema.Struct({ name: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: ($) => [
		Head.title($.props.name),
		HtmlHead.meta({ name: "description", content: `About ${$.props.name}`, key: "description" }),
		HtmlHead.link({ rel: "canonical", href: `/articles/${$.props.name}` }),
	],
	view: (h) => h.h1.children(h.props.name),
});

const Plain = Html.component({
	name: "Plain",
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({ init: () => ({}), update: ($) => $.model, view: (h) => h.p.children("plain") });

const screens = { Article, Plain };
const App = InertiaApp.make(screens, {
	title: (title, page) => (title ? `${title} - ${page.props["appName"]}` : String(page.props["appName"] ?? "")),
});

const run = (body: (push: (s: Swap) => Effect.Effect<void>) => Effect.Effect<void, unknown, any>) =>
	Effect.gen(function* () {
		const swaps = yield* PubSub.unbounded<Swap>({ replay: 1 });
		const push = (s: Swap) => PubSub.publish(swaps, s).pipe(Effect.asVoid);
		yield* body(push).pipe(Effect.provide(fakeInertia({ swaps: Stream.fromPubSub(swaps) })));
	}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), (e) => Effect.runPromise(e as Effect.Effect<void>));

test("a screen's head: its title through the title callback, with the page; its tags", () =>
	run((push) =>
		Effect.gen(function* () {
			yield* push({ page: page("Article", { name: "Ada", appName: "Docs" }), preserveState: false });
			const play = yield* Play.make(App, {});
			const head = play.root.head<HtmlHead.HtmlHead>();
			expect(head.title).toBe("Ada - Docs");
			expect(head.meta.map((m) => [m.name, m.content])).toEqual([["description", "About Ada"]]);
			expect(head.links.map((l) => l.attributes.href)).toEqual(["/articles/Ada"]);
		}),
	));

test("a screen without a title: the callback gets \"\"; a swap drops the last screen's tags", () =>
	run((push) =>
		Effect.gen(function* () {
			yield* push({ page: page("Article", { name: "Ada", appName: "Docs" }), preserveState: false });
			const play = yield* Play.make(App, {});
			yield* push({ page: page("Plain", { appName: "Docs" }), preserveState: false });
			yield* TestHost.settle;
			const head = play.root.head<HtmlHead.HtmlHead>();
			expect(head.title).toBe("Docs");
			expect(head.meta).toEqual([]);
			expect(head.links).toEqual([]);
		}),
	));

test("a callback answering \"\" sets no title; without a callback, the screen's title as is", () =>
	run((push) =>
		Effect.gen(function* () {
			yield* push({ page: page("Plain", {}), preserveState: false });
			const play = yield* Play.make(App, {});
			expect(play.root.head<HtmlHead.HtmlHead>().title).toBeUndefined();
			const bare = yield* Play.make(InertiaApp.make(screens), {});
			yield* push({ page: page("Article", { name: "Ada" }), preserveState: false });
			yield* TestHost.settle;
			expect(bare.root.head<HtmlHead.HtmlHead>().title).toBe("Ada");
		}),
	));

test("render (SSR) returns the head: the title through the callback, the screen's tags", async () => {
	const { head } = await Effect.runPromise(render(App, page("Article", { name: "Ada", appName: "Docs" })));
	const html = head.join("");
	expect(html).toMatch(/<title[^>]*>Ada - Docs<\/title>/);
	expect(html).toMatch(/<meta[^>]*name="description"[^>]*content="About Ada"/);
	expect(html).toMatch(/<link[^>]*rel="canonical"[^>]*href="\/articles\/Ada"/);
});
