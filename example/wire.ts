// The wire panel (#wire, written into the HTML by vite.config.ts): every
// request core sends and what came back, read around core's HTTP client.
// Demo chrome only: aria-hidden, never touches #app, never removes a node
// (hydration checks count removed nodes).
import {
	http,
	HttpCancelledError,
	HttpResponseError,
	type HttpClient,
	type HttpRequestConfig,
	type HttpResponse,
} from "@inertiajs/core";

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

// The answer shows once its request line has written itself in (at once
// under prefers-reduced-motion: no animation runs).
const after = (entry: HTMLLIElement, lines: ReadonlyArray<HTMLElement>) =>
	void Promise.all(entry.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))).then(() =>
		entry.append(...lines),
	);

interface Request {
	readonly entry: HTMLLIElement;
	readonly method: string;
	readonly partial: string | null;
}

const answer = (request: Request, response: Pick<HttpResponse, "status"> & { data: unknown }) => {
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

/** What the panel does with one request's outcome. */
export interface Tracked {
	readonly response: (response: HttpResponse) => void;
	readonly error: (error: unknown) => void;
}

// `inner` with each request's outcome handed to what `open` made of that
// request: paired by the call itself, never by arrival order (concurrent
// partial reloads answer in any order). `undefined` → not tracked.
export const tracking = (
	inner: HttpClient,
	open: (config: HttpRequestConfig) => Tracked | undefined,
): HttpClient => ({
	request: (config) => {
		const tracked = open(config);
		return tracked === undefined
			? inner.request(config)
			: inner.request(config).then(
					(response) => (tracked.response(response), response),
					(error: unknown) => {
						tracked.error(error);
						throw error;
					},
				);
	},
});

// The request line, and the handlers of its outcome.
const open = (config: HttpRequestConfig): Tracked | undefined => {
	const list = document.querySelector("#wire ol");
	if (list === null || header(config.headers, "X-Inertia") === null) return undefined;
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
	const request = { entry, method, partial };
	return {
		response: (response) => answer(request, response),
		error: (error) =>
			error instanceof HttpResponseError
				? answer(request, error.response)
				: after(entry, [line([["note", error instanceof HttpCancelledError ? "cancelled" : "network error"]])]),
	};
};

if (typeof document !== "undefined") http.setClient(tracking(http.getClient(), open));
