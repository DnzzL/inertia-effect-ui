import { expect, test, type Page } from "@playwright/test";

// Signs a new user in, with one page: Pages/Index on screen.
const signUp = async (page: Page) => {
	await page.goto("/register");
	await page.getByLabel("Name").fill("Ada");
	await page.getByLabel("Email").fill(`ada${Date.now()}${Math.random()}@example.com`);
	await page.getByLabel("Password", { exact: true }).fill("correct horse");
	await page.getByLabel("Confirm password").fill("correct horse");
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(page).toHaveURL(/\/w\/.+\/pages$/);
	await page.getByLabel("Title").fill("Root");
	await page.getByRole("button", { name: "Create page" }).click();
	await expect(page.getByRole("list", { name: "Pages" }).getByText("Root")).toBeVisible();
};

// The Inertia XHRs, headers as sent.
const record = (page: Page) => {
	const sent: Array<{ path: string; headers: Record<string, string> }> = [];
	page.on("request", (r) => {
		if (r.headers()["x-inertia"]) sent.push({ path: new URL(r.url()).pathname, headers: r.headers() });
	});
	return sent;
};

test("optional prop on demand (reload: async, no-cache), always prop kept, dot-notated partial reload merged", async ({
	page,
}) => {
	await signUp(page);
	const sent = record(page);
	const stats = page.getByRole("region", { name: "Stats" });
	// Optional: not in the full visit.
	await expect(stats).not.toContainText("pages");

	await page.getByRole("button", { name: "Load stats" }).click();
	await expect(page.getByRole("status")).toHaveText("Loading stats…");
	await expect(stats).toContainText(/\b1 page\b/);
	expect(sent.at(-1)!.headers).toMatchObject({
		"x-inertia-partial-component": "Pages/Index",
		"x-inertia-partial-data": "stats",
		"cache-control": "no-cache",
	});
	// Always: sent with the partial response, still on screen.
	await expect(page.getByLabel("Signed in as")).toHaveText("Signed in as Ada");

	// Nested `workspace.name` only: core merges it, `workspace.slug` survives,
	// so a second refresh still goes to the right URL.
	await page.getByRole("button", { name: "Refresh" }).click();
	await expect.poll(() => sent.at(-1)!.headers["x-inertia-partial-data"]).toBe("pages,workspace.name");
	await page.getByRole("button", { name: "Refresh" }).click();
	await expect.poll(() => sent.length).toBe(3);
	expect(sent.at(-1)!.path).toMatch(/^\/w\/ws-\d+\/pages$/);
	await expect(page.getByRole("heading", { name: "Ada's workspace" })).toBeVisible();
	await expect(stats).toContainText(/\b1 page\b/);
});

test("a reload is cancelled by interrupting its Command: request aborted, page unchanged", async ({
	page,
}) => {
	await signUp(page);
	const aborted: string[] = [];
	page.on("requestfailed", (r) => aborted.push(r.failure()?.errorText ?? ""));
	await page.getByRole("button", { name: "Load stats" }).click();
	await expect(page.getByRole("status")).toHaveText("Loading stats…");
	await page.getByRole("button", { name: "Cancel" }).click();
	await expect(page.getByRole("button", { name: "Load stats" })).toBeVisible();
	await expect.poll(() => aborted).toEqual(["net::ERR_ABORTED"]);
	// The server's late answer, if any, changes nothing.
	await page.waitForTimeout(1000);
	await expect(page.getByRole("region", { name: "Stats" })).not.toContainText("pages");
});

test("prefetch on hover: the click uses the cache; a mutation with invalidateCacheTags drops it", async ({
	page,
}) => {
	await signUp(page);
	const sent = record(page);
	const profile = page.getByRole("link", { name: "Profile" });
	const toProfile = () => sent.filter((r) => r.path === "/profile");

	// Crossing the link quickly asks for nothing (75 ms hover delay).
	await profile.hover();
	await page.mouse.move(0, 0);
	await page.waitForTimeout(300);
	expect(toProfile()).toEqual([]);

	await profile.hover();
	await expect.poll(() => toProfile().length).toBe(1);
	expect(toProfile()[0]!.headers["purpose"]).toBe("prefetch");
	await page.mouse.move(0, 0);

	// Adding a page invalidates the "profile" tag: the cached page is stale.
	await page.getByLabel("Title").fill("Second");
	await page.getByRole("button", { name: "Create page" }).click();
	await expect(page.getByRole("list", { name: "Pages" }).getByText("Second")).toBeVisible();
	await profile.click();
	await expect(page.getByLabel("Page count")).toHaveText("2 pages in your workspace");
	expect(toProfile().length).toBeGreaterThan(1);

	// Back, hover then click: one request, the prefetch; the click takes it from the cache.
	await page.goBack();
	await expect(profile).toBeVisible();
	const before = toProfile().length;
	await profile.hover();
	await expect.poll(() => toProfile().length).toBe(before + 1);
	await profile.click();
	await expect(page.getByLabel("Page count")).toHaveText("2 pages in your workspace");
	await page.waitForTimeout(300);
	expect(toProfile().length).toBe(before + 1);
});

test("progress bar: shown for a visit slower than 250 ms, a prefetching Link's included", async ({
	page,
}) => {
	await signUp(page);
	const slow = async (route: import("@playwright/test").Route) => {
		await new Promise((r) => setTimeout(r, 1000));
		await route.continue();
	};
	await page.route("**/pages", async (route) => {
		await new Promise((r) => setTimeout(r, 1000));
		await route.continue();
	});
	const bar = page.locator("#nprogress .bar");
	await page.getByRole("button", { name: "Refresh" }).click();
	await expect(bar).toBeVisible();
	await expect(bar).toBeHidden();
	// Hover and click at once: the prefetch that would wait 75 ms is dropped,
	// else core hides the bar while it runs.
	await page.route("**/profile", slow);
	await page.getByRole("link", { name: "Profile" }).click();
	await expect(bar).toBeVisible();
	await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
});
