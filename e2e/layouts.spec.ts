import { expect, test, type Page } from "@playwright/test";

// The menu's scroll position, and whether its node is the one marked before
// (kept, not rebuilt).
const menu = (page: Page) =>
	page.getByRole("navigation", { name: "Settings menu" }).evaluate((nav) => ({
		scrollTop: nav.scrollTop,
		marked: (nav as HTMLElement).dataset["marked"] === "yes",
	}));

const settle = async (page: Page, path: string) => {
	await page.goto(path);
	await page.waitForLoadState("networkidle");
};

test.describe("without JavaScript", () => {
	test.use({ javaScriptEnabled: false });
	test("SSR renders the screen inside its layouts", async ({ page }) => {
		await page.goto("/settings/account");
		await expect(page.getByText("Example settings")).toBeVisible();
		await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
		await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
	});
});

test("a layout shared by two screens survives the visit: state, DOM, scroll, focus, typed text", async ({ page }) => {
	await settle(page, "/settings/account");
	await page.getByLabel("Search settings").fill("mail");
	await page.getByRole("button", { name: "Pin menu" }).click();
	await page.getByRole("button", { name: "Expanded 0 times" }).click();
	await page.getByLabel("Account draft").fill("unsaved");
	// Scrolled to its end, where the links are: the click doesn't scroll it.
	const scrollTop = await page.getByRole("navigation", { name: "Settings menu" }).evaluate((n) => {
		(n as HTMLElement).dataset["marked"] = "yes";
		n.scrollTop = n.scrollHeight;
		return n.scrollTop;
	});
	expect(scrollTop).toBeGreaterThan(0);

	await page.getByRole("link", { name: "Notifications" }).click();
	await expect(page).toHaveURL(/\/settings\/notifications$/);
	await expect(page.getByRole("heading", { name: "Notifications" })).toBeVisible();
	await expect(page).toHaveTitle("Notifications - Example");

	// Both layouts kept: Model, typed text, the same nodes, scroll, focus.
	await expect(page.getByLabel("Search settings")).toHaveValue("mail");
	await expect(page.getByRole("button", { name: "Unpin menu" })).toHaveAttribute("aria-pressed", "true");
	await expect(page.getByRole("button", { name: "Expanded 1 times" })).toBeVisible();
	expect(await menu(page)).toEqual({ scrollTop, marked: true });
	expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Notifications");
	// The screen itself remounted.
	await expect(page.getByLabel("Notifications draft")).toHaveValue("");
});

test("nested: leaving the inner layout drops it, the outer one stays; back keeps the outer one", async ({ page }) => {
	await settle(page, "/settings/account");
	await page.getByLabel("Search settings").fill("mail");
	await page.getByRole("button", { name: "Expanded 0 times" }).click();
	await page.getByRole("navigation", { name: "Settings menu" }).evaluate((n) => {
		(n as HTMLElement).dataset["marked"] = "yes";
	});

	// Help sets its own layout, the outer one only.
	await page.getByRole("link", { name: "Help" }).click();
	await expect(page.getByRole("heading", { name: "Help" })).toBeVisible();
	await expect(page.getByRole("region", { name: "Profile group" })).toHaveCount(0);
	await expect(page.getByLabel("Search settings")).toHaveValue("mail");

	// Back to Account: the inner layout is a new one, the outer one the same.
	await page.goBack();
	await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
	await expect(page.getByRole("button", { name: "Expanded 0 times" })).toBeVisible();
	await expect(page.getByLabel("Search settings")).toHaveValue("mail");
	expect((await menu(page)).marked).toBe(true);
});

test("a screen without the layout unmounts it; coming back mounts a fresh one", async ({ page }) => {
	await settle(page, "/settings/account");
	await page.getByLabel("Search settings").fill("mail");
	await page.getByRole("link", { name: "Log in" }).click();
	await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
	await expect(page.getByLabel("Search settings")).toHaveCount(0);
	await page.goBack();
	await expect(page.getByLabel("Search settings")).toHaveValue("");
});
