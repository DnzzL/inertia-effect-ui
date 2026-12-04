import { expect, test, type Page } from "@playwright/test";

// The document head's tags a screen manages, as [name, content].
const metas = (page: Page) =>
	page.evaluate(() =>
		[...document.head.querySelectorAll("meta[name]")].map((m) => [
			m.getAttribute("name"),
			m.getAttribute("content"),
		]),
	);

test.describe("without JavaScript", () => {
	test.use({ javaScriptEnabled: false });
	test("the SSR head holds the screen's title, through the callback, and its tags", async ({ page }) => {
		await page.goto("/login");
		await expect(page).toHaveTitle("Log in - Example");
		expect(await metas(page)).toEqual([
			["description", "Account: login"],
			["robots", "noindex"],
		]);
	});
});

test("hydration adopts the SSR head: one title, no duplicate tag", async ({ page }) => {
	await page.goto("/login");
	await page.waitForLoadState("networkidle");
	await expect(page).toHaveTitle("Log in - Example");
	expect(await page.locator("head title").count()).toBe(1);
	expect(await metas(page)).toEqual([
		["description", "Account: login"],
		["robots", "noindex"],
	]);
});

test("a visit replaces the head: new title and tags, the last screen's others gone", async ({ page }) => {
	await page.goto("/login");
	await page.getByRole("link", { name: "Create an account" }).click();
	await expect(page).toHaveTitle("Create an account - Example");
	expect(await metas(page)).toEqual([
		["description", "Account: register"],
		["robots", "noindex"],
	]);
	await page.getByLabel("Name").fill("Ada");
	await page.getByLabel("Email").fill(`ada${Date.now()}${Math.random()}@example.com`);
	await page.getByLabel("Password", { exact: true }).fill("correct horse");
	await page.getByLabel("Confirm password").fill("correct horse");
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(page).toHaveTitle("Pages - Example");
	// robots was the auth screens' only: removed; description keyed: replaced.
	expect(await metas(page)).toEqual([["description", "Your pages"]]);
	await page.goBack();
	await expect(page).toHaveTitle("Create an account - Example");
});

test("SSR server down: the client sets the head over the shell's title", async ({ page, context }) => {
	await context.addCookies([{ name: "ssr", value: "down", url: "http://localhost:5174" }]);
	await page.goto("/login");
	await expect(page).toHaveTitle("Log in - Example");
	expect(await metas(page)).toEqual([
		["description", "Account: login"],
		["robots", "noindex"],
	]);
});
