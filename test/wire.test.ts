import {
	HttpCancelledError,
	HttpNetworkError,
	HttpResponseError,
	type HttpClient,
	type HttpRequestConfig,
	type HttpResponse,
} from "@inertiajs/core";
import { expect, test } from "vitest";
import { tracking } from "../example/wire.ts";

// The demo's wire panel pairs each answer with its request. A fake client:
// each request waits until the case settles it, in the case's order.
type Outcome = { ok: string } | { status: number } | "cancelled" | "network";

const settle = (url: string, outcome: Outcome) =>
	typeof outcome === "object" && "ok" in outcome
		? Promise.resolve<HttpResponse>({ status: 200, data: outcome.ok, headers: {} })
		: Promise.reject(
				outcome === "cancelled"
					? new HttpCancelledError("cancelled", url)
					: outcome === "network"
						? new HttpNetworkError("down", url)
						: new HttpResponseError("failed", { status: outcome.status, data: url, headers: {} }, url),
			);

const cases: Array<{
	name: string;
	// Settle order, by url; same inner array = the same tick.
	order: ReadonlyArray<ReadonlyArray<string>>;
	outcomes: Record<string, Outcome>;
	expected: Record<string, string>;
}> = [
	{
		name: "sequential",
		order: [["/a"], ["/b"]],
		outcomes: { "/a": { ok: "A" }, "/b": { ok: "B" } },
		expected: { "/a": "200 A", "/b": "200 B" },
	},
	{
		name: "out of order (the 800 ms answer after the 300 ms one)",
		order: [["/trending"], ["/suggestions"]].reverse(),
		outcomes: { "/trending": { ok: "trending" }, "/suggestions": { ok: "suggestions" } },
		expected: { "/trending": "200 trending", "/suggestions": "200 suggestions" },
	},
	{
		name: "same time",
		order: [["/b", "/a"]],
		outcomes: { "/a": { ok: "A" }, "/b": { ok: "B" } },
		expected: { "/a": "200 A", "/b": "200 B" },
	},
	{
		name: "error response",
		order: [["/b"], ["/a"]],
		outcomes: { "/a": { ok: "A" }, "/b": { status: 500 } },
		expected: { "/a": "200 A", "/b": "500 /b" },
	},
	{
		name: "aborted request and network error",
		order: [["/b"], ["/c"], ["/a"]],
		outcomes: { "/a": { ok: "A" }, "/b": "cancelled", "/c": "network" },
		expected: { "/a": "200 A", "/b": "cancelled", "/c": "network error" },
	},
];

test.each(cases)("each answer reaches its own request: $name", async ({ order, outcomes, expected }) => {
	const gates = new Map<string, () => void>();
	const inner: HttpClient = {
		request: (config) =>
			new Promise<void>((go) => gates.set(config.url, go)).then(() => settle(config.url, outcomes[config.url]!)),
	};
	const seen: Record<string, string> = {};
	const client = tracking(inner, (config: HttpRequestConfig) => ({
		response: (response) => void (seen[config.url] = `${response.status} ${response.data}`),
		error: (error) =>
			void (seen[config.url] =
				error instanceof HttpResponseError
					? `${error.response.status} ${error.response.data}`
					: error instanceof HttpCancelledError
						? "cancelled"
						: "network error"),
	}));
	const urls = Object.keys(outcomes);
	// All sent first, then answered in the case's order.
	const results = urls.map((url) =>
		client.request({ method: "get", url }).then(
			(response) => response.data,
			(error: Error) => error.constructor.name,
		),
	);
	await Promise.resolve();
	for (const tick of order) {
		for (const url of tick) gates.get(url)!();
		await new Promise((r) => setTimeout(r, 0));
	}
	// What core gets is untouched: the response, or the error rethrown.
	expect(await Promise.all(results)).toEqual(
		urls.map((url) => {
			const outcome = outcomes[url]!;
			return typeof outcome === "object" && "ok" in outcome
				? outcome.ok
				: outcome === "cancelled"
					? "HttpCancelledError"
					: outcome === "network"
						? "HttpNetworkError"
						: "HttpResponseError";
		}),
	);
	expect(seen).toEqual(expected);
});

test("a request the panel doesn't track goes through untouched", async () => {
	const response: HttpResponse = { status: 200, data: "x", headers: {} };
	const client = tracking({ request: () => Promise.resolve(response) }, () => undefined);
	expect(await client.request({ method: "get", url: "/x" })).toBe(response);
});
