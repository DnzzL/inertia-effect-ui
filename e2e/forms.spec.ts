import { expect, test, type Page } from "@playwright/test";

// A fresh account, then the profile screen (by link: a visit).
const signIn = async (page: Page, query = "") => {
	await page.goto(`/register${query}`);
	await page.getByLabel("Name").fill("Ada");
	await page.getByLabel("Email").fill(`ada${Date.now()}${Math.random()}@example.com`);
	await page.getByLabel("Password", { exact: true }).fill("correct horse");
	await page.getByLabel("Confirm password").fill("correct horse");
	await page.getByRole("button", { name: "Create account" }).click();
	await expect(page).toHaveURL(/\/w\/.+\/pages$/);
	await page.getByRole("link", { name: "Profile" }).click();
	await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
};

const inertiaRequests = (page: Page) => {
	const seen: Array<{ method: string; path: string; headers: Record<string, string> }> = [];
	page.on("request", (r) => {
		const headers = r.headers();
		if (headers["x-inertia"])
			seen.push({ method: r.method(), path: new URL(r.url()).pathname, headers });
	});
	return seen;
};

test("error bags: two forms with a `name` field, each shows only its own error", async ({ page }) => {
	await signIn(page);
	const requests = inertiaRequests(page);
	const profile = page.getByRole("form", { name: "Profile" });
	const team = page.getByRole("form", { name: "Team" });

	await profile.getByLabel("Name").fill("");
	const response = page.waitForResponse((r) => r.request().method() === "POST");
	await profile.getByRole("button", { name: "Save profile" }).click();
	// Validation errors come as Laravel sends them: 302 back, then props.errors on the GET.
	expect((await response).status()).toBe(302);
	await expect(profile.getByRole("alert")).toHaveText("The name field is required.");
	await expect(team.getByRole("alert")).toHaveCount(0);
	expect(requests.find((r) => r.method === "POST")?.headers["x-inertia-error-bag"]).toBe("profile");

	await team.getByRole("button", { name: "Save team" }).click();
	await expect(team.getByRole("alert")).toHaveText("The team name field is required.");
	// The profile form's errors are its own: a team submit doesn't clear them.
	await expect(profile.getByRole("alert")).toHaveText("The name field is required.");
	expect(requests.filter((r) => r.method === "POST").at(-1)?.headers["x-inertia-error-bag"]).toBe("team");

	// Fixed: the error goes, the value stays, the form says so.
	await profile.getByLabel("Name").fill("Grace");
	await expect(profile.getByText("Unsaved changes")).toBeVisible();
	await profile.getByRole("button", { name: "Save profile" }).click();
	await expect(profile.getByRole("status")).toHaveText("Saved.");
	await expect(profile.getByRole("alert")).toHaveCount(0);
	await expect(profile.getByLabel("Name")).toHaveValue("Grace");
});

test("upload: multipart FormData with progress; the server got the file", async ({ page }) => {
	await signIn(page);
	const posts: string[] = [];
	page.on("request", (r) => {
		if (r.method() === "POST") posts.push(r.headers()["content-type"] ?? "");
	});
	// Was a <progress> ever drawn? The upload is quick on localhost.
	await page.evaluate(() => {
		const w = window as unknown as { sawProgress: boolean };
		w.sawProgress = false;
		new MutationObserver(() => {
			if (document.querySelector("progress")) w.sawProgress = true;
		}).observe(document.body, { childList: true, subtree: true });
	});
	const profile = page.getByRole("form", { name: "Profile" });
	await profile.getByLabel("Avatar").setInputFiles({
		name: "avatar.png",
		mimeType: "image/png",
		buffer: Buffer.alloc(8_000_000, 1),
	});
	await profile.getByRole("button", { name: "Save profile" }).click();
	await expect(page.getByLabel("Current avatar")).toHaveText("avatar.png (8000000 bytes)");
	await expect(profile.getByRole("status")).toHaveText("Saved.");
	// The file is the server's now: the input is empty and the form clean.
	expect(await profile.getByLabel("Avatar").evaluate((i: HTMLInputElement) => i.files?.length)).toBe(0);
	await expect(profile.getByText("Unsaved changes")).toHaveCount(0);
	expect(posts[0]).toMatch(/^multipart\/form-data; boundary=/);
	expect(await page.evaluate(() => (window as unknown as { sawProgress: boolean }).sawProgress)).toBe(true);
	await expect(page.locator("progress")).toHaveCount(0);
});

test("reset empties a chosen file in the input too", async ({ page }) => {
	await signIn(page);
	const profile = page.getByRole("form", { name: "Profile" });
	await profile.getByLabel("Avatar").setInputFiles({ name: "a.png", mimeType: "image/png", buffer: Buffer.from("png") });
	await expect(profile.getByText("Unsaved changes")).toBeVisible();
	await profile.getByRole("button", { name: "Reset" }).click();
	await expect(profile.getByText("Unsaved changes")).toHaveCount(0);
	expect(await profile.getByLabel("Avatar").evaluate((i: HTMLInputElement) => i.files?.length)).toBe(0);
});

test("raw 422 JSON (not Inertia): core's modal shows it, the form reports the failure, no field errors", async ({
	page,
}) => {
	await signIn(page);
	await page.getByRole("button", { name: "Save strictly" }).click();
	const dialog = page.locator("dialog#inertia-error-dialog");
	await expect(dialog).toBeVisible();
	await expect(dialog.frameLocator("iframe").locator("body")).toContainText("The name is invalid.");
	await expect(page.getByRole("form", { name: "Strict" }).getByRole("alert")).toHaveText(
		"The request failed (422).",
	);
	await expect(page.getByRole("form", { name: "Profile" }).getByRole("alert")).toHaveCount(0);
});

test("500 HTML (not Inertia): core's modal with the server's page; the URL stays", async ({ page }) => {
	await signIn(page);
	await page.getByRole("link", { name: "Crash" }).click();
	const dialog = page.locator("dialog#inertia-error-dialog");
	await expect(dialog).toBeVisible();
	await expect(dialog.frameLocator("iframe").getByRole("heading")).toHaveText("Server Error");
	await expect(page).toHaveURL(/\/profile$/);
});

test("errorDialog: false cancels core's httpException event: no modal, the form still reports the failure", async ({
	page,
}) => {
	await signIn(page, "?errorDialog=off");
	await page.getByRole("button", { name: "Save strictly" }).click();
	await expect(page.getByRole("form", { name: "Strict" }).getByRole("alert")).toHaveText(
		"The request failed (422).",
	);
	await expect(page.locator("dialog#inertia-error-dialog")).toHaveCount(0);
});

test("409 + X-Inertia-Redirect: core visits the new address by XHR, no reload", async ({ page }) => {
	await signIn(page);
	const requests = inertiaRequests(page);
	await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
	await page.getByRole("link", { name: "Old profile address" }).click();
	await expect.poll(() => requests.map((r) => `${r.method} ${r.path}`)).toEqual([
		"GET /old-profile",
		"GET /profile",
	]);
	await expect(page).toHaveURL(/\/profile$/);
	await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
	expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
});

test("409 + X-Inertia-Redirect on a form submit: core follows it, the submit succeeds", async ({ page }) => {
	await signIn(page);
	const requests = inertiaRequests(page);
	const form = page.getByRole("form", { name: "Old address" });
	await form.getByRole("button", { name: "Save at the old address" }).click();
	await expect(form.getByRole("status")).toHaveText("Saved.");
	await expect(form.getByRole("alert")).toHaveCount(0);
	expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual(["POST /old-profile", "GET /profile"]);
	await expect(page).toHaveURL(/\/profile$/);
});

test("409 + X-Inertia-Location: a new asset version makes the next visit a hard reload", async ({
	page,
}) => {
	await signIn(page);
	await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
	await page.request.get("/__version?v=v2");
	try {
		const statuses: number[] = [];
		page.on("response", (r) => {
			if (r.request().headers()["x-inertia"]) statuses.push(r.status());
		});
		await page.getByRole("link", { name: "Pages" }).click();
		await expect(page).toHaveURL(/\/w\/.+\/pages$/);
		await expect(page.getByRole("heading", { name: "Ada's workspace" })).toBeVisible();
		expect(statuses[0]).toBe(409);
		// A document load: the old window state is gone, the new page has the new version.
		expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBeUndefined();
		const version = await page.evaluate(
			() => JSON.parse(document.querySelector("script[data-page]")!.textContent!).version,
		);
		expect(version).toBe("v2");
	} finally {
		await page.request.get("/__version");
	}
});

test("preferences: textarea, select, checkbox, checkbox group, radio; transform trims; the screen's errors and clearErrors", async ({ page }) => {
	await signIn(page);
	const bodies: unknown[] = [];
	page.on("request", (r) => {
		if (r.method() === "POST" && new URL(r.url()).pathname === "/preferences") bodies.push(r.postDataJSON());
	});
	const form = page.getByRole("form", { name: "Preferences" });

	// The server's errors: a long bio.
	await form.getByLabel("Bio").fill("x".repeat(81));
	await form.getByRole("button", { name: "Save preferences" }).click();
	await expect(form.getByRole("alert")).toHaveText("The bio may not be greater than 80 characters.");
	await form.getByRole("button", { name: "Clear errors" }).click();
	await expect(form.getByRole("alert")).toHaveCount(0);

	// The screen's own error (setError): three topics.
	for (const topic of ["php", "go", "rust"]) await form.getByLabel(topic).check();
	await form.getByRole("button", { name: "Check" }).click();
	await expect(form.getByRole("alert")).toHaveText("Pick at most two topics.");
	await form.getByLabel("go").uncheck();
	await form.getByRole("button", { name: "Check" }).click();
	await expect(form.getByRole("alert")).toHaveCount(0);

	await form.getByLabel("Bio").fill("  Writes Go.  ");
	await form.getByLabel("Timezone").selectOption("Europe/Paris");
	await form.getByLabel("Newsletter").check();
	await form.getByLabel("dark").check();
	await form.getByRole("button", { name: "Save preferences" }).click();
	await expect(form.getByRole("status")).toHaveText("Saved.");
	expect(bodies.at(-1)).toEqual({
		bio: "Writes Go.",
		timezone: "Europe/Paris",
		newsletter: true,
		topics: ["php", "rust"],
		theme: "dark",
	});
	await expect(page.getByLabel("Saved preferences")).toHaveText(
		'"Writes Go.", Europe/Paris, newsletter on, php+rust, dark',
	);
	// The fields keep what was typed, the transform only shaped the request.
	await expect(form.getByLabel("Bio")).toHaveValue("  Writes Go.  ");
	await expect(form.getByLabel("Timezone")).toHaveValue("Europe/Paris");
	await expect(form.getByLabel("Newsletter")).toBeChecked();
	await expect(form.getByLabel("go")).not.toBeChecked();
	await expect(form.getByLabel("dark")).toBeChecked();
});
