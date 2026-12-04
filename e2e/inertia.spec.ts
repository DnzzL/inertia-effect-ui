import { expect, test } from "@playwright/test";

const email = `ada${Date.now()}@example.com`;

test("register (validation errors), login, create a page, partial reload, logout", async ({
	page,
}) => {
	// The XHRs prove the protocol, not just the screens.
	const inertia: string[] = [];
	page.on("request", (r) => {
		const h = r.headers();
		if (h["x-inertia"])
			inertia.push(
				`${r.method()} ${new URL(r.url()).pathname} xsrf=${h["x-xsrf-token"] ? "yes" : "no"} partial=${h["x-inertia-partial-data"] ?? "-"}`,
			);
	});

	// Initial page object comes from <script data-page>, no XHR for it.
	await page.goto("/login");
	await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();

	// Navigation by link: a visit, not a document load.
	await page.getByRole("link", { name: "Create an account" }).click();
	await expect(page).toHaveURL(/\/register$/);
	await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();

	// Validation: the server answers 303 back, errors arrive in props.errors, typed values survive (preserveState).
	await page.getByLabel("Name").fill("Ada");
	await page.getByLabel("Email").fill("not-an-email");
	await page.getByLabel("Password", { exact: true }).fill("short");
	await page.getByLabel("Confirm password").fill("different");
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(page.getByRole("alert").first()).toBeVisible();
	expect(await page.getByRole("alert").count()).toBeGreaterThan(0);
	await expect(page.getByLabel("Name")).toHaveValue("Ada");
	await expect(page).toHaveURL(/\/register$/);

	// Valid registration: 302 → /dashboard → /w/<slug>/pages (redirects followed by the XHR).
	await page.getByLabel("Email").fill(email);
	await page.getByLabel("Password", { exact: true }).fill("correct horse");
	await page.getByLabel("Confirm password").fill("correct horse");
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(page).toHaveURL(/\/w\/.+\/pages$/);
	const list = page.getByRole("list", { name: "Pages" });

	// Validation error on the page form (302 back + props.errors).
	await page.getByRole("button", { name: "Create page" }).click();
	await expect(page.getByRole("alert")).toBeVisible();

	// Create a page; the redirect back refreshes the tree.
	await page.getByLabel("Title").fill("Root");
	await page.getByRole("button", { name: "Create page" }).click();
	await expect(list.getByText("Root")).toBeVisible();
	await expect(page.getByLabel("Title")).toHaveValue("");

	// Partial reload: asks for `pages` only, and replaces the history entry.
	const entries = await page.evaluate(() => history.length);
	await page.getByRole("button", { name: "Refresh" }).click();
	await expect.poll(() => inertia.some((l) => l.includes("partial=pages"))).toBe(true);
	await expect(list.getByText("Root")).toBeVisible();
	expect(await page.evaluate(() => history.length)).toBe(entries);

	// Logout, then login with the same account (validation error again with a bad password).
	await page.getByRole("button", { name: "Log out" }).click();
	await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
	await page.getByLabel("Email").fill(email);
	await page.getByLabel("Password").fill("wrong password");
	await page.getByRole("button", { name: "Log in" }).click();
	await expect(page.getByRole("alert")).toBeVisible();
	await page.getByLabel("Password").fill("correct horse");
	await page.getByRole("button", { name: "Log in" }).click();
	await expect(list.getByText("Root")).toBeVisible();

	console.log(inertia.join("\n"));
	expect(inertia.every((l) => l.includes("xsrf=yes") || l.startsWith("GET"))).toBe(true);
});

test("history: back and forward re-render from core's history state", async ({
	page,
}) => {
	await page.goto("/login");
	await page.getByRole("link", { name: "Create an account" }).click();
	await expect(page).toHaveURL(/\/register$/);
	await page.goBack();
	await expect(page).toHaveURL(/\/login$/);
	await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
	await page.goForward();
	await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
});

test("first render from <script data-page>, no XHR; a Link visit carries X-Inertia and X-Inertia-Version", async ({
	page,
}) => {
	const xhrs: Array<Record<string, string>> = [];
	page.on("request", (r) => {
		if (r.resourceType() === "xhr" || r.resourceType() === "fetch") xhrs.push(r.headers());
	});
	await page.goto("/login");
	await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
	await page.waitForLoadState("networkidle");
	expect(xhrs).toEqual([]);

	await page.getByRole("link", { name: "Create an account" }).click();
	await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
	expect(xhrs).toHaveLength(1);
	expect(xhrs[0]).toMatchObject({ "x-inertia": "true", "x-inertia-version": "v1" });
});

test("ctrl-click on a Link is left to the browser: new tab, no visit", async ({ page, context }) => {
	await page.goto("/login");
	const link = page.getByRole("link", { name: "Create an account" });
	const [tab] = await Promise.all([
		context.waitForEvent("page"),
		link.click({ modifiers: ["ControlOrMeta"] }),
	]);
	await tab.waitForLoadState();
	expect(new URL(tab.url()).pathname).toBe("/register");
	await expect(page).toHaveURL(/\/login$/);
	await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
});

// From /register (taller) to /login and back: the restored position only fits
// once /register is on the page again.
test("scroll: a visit goes to the top, back restores the position", async ({ page }) => {
	await page.setViewportSize({ width: 600, height: 100 });
	await page.goto("/register");
	const link = page.getByRole("link", { name: "I already have an account" });
	await expect(link).toBeVisible();
	const y = await page.evaluate(() => (scrollTo(0, document.body.scrollHeight), scrollY));
	expect(y).toBeGreaterThan(0);
	// Core saves the position 100 ms after the last scroll event.
	await expect
		.poll(() => page.evaluate(() => history.state?.documentScrollPosition?.top))
		.toBe(y);
	await link.click();
	await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
	await page.goBack();
	await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(y);
});
