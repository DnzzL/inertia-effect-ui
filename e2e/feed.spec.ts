import { expect, test, type Page } from "@playwright/test";

// Signs a new user in, then opens the feed at `path`.
const openFeed = async (page: Page, path = "/feed") => {
	await page.goto("/register");
	await page.getByLabel("Name").fill("Ada");
	await page.getByLabel("Email").fill(`ada${Date.now()}${Math.random()}@example.com`);
	await page.getByLabel("Password", { exact: true }).fill("correct horse");
	await page.getByLabel("Confirm password").fill("correct horse");
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(page).toHaveURL(/\/w\/.+\/pages$/);
	await page.goto(path);
	await expect(page.getByRole("heading", { name: "Feed" })).toBeVisible();
};

// The Inertia XHRs to /feed, headers as sent.
const record = (page: Page) => {
	const sent: Array<Record<string, string>> = [];
	page.on("request", (r) => {
		if (r.headers()["x-inertia"] && new URL(r.url()).pathname === "/feed") sent.push(r.headers());
	});
	return sent;
};

const posts = (page: Page) =>
	page.getByRole("region", { name: "Posts" }).getByRole("listitem").allTextContents();

test("deferred props: each group loads by its own partial reload, after the page shows", async ({ page }) => {
	const sent = record(page);
	await openFeed(page);
	const trending = page.getByRole("region", { name: "Trending" });
	await expect(page.getByRole("region", { name: "Activity" })).toContainText("Ada opened the feed");
	// The slow group (800 ms) is still loading.
	await expect(trending).toContainText("Loading trending…");
	await expect(trending).toContainText("#effect");
	const deferred = sent
		.map((h) => h["x-inertia-partial-data"])
		.filter((d) => d === "activity" || d === "trending");
	expect(deferred.sort()).toEqual(["activity", "trending"]);
});

test("when visible: suggestions load once scrolled into view, not before, and once", async ({ page }) => {
	// Short: the section starts below the fold.
	await page.setViewportSize({ width: 1280, height: 300 });
	const sent = record(page);
	await openFeed(page);
	const asked = () => sent.filter((h) => h["x-inertia-partial-data"] === "suggestions").length;
	const follow = page.getByRole("region", { name: "Who to follow" });
	// The slow deferred group (800 ms) done: time enough for a wrong load.
	await expect(page.getByRole("region", { name: "Trending" })).toContainText("#effect");
	await expect(follow).toContainText("Loading who to follow…");
	expect(asked()).toBe(0);

	await follow.scrollIntoViewIfNeeded();
	await expect(follow).toContainText("Grace");
	expect(asked()).toBe(1);
	// Out of view and back: loaded, not asked again.
	await page.evaluate(() => window.scrollTo(0, 0));
	await follow.scrollIntoViewIfNeeded();
	await page.waitForTimeout(500);
	expect(asked()).toBe(1);
	// Leaving: the next page lacks suggestions, nothing asks it for them.
	const elsewhere: Array<string> = [];
	page.on("request", (r) => {
		const data = r.headers()["x-inertia-partial-data"];
		if (data !== undefined) elsewhere.push(data);
	});
	await page.getByRole("link", { name: "Pages" }).click();
	await expect(page).toHaveURL(/\/w\/.+\/pages$/);
	await page.waitForTimeout(500);
	expect(elsewhere).not.toContain("suggestions");
});

test("infinite scroll: next page appended on scroll, previous prepended; refresh matched by id; reset starts over", async ({
	page,
}) => {
	const sent = record(page);
	await openFeed(page, "/feed?page=2");
	await expect.poll(() => posts(page)).toEqual([6, 7, 8, 9, 10].map((n) => `Post ${n} (served 1)`));

	await page.getByRole("region", { name: "Posts" }).getByRole("listitem").last().scrollIntoViewIfNeeded();
	await page.mouse.wheel(0, 2000);
	await expect.poll(async () => (await posts(page)).length).toBeGreaterThanOrEqual(10);
	expect((await posts(page)).slice(0, 10)).toEqual(
		[6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((n) => `Post ${n} (served 1)`),
	);
	expect(sent.find((h) => h["x-inertia-partial-data"] === "posts")).toMatchObject({
		"x-inertia-infinite-scroll-merge-intent": "append",
	});
	// The URL stays the page's.
	expect(new URL(page.url()).search).toBe("?page=2");

	await page.getByRole("button", { name: "Load previous" }).click();
	await expect.poll(async () => (await posts(page))[0]).toBe("Post 1 (served 1)");
	expect(sent.some((h) => h["x-inertia-infinite-scroll-merge-intent"] === "prepend")).toBe(true);
	await expect(page.getByRole("button", { name: "Load previous" })).toBeHidden();

	// Page 2 again: its posts are replaced in place (matchPropsOn posts.id), not added.
	const count = (await posts(page)).length;
	await page.getByRole("button", { name: "Refresh" }).click();
	await expect.poll(async () => (await posts(page))[5]).toBe("Post 6 (served 2)");
	expect((await posts(page)).length).toBe(count);

	// X-Inertia-Reset: page 2 alone, and the list can load page 1 again.
	await page.getByRole("button", { name: "Reset" }).click();
	await expect.poll(() => posts(page)).toEqual([6, 7, 8, 9, 10].map((n) => `Post ${n} (served 3)`));
	expect(sent.at(-1)).toMatchObject({ "x-inertia-reset": "posts" });
	await expect(page.getByRole("button", { name: "Load previous" })).toBeVisible();
});

test("polling: metrics reloaded every second and deep-merged (BigInt kept); stops when the screen goes", async ({
	page,
}) => {
	const sent = record(page);
	await openFeed(page);
	const metrics = page.getByLabel("Metrics");
	// 2^53 + 1: a Number would print …992.
	await expect(metrics).toContainText("9007199254740993 views · 1 online");
	await expect(metrics).toContainText("polled 2", { timeout: 5000 });
	await expect(metrics).toContainText("9007199254740993 views · 1 online");
	const polls = () => sent.filter((h) => h["x-inertia-partial-data"] === "metrics").length;

	await page.getByRole("link", { name: "Pages" }).click();
	await expect(page).toHaveURL(/\/w\/.+\/pages$/);
	const after = polls();
	await page.waitForTimeout(2500);
	expect(polls()).toBe(after);
});

test("once prop: the next visit says it has it, the server leaves it out, the page keeps it", async ({ page }) => {
	await openFeed(page);
	await expect(page.getByLabel("Categories")).toHaveText("News, Tech");
	// A publish redirects back: a full visit to the same page.
	const response = page.waitForResponse(
		(r) =>
			new URL(r.url()).pathname === "/feed" &&
			r.request().method() === "GET" &&
			r.request().headers()["x-inertia-partial-data"] === undefined,
	);
	await page.getByLabel("Title").fill("Hello");
	await page.getByRole("button", { name: "Publish" }).click();
	const full = await response;
	expect((await full.request().allHeaders())["x-inertia-except-once-props"]).toBe("categories");
	expect(Object.keys((await full.json()).props)).not.toContain("categories");
	await expect(page.getByLabel("Categories")).toHaveText("News, Tech");
});

test("flash: a publish shows its toast once; it doesn't come back with the next page", async ({ page }) => {
	await openFeed(page);
	await page.getByLabel("Title").fill("Hello");
	await page.getByRole("button", { name: "Publish" }).click();
	await expect(page.getByRole("alert")).toHaveText("Published “Hello”");
	await page.getByRole("link", { name: "Pages" }).click();
	await expect(page).toHaveURL(/\/w\/.+\/pages$/);
	await page.getByRole("link", { name: "Feed" }).click();
	await expect(page.getByRole("heading", { name: "Feed" })).toBeVisible();
	await page.waitForTimeout(500);
	await expect(page.getByRole("alert")).toHaveCount(0);
});
