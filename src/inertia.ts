import {
	getInitialPageFromDOM,
	router,
	setupProgress,
	type CancelToken,
	type FlashData,
	type Page,
	type PollOptions,
	type ProgressOptions,
	type RequestPayload,
	type VisitOptions,
} from "@inertiajs/core";
import { Cause, Context, Duration, Effect, Layer, Option, PubSub, Queue, Schema, Stream } from "effect";

export type { FlashData, Page, ProgressOptions };

export interface VisitInput {
	readonly href: string;
	readonly method?: "get" | "post" | "put" | "patch" | "delete";
	readonly data?: RequestPayload;
	/** Partial reload: only these props are asked for (X-Inertia-Partial-Data). */
	readonly only?: ReadonlyArray<string>;
	/** Partial reload: every prop but these (X-Inertia-Partial-Except). */
	readonly except?: ReadonlyArray<string>;
	/** replaceState instead of pushState. */
	readonly replace?: boolean;
	/** Keep the current component's state across the visit (reload, 422). */
	readonly preserveState?: boolean;
	/** Keep the scroll position instead of going to the top. */
	readonly preserveScroll?: boolean;
	/** X-Inertia-Error-Bag: the server scopes the errors under it, core unwraps them. */
	readonly errorBag?: string;
	/** Send multipart FormData even without a File (a File in `data` always does). */
	readonly forceFormData?: boolean;
	/** Props asked for again and replaced, not merged (X-Inertia-Reset). */
	readonly reset?: ReadonlyArray<string>;
	/** Runs beside other visits instead of cancelling them, without the progress bar. */
	readonly async?: boolean;
	/** Shows core's progress bar; by default, for every visit but async ones. */
	readonly showProgress?: boolean;
	/** On success, drops the prefetched pages with these tags. */
	readonly invalidateCacheTags?: ReadonlyArray<string>;
	/** More request headers. */
	readonly headers?: Readonly<Record<string, string>>;
	/** Keeps the current URL instead of the response's. */
	readonly preserveUrl?: boolean;
	/** Keeps the current page's errors instead of the response's. */
	readonly preserveErrors?: boolean;
}

/** A visit to the current URL: `only`/`except`/`reset` pick the props. */
export type ReloadInput = Omit<VisitInput, "href" | "method">;

/** `30` (ms), `"30s"`, `"5m"`, `"1h"`. */
export type CacheFor = number | string;

/**
 * How long a prefetched page is used: one duration, or `[stale, expires]`,
 * served as is until stale, then served and fetched again until it expires.
 * `cacheTags` name it for `invalidateCacheTags` and `flush`.
 */
export interface PrefetchCache {
	readonly cacheFor?: CacheFor | readonly [CacheFor, CacheFor];
	readonly cacheTags?: ReadonlyArray<string>;
}

/** What a visit reports while it runs: upload progress, then the page it ended on. */
export type VisitEvent =
	| { readonly _tag: "Progressed"; readonly percentage: number }
	| { readonly _tag: "Finished"; readonly page: Page };

/**
 * How a poll behaves: in a hidden tab it is throttled (one in ten), paused or
 * kept going; a tick while one is in flight overlaps it, cancels it, or waits
 * for it then rests a full interval. Core's defaults: throttle, overlap.
 */
export type PollInput = Pick<PollOptions, "background" | "mode">;

/** A page the router swapped in, and whether the screen keeps its state. */
export interface Swap {
	readonly page: Page;
	readonly preserveState: boolean;
}

/** The response carried validation errors (props.errors); the page shows them. */
export class ValidationError extends Schema.TaggedError<ValidationError>()(
	"ValidationError",
	{ errors: Schema.Record(Schema.String, Schema.String) },
) {}
/**
 * The server answered with a status ≥ 400: an Inertia error page, or a
 * non-Inertia response (a raw 422 JSON, a 500 HTML). `body` is the parsed
 * JSON, else the text.
 */
export class HttpException extends Schema.TaggedError<HttpException>()(
	"HttpException",
	{ status: Schema.Number, body: Schema.Unknown },
) {}
/** No response: offline, DNS, CORS. */
export class NetworkError extends Schema.TaggedError<NetworkError>()(
	"NetworkError",
	{ message: Schema.String },
) {}
/** Another visit replaced this one before it finished. */
export class VisitCancelled extends Schema.TaggedError<VisitCancelled>()(
	"VisitCancelled",
	{},
) {}
/** No <script data-page="app"> in the document, and no initialPage given. */
export class MissingInitialPage extends Schema.TaggedError<MissingInitialPage>()(
	"MissingInitialPage",
	{},
) {}

export type VisitError =
	| ValidationError
	| HttpException
	| NetworkError
	| VisitCancelled;

/** `args` without its undefined members, as exactOptionalPropertyTypes wants them. */
export const defined = <A extends object>(args: A) =>
	Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined)) as {
		[K in keyof A]: Exclude<A[K], undefined>;
	};

// VisitInput → core's options. Core drops the undefined ones; arrays are copied
// because core's types want them mutable.
const toCore = ({
	href: _href,
	only,
	except,
	reset,
	invalidateCacheTags,
	headers,
	...rest
}: Partial<VisitInput>): VisitOptions => ({
	...rest,
	method: rest.method ?? "get",
	...(only !== undefined ? { only: [...only] } : {}),
	...(except !== undefined ? { except: [...except] } : {}),
	...(reset !== undefined ? { reset: [...reset] } : {}),
	...(invalidateCacheTags !== undefined ? { invalidateCacheTags: [...invalidateCacheTags] } : {}),
	...(headers !== undefined ? { headers: { ...headers } } : {}),
});

/**
 * The Inertia client as an Effect service. @inertiajs/core owns the protocol
 * (headers, 409, version, partial reloads, XSRF, history, scroll); this is
 * only the seam towards effect/ui: which page is current, and how to ask for
 * another one.
 */
export class Inertia extends Context.Service<
	Inertia,
	{
		/** The current page, then every page the router swaps in (visits, redirects, back/forward). */
		readonly swaps: Stream.Stream<Swap>;
		/**
		 * The flash data (`page.flash`) of the current page if any, then of each
		 * page swapped in with some: a screen mounted for a swap gets its flash.
		 */
		readonly flashes: Stream.Stream<FlashData>;
		/**
		 * Runs a visit: upload progress, then the page it ended on, then the
		 * end. Interrupting it cancels the request.
		 */
		readonly track: (input: VisitInput) => Stream.Stream<VisitEvent, VisitError>;
		/** `track` without the progress: succeeds with the page the visit ended on. */
		readonly visit: (input: VisitInput) => Effect.Effect<Page, VisitError>;
		/**
		 * Visits the current URL again, keeping state and scroll, async, with
		 * `Cache-Control: no-cache`. Interrupting it cancels the request.
		 */
		readonly reload: (input?: ReloadInput) => Effect.Effect<Page, VisitError>;
		/**
		 * Fetches a GET visit's page into core's cache, without waiting for it:
		 * the visit to it then uses the cached page, with no request. A prefetch
		 * of the current URL does nothing. Its failure is ignored, the visit will
		 * fetch it.
		 */
		readonly prefetch: (
			input: VisitInput & { readonly method?: "get" },
			cache?: PrefetchCache,
		) => Effect.Effect<void>;
		/** Drops the prefetched pages with one of these tags, or all of them. */
		readonly flush: (tags?: ReadonlyArray<string>) => Effect.Effect<void>;
		/**
		 * Reloads the current page every `every` (as `reload`: async, state
		 * and scroll kept) for as long as the Stream runs; ending it stops the
		 * polling, not a reload in flight. A screen runs it as a
		 * Subscription, so it stops when the screen goes.
		 */
		readonly poll: (
			every: Duration.Input,
			input?: ReloadInput,
			options?: PollInput,
		) => Stream.Stream<never>;
	}
>()("inertia/Inertia") {
	/**
	 * Starts the router on `initialPage`, or on the page the server rendered
	 * into <script data-page="app">. `errorDialog: false` keeps core from
	 * showing a non-Inertia error response (a raw 422, a 500 HTML) in its
	 * modal; the visit still fails with HttpException. `progress` styles
	 * core's progress bar, shown once a visit lasts 250 ms; `false` hides it.
	 */
	static layer = (options?: {
		readonly initialPage?: Page;
		readonly errorDialog?: boolean;
		readonly progress?: ProgressOptions | false;
	}) =>
		Layer.effect(
			Inertia,
			Effect.gen(function* () {
				const initialPage =
					options?.initialPage ?? (getInitialPageFromDOM("app") as Page | null);
				if (!initialPage) return yield* new MissingInitialPage();
				const pubsub = yield* PubSub.unbounded<Swap>({ replay: 1 });
				// Component resolution is the app's business: the root maps
				// page.component to a screen (InertiaApp).
				router.init<Page["component"]>({
					initialPage,
					resolveComponent: (name) => name,
					swapComponent: async ({ page, preserveState }) => {
						Effect.runSync(
							PubSub.publish(pubsub, { page, preserveState: preserveState === true }),
						);
					},
				});
				if (options?.progress !== false) setupProgress(options?.progress ?? {});
				if (options?.errorDialog === false)
					yield* Effect.acquireRelease(
						Effect.sync(() =>
							router.on("httpException", (event) => {
								// An Inertia error page still renders: only the modal is skipped.
								if (event.detail.response.headers["x-inertia"] === undefined)
									event.preventDefault();
							}),
						),
						(off) => Effect.sync(off),
					);
				// Runs a visit `start` sends with these callbacks (router.visit, router.reload).
				const run = (start: (callbacks: VisitOptions) => void) =>
					Stream.callback<VisitEvent, VisitError>((queue) =>
						Effect.acquireRelease(
							Effect.sync(() => {
								let token: CancelToken | undefined;
								let done = false;
								// Visits running with these callbacks: core follows a 409
								// X-Inertia-Redirect with a new visit that reuses them, which
								// starts (onBefore) before it interrupts this one (onCancel,
								// then onFinish). That interruption doesn't end the visit.
								let inFlight = 0;
								let interrupted = false;
								// A 4xx Inertia page swaps in and fires onSuccess or onError
								// after onHttpException: validation errors win, else the first failure.
								let failure: VisitError | undefined;
								let page: Page | undefined;
								const fail = (e: VisitError) => {
									if (
										failure === undefined ||
										(failure._tag === "HttpException" && e._tag === "ValidationError")
									)
										failure = e;
								};
								const end = () => {
									if (done) return;
									done = true;
									if (failure === undefined && page !== undefined) {
										Queue.offerUnsafe(queue, { _tag: "Finished", page });
										Queue.endUnsafe(queue);
									} else
										Queue.failCauseUnsafe(
											queue,
											Cause.fail(failure ?? new VisitCancelled()),
										);
								};
								start({
									onBefore: () => {
										inFlight++;
									},
									onCancelToken: (t) => {
										token = t;
									},
									onProgress: (progress) => {
										if (progress?.percentage !== undefined)
											Queue.offerUnsafe(queue, {
												_tag: "Progressed",
												percentage: progress.percentage,
											});
									},
									onSuccess: (p) => {
										page = p;
									},
									onError: (errors) => fail(new ValidationError({ errors })),
									onHttpException: (response) =>
										fail(new HttpException({ status: response.status, body: response.data })),
									onNetworkError: (error) =>
										fail(new NetworkError({ message: error.message })),
									onCancel: () => {
										if (--inFlight > 0) {
											interrupted = true;
											return;
										}
										fail(new VisitCancelled());
										end();
									},
									onFinish: () => {
										if (interrupted) interrupted = false;
										else end();
									},
								});
								return () => {
									if (!done) token?.cancel();
								};
							}),
							(cancel) => Effect.sync(cancel),
						),
					);
				const track = (input: VisitInput) =>
					run((callbacks) => router.visit(input.href, { ...toCore(input), ...callbacks }));
				const finished = (events: Stream.Stream<VisitEvent, VisitError>) =>
					events.pipe(
						Stream.runLast,
						// run ends with Finished or fails.
						Effect.map((last) => (Option.getOrThrow(last) as { page: Page }).page),
					);
				const swaps = Stream.fromPubSub(pubsub);
				return Inertia.of({
					swaps,
					flashes: swaps.pipe(
						Stream.map(({ page }) => page.flash ?? {}),
						Stream.filter((flash) => Object.keys(flash).length > 0),
					),
					track,
					visit: (input) => finished(track(input)),
					reload: (input = {}) =>
						finished(run((callbacks) => router.reload({ ...toCore(input), ...callbacks }))),
					prefetch: (input, cache = {}) =>
						Effect.sync(() =>
							router.prefetch(input.href, toCore(input), {
								...(cache.cacheFor !== undefined
									? {
											cacheFor:
												typeof cache.cacheFor === "object" ? [...cache.cacheFor] : cache.cacheFor,
										}
									: {}),
								...(cache.cacheTags !== undefined ? { cacheTags: [...cache.cacheTags] } : {}),
							}),
						),
					flush: (tags) =>
						Effect.sync(() =>
							tags === undefined ? router.flushAll() : router.flushByCacheTags([...tags]),
						),
					// Core's poll: it knows hidden tabs and in-flight ticks.
					poll: (every, input = {}, options = {}) =>
						Stream.callback<never>(() =>
							Effect.acquireRelease(
								Effect.sync(() =>
									router.poll(Duration.toMillis(every), toCore(input), options),
								),
								(poll) => Effect.sync(poll.destroy),
							),
						),
				});
			}),
		);
}
