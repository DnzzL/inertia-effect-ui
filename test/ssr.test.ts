import { Effect, Schema } from "effect";
import { Head } from "effect/ui";
import { Html } from "effect/ui/html";
import createServer from "@inertiajs/core/server";
import { expect, test } from "vitest";
import { InertiaApp, type Page } from "../src/index.ts";
import { render } from "../src/server.ts";

const page = (component: string, props: Record<string, unknown>): Page =>
	({ component, props, url: "/hello", version: "v1", flash: {} }) as unknown as Page;

const Greeting = Html.component({
	name: "Greeting",
	props: Schema.Struct({ name: Schema.String, views: Schema.optional(Schema.BigInt) }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: (h) => [Head.title(`Hello ${h.props.name}`)],
	view: (h) => h.h1.children(`Hello ${h.props.name}`, h.props.views !== undefined ? ` ${h.props.views}` : ""),
});

const Broken = Html.component({
	name: "Broken",
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: () => {
		throw new Error("boom");
	},
});

const App = InertiaApp.make({ Greeting, Broken });

test("renders the page's screen: data-page, server-rendered HTML, state, head", async () => {
	const { head, body } = await Effect.runPromise(render(App, page("Greeting", { name: "Ada" })));
	expect(head.join("")).toMatch(/<title[^>]*>Hello Ada<\/title>/);
	expect(body).toMatch(/^<script data-page="app" type="application\/json">\{.*"component":"Greeting"/);
	expect(body).toContain('<div data-server-rendered="true" id="app">');
	expect(body).toContain("<h1>Hello Ada</h1>");
	const state = JSON.parse(body.match(/<script type="application\/json" data-state="app">(.*)<\/script>$/)![1]!);
	expect(state["/InertiaApp"].page.component).toBe("Greeting");
});

test("a BigInt prop (preserveBigIntegers) keeps the root's state, so it hydrates", async () => {
	const { body } = await Effect.runPromise(
		render(App, page("Greeting", { name: "Ada", views: 9007199254740993n })),
	);
	expect(body).toContain("Hello Ada 9007199254740993");
	const state = JSON.parse(body.match(/data-state="app">(.*)<\/script>$/)![1]!);
	expect(state["/InertiaApp"].page.props.props.views).toEqual({ $bigint: "9007199254740993" });
});

test("a screen that fails to render fails the render: the page falls back to the client", async () => {
	const exit = await Effect.runPromise(Effect.flip(render(App, page("Broken", {}))));
	expect(exit._tag).toBe("SsrError");
	expect(exit.message).toContain("boom");
});

test("plugs into core's createServer as is", () => {
	// Type-level: core's AppCallback wants a mutable head.
	const serve: Parameters<typeof createServer>[0] = (page) => Effect.runPromise(render(App, page));
	expect(serve).toBeTypeOf("function");
});
