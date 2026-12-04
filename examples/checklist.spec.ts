import { writeFileSync, rmSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// The checklist of https://inertiajs.com/docs/v3/advanced/building-an-adapter#verifying-your-adapter,
// run against a real Inertia server (playwright.examples.config.ts picks it).
const SERVER = process.env["EXAMPLE_SERVER"] === "laravel-php" ? "Laravel PHP" : "Laravel Go";
const VERSION_FILE = new URL(
	`./${process.env["EXAMPLE_SERVER"] ?? "laravel-go"}/inertia-version`,
	import.meta.url,
);

// A full page load wipes window, a client-side swap doesn't.
const mark = (page: Page) => page.evaluate(() => ((window as any).marked = true));
const marked = (page: Page) => page.evaluate(() => (window as any).marked === true);

test.afterEach(() => rmSync(VERSION_FILE, { force: true }));

test("first page load renders the page component, no XHR", async ({ page }) => {
	const xhrs: string[] = [];
	page.on("request", (r) => r.headers()["x-inertia"] && xhrs.push(r.url()));
	await page.goto("/");
	await expect(page.getByRole("heading", { name: `Example on ${SERVER}` })).toBeVisible();
	expect(xhrs).toEqual([]);
});

test("clicking a Link swaps the component without a full page reload", async ({ page }) => {
	await page.goto("/");
	await mark(page);
	await page.getByRole("link", { name: "Contact" }).click();
	await expect(page.getByRole("heading", { name: "Contact" })).toBeVisible();
	await expect(page).toHaveURL(/\/contact$/);
	expect(await marked(page)).toBe(true);
});

// Not in the official checklist: Inertia's persistent layouts.
test("the persistent layout survives a visit: typed text kept, the screen swapped", async ({ page }) => {
	await page.goto("/");
	await page.getByLabel("Notes").fill("kept");
	await page.getByRole("link", { name: "Contact" }).click();
	await expect(page.getByRole("heading", { name: "Contact" })).toBeVisible();
	await expect(page.getByLabel("Notes")).toHaveValue("kept");
});

test("the title follows the page: its own title through the title callback", async ({ page }) => {
	await page.goto("/");
	await expect(page).toHaveTitle("Home - Example");
	await page.getByRole("link", { name: "Contact" }).click();
	await expect(page).toHaveTitle("Contact - Example");
	await page.goBack();
	await expect(page).toHaveTitle("Home - Example");
});

test("submitting invalid data redirects back and shows the validation errors", async ({ page }) => {
	await page.goto("/contact");
	await page.getByLabel("Email").fill("not an email");
	await page.getByRole("button", { name: "Send" }).click();
	await expect(page.getByRole("alert")).toHaveCount(4);
	await expect(page).toHaveURL(/\/contact$/);
	await expect(page.getByLabel("Email")).toHaveValue("not an email");

	await page.getByLabel("Name").fill("Ada");
	await page.getByLabel("Email").fill("ada@example.com");
	// A select, a textarea and a checkbox: a string, a string, a boolean in the JSON.
	await page.getByLabel("Topic").selectOption("support");
	await page.getByLabel("Message").fill("Hello");
	await page.getByLabel("I accept the terms").check();
	const sent = page.waitForRequest((r) => r.method() === "POST");
	await page.getByRole("button", { name: "Send" }).click();
	expect((await sent).postDataJSON()).toEqual({
		name: "Ada",
		email: "ada@example.com",
		topic: "support",
		message: "Hello",
		terms: true,
	});
	await expect(page.getByRole("heading", { name: `Example on ${SERVER}` })).toBeVisible();
});

test("a partial reload returns only the requested props and the errors prop", async ({ page }) => {
	await page.goto("/");
	const time = await page.getByLabel("Server time").textContent();
	const [response] = await Promise.all([
		page.waitForResponse((r) => r.request().headers()["x-inertia-partial-data"] === "time"),
		page.getByRole("button", { name: "Refresh time" }).click(),
	]);
	expect(Object.keys((await response.json()).props).sort()).toEqual(["errors", "time"]);
	await expect(page.getByLabel("Server time")).not.toHaveText(time!);
	// Core merged it: the props it didn't ask for are still on screen.
	await expect(page.getByRole("heading", { name: `Example on ${SERVER}` })).toBeVisible();
});

test("changing the asset version makes the next visit reload the full page", async ({ page }) => {
	await page.goto("/");
	await mark(page);
	writeFileSync(VERSION_FILE, `deploy-${Date.now()}`);
	await page.getByRole("link", { name: "Contact" }).click();
	await expect(page.getByRole("heading", { name: "Contact" })).toBeVisible();
	expect(await marked(page)).toBe(false);
});
