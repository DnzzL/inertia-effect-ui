import { expect, test, type Page } from "@playwright/test";

// Records the README demo of example/ to test-results/demo.webm (docs/demo.md
// turns it into docs/assets/). Each beat is asserted, so the clip shows what it claims.

// A caption bar, outside #app: what the viewer is looking at.
const caption = (page: Page, text: string) =>
	page.evaluate((text) => {
		let bar = document.getElementById("demo-caption");
		if (!bar) {
			bar = document.createElement("div");
			bar.id = "demo-caption";
			bar.style.cssText =
				"position:fixed;left:0;right:0;bottom:0;padding:12px 20px;font:600 20px system-ui;" +
				"background:#111;color:#fff;z-index:9999";
			document.body.append(bar);
		}
		bar.textContent = text;
	}, text);

// Video has no cursor: outline the target (only it), pause, click.
const click = async (page: Page, target: ReturnType<Page["getByRole"]>) => {
	await target.evaluate((el: HTMLElement) => {
		for (const old of document.querySelectorAll<HTMLElement>("[data-demo-target]")) {
			old.style.outline = "";
			delete old.dataset["demoTarget"];
		}
		el.dataset["demoTarget"] = "";
		el.style.outline = "3px solid #f59e0b";
	});
	await page.waitForTimeout(700);
	await target.click();
};

const type = (target: ReturnType<Page["getByLabel"]>, text: string) =>
	target.pressSequentially(text, { delay: 70 });

test("demo", async ({ browser }) => {
	const context = await browser.newContext({
		viewport: { width: 1280, height: 720 },
		recordVideo: { dir: "test-results/demo", size: { width: 1280, height: 720 } },
	});
	// The video ignores deviceScaleFactor: zoom like the browser's Ctrl+ so the text reads.
	// Set as soon as the parser inserts <html>, before the first paint.
	await context.addInitScript(() =>
		new MutationObserver((_, observer) => {
			if (!document.documentElement) return;
			document.documentElement.style.zoom = "1.6";
			observer.disconnect();
		}).observe(document, { childList: true }),
	);
	const page = await context.newPage();

	// 1. SSR: the app's script blocked, the server's HTML alone.
	await page.route("**/example/main.ts", (route) => route.abort());
	await page.goto("/login");
	await expect(page.locator("#app")).toHaveAttribute("data-server-rendered", "true");
	await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
	await caption(page, "1 · App JS blocked: the server-rendered HTML alone");
	await page.waitForTimeout(3500);

	// 2. Hydration: the server's nodes adopted, none removed (as e2e/ssr.spec.ts).
	await page.addInitScript(() => {
		const w = window as unknown as { serverH1?: Element | undefined; removed: string[] };
		w.removed = [];
		new MutationObserver((records) => {
			for (const r of records) {
				for (const n of r.removedNodes) if (n instanceof Element) w.removed.push(n.outerHTML.slice(0, 80));
				w.serverH1 ??= document.querySelector("#app h1") ?? undefined;
			}
		}).observe(document, { childList: true, subtree: true });
	});
	await page.unroute("**/example/main.ts");
	await page.reload();
	await page.waitForLoadState("networkidle");
	expect(
		await page.evaluate(() => {
			const w = window as unknown as { serverH1?: Element; removed: string[] };
			return { same: w.serverH1 !== undefined && w.serverH1 === document.querySelector("#app h1"), removed: w.removed };
		}),
	).toEqual({ same: true, removed: [] });
	await caption(page, "2 · App JS on: hydrates the server's HTML, no node rebuilt");
	await page.waitForTimeout(2500);

	// 3. Link: a client-side visit, no full reload (the window marker survives).
	await page.evaluate(() => ((window as unknown as { demo: boolean }).demo = true));
	await caption(page, "3 · Link: client-side visit, no full page reload");
	await click(page, page.getByRole("link", { name: "Create an account" }));
	await expect(page).toHaveURL(/\/register$/);
	expect(await page.evaluate(() => (window as unknown as { demo?: boolean }).demo)).toBe(true);
	await page.waitForTimeout(1500);

	// 4. Form: the server's validation errors, then success.
	await caption(page, "4 · Form: the server's validation errors, per field");
	await type(page.getByLabel("Name"), "Ada");
	await type(page.getByLabel("Email"), "ada@example");
	await type(page.getByLabel("Password", { exact: true }), "short");
	await click(page, page.getByRole("button", { name: "Register" }));
	await expect(page.getByRole("alert")).toHaveCount(2);
	await page.waitForTimeout(3000);

	await caption(page, "5 · Fixed and resubmitted: the server redirects");
	await page.getByLabel("Email").fill("");
	await type(page.getByLabel("Email"), `ada${Date.now()}@example.com`);
	await page.getByLabel("Password", { exact: true }).fill("");
	await type(page.getByLabel("Password", { exact: true }), "correct horse");
	await type(page.getByLabel("Confirm password"), "correct horse");
	await click(page, page.getByRole("button", { name: "Register" }));
	await expect(page).toHaveURL(/\/w\/.+\/pages$/);
	await type(page.getByLabel("Title"), "Roadmap");
	await click(page, page.getByRole("button", { name: "Add" }));
	await expect(page.getByRole("list", { name: "Pages" }).getByText("Roadmap")).toBeVisible();
	await page.waitForTimeout(1500);

	// 6. Partial reload: only the `stats` prop is asked for.
	await caption(page, `6 · Partial reload: only the "stats" prop is fetched`);
	const partial = page.waitForRequest((r) => r.headers()["x-inertia-partial-data"] === "stats");
	await click(page, page.getByRole("button", { name: "Load stats" }));
	await partial;
	await expect(page.getByRole("region", { name: "Stats" })).toContainText("1 pages");
	expect(await page.evaluate(() => (window as unknown as { demo?: boolean }).demo)).toBe(true);
	await page.waitForTimeout(3000);

	await context.close();
	await page.video()!.saveAs("test-results/demo.webm");
});
