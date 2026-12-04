import { expect, test, type Page } from "@playwright/test";

const register = async (page: Page) => {
	await page.goto("/register");
	await page.getByLabel("Name").fill("Ada");
	await page.getByLabel("Email").fill(`ada${Date.now()}${Math.random()}@example.com`);
	await page.getByLabel("Password", { exact: true }).fill("correct horse");
	await page.getByLabel("Confirm password").fill("correct horse");
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(page).toHaveURL(/\/w\/.+\/pages$/);
};

// Before any script runs: keeps the first element matching `selector` the
// HTML parser inserts (the server's), and every element removed from the page.
const watchServerNodes = (page: Page, selector: string) =>
	page.addInitScript((selector) => {
		const w = window as unknown as { serverNode?: Element | undefined; removed: string[] };
		w.removed = [];
		new MutationObserver((records) => {
			for (const r of records) {
				for (const n of r.removedNodes)
					if (n instanceof Element) w.removed.push(n.outerHTML.slice(0, 80));
				w.serverNode ??= document.querySelector(selector) ?? undefined;
			}
		}).observe(document, { childList: true, subtree: true });
	}, selector);

const sameServerNode = (page: Page, selector: string) =>
	page.evaluate(
		(selector) => {
			const w = window as unknown as { serverNode?: Element };
			return w.serverNode !== undefined && w.serverNode === document.querySelector(selector);
		},
		selector,
	);

test.describe("without JavaScript", () => {
	test.use({ javaScriptEnabled: false });
	test("the server's HTML shows the page", async ({ page }) => {
		await page.goto("/login");
		await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
		await expect(page.getByLabel("Email")).toBeVisible();
		await expect(page.locator("#app")).toHaveAttribute("data-server-rendered", "true");
	});
});

test("hydration adopts the server's nodes, none rebuilt, and the page is live", async ({ page }) => {
	await watchServerNodes(page, "#app h1");
	await page.goto("/login");
	await page.waitForLoadState("networkidle");
	expect(await sameServerNode(page, "#app h1")).toBe(true);
	expect(await page.evaluate(() => (window as unknown as { removed: string[] }).removed)).toEqual([]);
	// Typed into the server's input, submitted by the hydrated form.
	await page.getByLabel("Email").fill("nobody@example.com");
	await page.getByLabel("Password").fill("wrong password");
	await page.getByRole("button", { name: "Log in" }).click();
	await expect(page.getByRole("alert")).toContainText("These credentials do not match");
	await page.getByRole("link", { name: "Create an account" }).click();
	await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
});

test("a signed-in page with a BigInt hydrates too: polling updates the server's node", async ({
	page,
}) => {
	await register(page);
	await watchServerNodes(page, '#app [aria-label="Metrics"]');
	await page.goto("/feed");
	// 2^53 + 1 from the server's HTML, then from the client's polls.
	await expect(page.getByLabel("Metrics")).toContainText("9007199254740993 views · 1 online · polled 0");
	await expect(page.getByLabel("Metrics")).toContainText("polled 2", { timeout: 5000 });
	await expect(page.getByLabel("Metrics")).toContainText("9007199254740993 views");
	expect(await sameServerNode(page, '#app [aria-label="Metrics"]')).toBe(true);
});

test("SSR server down: the page comes without its HTML and renders on the client", async ({
	page,
	context,
}) => {
	await context.addCookies([{ name: "ssr", value: "down", url: "http://localhost:5174" }]);
	const response = await page.goto("/login");
	expect(await response!.text()).not.toContain("data-server-rendered");
	await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
	await page.getByRole("link", { name: "Create an account" }).click();
	await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
});
