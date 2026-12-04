import { expect, test, type Page } from "@playwright/test";

// The fake server encrypts signed-in pages (encryptHistory) and clears the
// history on logout (clearHistory); core does both with WebCrypto.
const register = async (page: Page) => {
	await page.goto("/register");
	await page.getByLabel("Name").fill("Ada");
	await page.getByLabel("Email").fill(`ada${Date.now()}${Math.random()}@example.com`);
	await page.getByLabel("Password", { exact: true }).fill("correct horse");
	await page.getByLabel("Confirm password").fill("correct horse");
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(page).toHaveURL(/\/w\/.+\/pages$/);
};

const entryIsEncrypted = (page: Page) =>
	page.evaluate(() => (window.history.state?.page as unknown) instanceof ArrayBuffer);
const historyKey = (page: Page) => page.evaluate(() => sessionStorage.getItem("historyKey"));

test("signed-in pages are encrypted in history; back and forward decrypt them", async ({ page }) => {
	await register(page);
	await expect.poll(() => entryIsEncrypted(page)).toBe(true);
	expect(await historyKey(page)).not.toBeNull();
	// No props in clear in the entry.
	expect(await page.evaluate(() => JSON.stringify(window.history.state))).not.toContain("workspace");

	await page.getByRole("link", { name: "Profile" }).click();
	await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
	await page.goBack();
	await expect(page.getByRole("heading", { name: "Ada's workspace" })).toBeVisible();
	await page.goForward();
	await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
});

test("logout clears history: back to a signed-in entry asks the server, which sends to login", async ({
	page,
}) => {
	await register(page);
	await expect.poll(() => entryIsEncrypted(page)).toBe(true);
	await page.getByRole("button", { name: "Log out" }).click();
	await expect(page).toHaveURL(/\/login$/);
	expect(await historyKey(page)).toBeNull();

	const refetched: string[] = [];
	page.on("request", (r) => {
		if (r.headers()["x-inertia"]) refetched.push(new URL(r.url()).pathname);
	});
	await page.goBack();
	// The encrypted entry can't be read: core visits its URL again.
	await expect.poll(() => refetched).toContainEqual(expect.stringMatching(/^\/w\/.+\/pages$/));
	await expect(page).toHaveURL(/\/login$/);
	await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
	await expect(page.getByRole("heading", { name: "Ada's workspace" })).toHaveCount(0);
});
