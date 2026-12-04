// The wire panel (#wire, written into the HTML by vite.config.ts): every
// request core sends and what came back, from core's own http hooks.
// Demo chrome only: aria-hidden, never touches #app, never removes a node
// (hydration checks count removed nodes).
import { http, HttpCancelledError, HttpResponseError, type HttpResponse } from "@inertiajs/core";

type Part = readonly [className: string, text: string];

// `writes`: the request line, the one that animates in.
const line = (parts: ReadonlyArray<Part>, writes = false) => {
	const div = document.createElement("div");
	div.className = writes ? "line new" : "line";
	for (const [className, text] of parts) {
		const span = document.createElement("span");
		if (className) span.className = className;
		span.textContent = text;
		div.append(span);
	}
	return div;
};

const pathOf = (url: string) => {
	const u = new URL(url, location.href);
	return u.pathname + u.search;
};

const header = (headers: Record<string, unknown> | undefined, name: string) => {
	const key = Object.keys(headers ?? {}).find((k) => k.toLowerCase() === name.toLowerCase());
	return key === undefined ? null : String(headers![key]);
};

// Requests in flight, oldest first: core's response hook doesn't say which
// request it answers, and the example sends one at a time.
const pending: Array<{ entry: HTMLLIElement; method: string; partial: string | null }> = [];

// The answer shows once its request line has written itself in (at once
// under prefers-reduced-motion: no animation runs).
const after = (entry: HTMLLIElement, lines: ReadonlyArray<HTMLElement>) =>
	void Promise.all(entry.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))).then(() =>
		entry.append(...lines),
	);

const answer = (response: Pick<HttpResponse, "status"> & { data: unknown }) => {
	const request = pending.shift();
	if (request === undefined) return;
	const page = (() => {
		try {
			return (typeof response.data === "string" ? JSON.parse(response.data) : response.data) as {
				component?: string;
				props?: Record<string, unknown>;
			};
		} catch {
			return null;
		}
	})();
	if (page?.component === undefined) {
		after(request.entry, [line([["chip error", String(response.status)], ["note", "not an Inertia page"]])]);
		return;
	}
	const props = page.props ?? {};
	const errors = Object.keys((props["errors"] ?? {}) as object);
	// Errors get their own coral line; a mutation that went through is mint.
	const status = errors.length === 0 && request.method !== "GET" ? "chip success" : "chip response";
	after(request.entry, [
		line([
			[status, String(response.status)],
			["", page.component],
			["note", request.partial !== null ? `props: ${Object.keys(props).join(", ")}` : ""],
		]),
		...(errors.length > 0 ? [line([["chip error", "errors"], ["", errors.join(", ")]])] : []),
	]);
};

http.onRequest((config) => {
	const list = document.querySelector("#wire ol");
	if (list === null || header(config.headers, "X-Inertia") === null) return config;
	const method = config.method.toUpperCase();
	const partial = header(config.headers, "X-Inertia-Partial-Data");
	const purpose = header(config.headers, "Purpose") === "prefetch" ? "prefetch" : "";
	const entry = document.createElement("li");
	entry.append(
		line(
			[
				["chip request", method],
				["", pathOf(config.url)],
				["note", partial !== null ? `only: ${partial}` : purpose],
			],
			true,
		),
	);
	list.append(entry);
	pending.push({ entry, method, partial });
	return config;
});
http.onResponse((response) => {
	answer(response);
	return response;
});
http.onError((error) => {
	if (error instanceof HttpResponseError) answer(error.response);
	else
	{
		const request = pending.shift();
		if (request !== undefined)
			after(request.entry, [line([["note", error instanceof HttpCancelledError ? "cancelled" : "network error"]])]);
	}
});
