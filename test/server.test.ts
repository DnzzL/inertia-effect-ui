import { afterAll, beforeAll, expect, test } from "vitest";
import type { Server } from "node:http";
import { startServer, VERSION } from "./fixtures/server.ts";

let server: Server;
let base: string;
beforeAll(async () => {
	({ server, url: base } = await startServer());
});
afterAll(() => server.close());

// A tiny cookie-keeping client: what the browser does for the adapter.
const client = () => {
	const jar = new Map<string, string>();
	return async (path: string, init: Omit<RequestInit, "headers"> & { inertia?: boolean; headers?: Record<string, string> } = {}) => {
		const headers: Record<string, string> = {
			...(init.inertia === false ? {} : { "x-inertia": "true", "x-inertia-version": VERSION }),
			...init.headers,
		};
		if (jar.size > 0) headers["cookie"] = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
		const xsrf = jar.get("XSRF-TOKEN");
		if (xsrf && init.method && init.method !== "GET") headers["x-xsrf-token"] ??= xsrf;
		const res = await fetch(base + path, { ...init, headers, redirect: "manual" });
		for (const c of res.headers.getSetCookie()) {
			const [kv] = c.split(";");
			const [k, ...v] = kv!.split("=");
			jar.set(k!, v.join("="));
		}
		return res;
	};
};
const json = (data: unknown) => ({
	method: "POST",
	body: JSON.stringify(data),
	headers: { "content-type": "application/json" },
});

test("initial visit: HTML with the page in <script data-page>", async () => {
	const res = await client()("/login", { inertia: false });
	const html = await res.text();
	expect(res.headers.get("content-type")).toContain("text/html");
	const m = html.match(/<script data-page="app" type="application\/json">(.*?)<\/script>/);
	expect(JSON.parse(m![1]!)).toMatchObject({ component: "Auth/Login", url: "/login", version: VERSION });
});

test("X-Inertia visit: JSON page", async () => {
	const res = await client()("/register");
	expect(res.headers.get("x-inertia")).toBe("true");
	expect(await res.json()).toMatchObject({ component: "Auth/Register", props: { errors: {} } });
});

test("stale version: 409 + X-Inertia-Location", async () => {
	const res = await client()("/login", { headers: { "x-inertia-version": "old" } });
	expect(res.status).toBe(409);
	expect(res.headers.get("x-inertia-location")).toBe("/login");
});

test("missing XSRF header: 419", async () => {
	const c = client();
	await c("/login");
	const res = await c("/login", { ...json({}), headers: { "content-type": "application/json", "x-xsrf-token": "nope" } });
	expect(res.status).toBe(419);
});

test("validation: 302 back (as Laravel), errors on the next page", async () => {
	const c = client();
	await c("/register");
	const res = await c("/register", { ...json({ name: "A", email: "bad" }), headers: { "content-type": "application/json", referer: `${base}/register` } });
	expect(res.status).toBe(302);
	expect(res.headers.get("location")).toBe("/register");
	const page = (await (await c("/register")).json()) as { props: { errors: Record<string, string> } };
	expect(Object.keys(page.props.errors)).toEqual(["email", "password"]);
	// flashed once
	const again = (await (await c("/register")).json()) as { props: { errors: object } };
	expect(again.props.errors).toEqual({});
});

test("register → 303 dashboard → pages; partial reload keeps only asked props", async () => {
	const c = client();
	await c("/register");
	const reg = await c("/register", json({ name: "Ada", email: "ada@example.com", password: "correct horse", password_confirmation: "correct horse" }));
	expect(reg.status).toBe(303);
	expect(reg.headers.get("location")).toBe("/dashboard");
	const dash = await c("/dashboard");
	const slug = dash.headers.get("location")!;
	expect(slug).toMatch(/^\/w\/.+\/pages$/);
	const full = (await (await c(slug)).json()) as { props: Record<string, unknown> };
	expect(Object.keys(full.props).sort()).toEqual(["auth", "errors", "pages", "workspace"]);
	const partial = (await (await c(slug, { headers: { "x-inertia-partial-component": "Pages/Index", "x-inertia-partial-data": "pages" } })).json()) as { props: Record<string, unknown> };
	expect(Object.keys(partial.props).sort()).toEqual(["auth", "errors", "pages"]);
});

const signedIn = async () => {
	const c = client();
	await c("/register");
	await c("/register", json({ name: "Ada", email: `ada${Math.random()}@example.com`, password: "correct horse", password_confirmation: "correct horse" }));
	return c;
};

test("error bag: errors under errors[bag]", async () => {
	const c = await signedIn();
	const res = await c("/team", { ...json({ name: "" }), headers: { "content-type": "application/json", referer: `${base}/profile`, "x-inertia-error-bag": "team" } });
	expect(res.status).toBe(302);
	const page = (await (await c("/profile")).json()) as { props: { errors: object } };
	expect(page.props.errors).toEqual({ team: { name: "The team name field is required." } });
});

test("login answers 302, as Laravel does for a POST", async () => {
	const c = client();
	await c("/register");
	const email = `ada${Math.random()}@example.com`;
	await c("/register", json({ name: "Ada", email, password: "correct horse", password_confirmation: "correct horse" }));
	await c("/logout", json({}));
	const login = await c("/login", json({ email, password: "correct horse" }));
	expect(login.status).toBe(302);
	expect(login.headers.get("location")).toBe("/dashboard");
});

test("multipart upload: the file's name and size reach the next page", async () => {
	const c = await signedIn();
	const form = new FormData();
	form.set("name", "Grace");
	form.set("avatar", new File(["12345"], "grace.png"));
	const res = await c("/profile", { method: "POST", body: form, headers: { referer: `${base}/profile` } });
	expect(res.status).toBe(303);
	const page = (await (await c("/profile")).json()) as { props: { user: object } };
	expect(page.props.user).toEqual({ name: "Grace", avatar: { name: "grace.png", size: 5 } });
});

test("not Inertia: raw 422 JSON, 500 HTML; moved page: 409 + X-Inertia-Redirect", async () => {
	const c = await signedIn();
	const strict = await c("/profile/strict", json({}));
	expect(strict.status).toBe(422);
	expect(strict.headers.get("x-inertia")).toBeNull();
	expect(await strict.json()).toMatchObject({ errors: { name: ["The name is invalid."] } });
	const crash = await c("/crash");
	expect(crash.status).toBe(500);
	expect(crash.headers.get("content-type")).toContain("text/html");
	const moved = await c("/old-profile");
	expect(moved.status).toBe(409);
	expect(moved.headers.get("x-inertia-redirect")).toBe("/profile");
});

test("GET /__version changes the version: the old one gets a 409", async () => {
	const c = client();
	await c("/__version?v=v2", { inertia: false });
	const res = await c("/login");
	expect(res.status).toBe(409);
	await c("/__version", { inertia: false });
	expect((await c("/login")).status).toBe(200);
});

test("optional props only when asked; always props even when excepted; dot-notated paths", async () => {
	const c = await signedIn();
	const slug = (await c("/dashboard")).headers.get("location")!;
	const partial = (headers: Record<string, string>) =>
		c(`${slug}?delay=0`, { headers: { "x-inertia-partial-component": "Pages/Index", ...headers } })
			.then((r) => r.json() as Promise<{ props: Record<string, unknown> }>);
	const full = (await (await c(slug)).json()) as { props: Record<string, unknown> };
	expect(Object.keys(full.props).sort()).toEqual(["auth", "errors", "pages", "workspace"]);
	expect((await partial({ "x-inertia-partial-data": "stats" })).props).toEqual({
		stats: { count: 0 },
		auth: { name: "Ada" },
		errors: {},
	});
	expect(
		Object.keys((await partial({ "x-inertia-partial-except": "pages,auth" })).props).sort(),
	).toEqual(["auth", "errors", "stats", "workspace"]);
	expect((await partial({ "x-inertia-partial-data": "workspace.name" })).props["workspace"]).toEqual({
		name: "Ada's workspace",
	});
	expect(
		(await partial({ "x-inertia-partial-except": "workspace.name,stats,pages" })).props["workspace"],
	).toEqual({ slug: slug.split("/")[2] });
	// Another component: a full visit, the filters don't apply.
	const other = (await (
		await c(slug, { headers: { "x-inertia-partial-component": "Profile/Edit", "x-inertia-partial-data": "stats" } })
	).json()) as { props: Record<string, unknown> };
	expect(Object.keys(other.props).sort()).toEqual(["auth", "errors", "pages", "workspace"]);
});

test("feed: deferred groups, once, BigInt, scroll props; partial: merge intent, reset, deep merge, once skipped", async () => {
	const c = await signedIn();
	type FeedPage = { props: Record<string, any>; [k: string]: any };
	const get = (path: string, headers: Record<string, string> = {}) =>
		c(path, { headers }).then(async (r) => ({ text: await r.text() })).then(({ text }) => ({ text, page: JSON.parse(text) as FeedPage }));
	const partial = (path: string, headers: Record<string, string>) =>
		get(path, { "x-inertia-partial-component": "Feed/Index", ...headers });

	const { text, page: full } = await get("/feed?page=2");
	expect(Object.keys(full.props).sort()).toEqual(["categories", "errors", "metrics", "posts"]);
	expect(full.props["posts"].map((p: { id: number }) => p.id)).toEqual([6, 7, 8, 9, 10]);
	expect(full).toMatchObject({
		deferredProps: { default: ["activity"], slow: ["trending"] },
		onceProps: { categories: { prop: "categories", expiresAt: null } },
		mergeProps: ["posts"],
		matchPropsOn: ["posts.id"],
		deepMergeProps: ["metrics"],
		scrollProps: { posts: { pageName: "page", currentPage: 2, previousPage: 1, nextPage: 3, reset: false } },
		preserveBigIntegers: true,
		flash: {},
	});
	expect(text).toContain('"views":{"$bigint":"9007199254740993"}');

	expect((await partial("/feed?delay=0", { "x-inertia-partial-data": "trending" })).page.props["trending"]).toEqual(["#effect", "#inertia"]);
	const previous = (await partial("/feed?page=1", {
		"x-inertia-partial-data": "posts",
		"x-inertia-infinite-scroll-merge-intent": "prepend",
	})).page;
	expect(previous).toMatchObject({ prependProps: ["posts"] });
	expect(previous.mergeProps).toBeUndefined();
	const reset = (await partial("/feed?page=2", { "x-inertia-partial-data": "posts", "x-inertia-reset": "posts" })).page;
	expect(reset.mergeProps).toBeUndefined();
	expect(reset.scrollProps.posts.reset).toBe(true);
	expect((await partial("/feed", { "x-inertia-partial-data": "metrics" })).page.props["metrics"]).toEqual({ live: { polls: 1 } });
	expect(Object.keys((await get("/feed", { "x-inertia-except-once-props": "categories" })).page.props)).not.toContain("categories");
});

test("feed: a post published → flash on the next page only", async () => {
	const c = await signedIn();
	const res = await c("/feed/posts", json({ title: "Hello" }));
	expect(res.status).toBe(303);
	expect(((await (await c("/feed")).json()) as { flash: object }).flash).toEqual({ toast: "Published “Hello”" });
	expect(((await (await c("/feed")).json()) as { flash: object }).flash).toEqual({});
});
