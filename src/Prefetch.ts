import { Effect, Schema } from "effect";
import { Command } from "effect/ui";
import { defined, Inertia, type VisitInput } from "./inertia.ts";

const Duration = Schema.Union([Schema.Number, Schema.String]);
/** `PrefetchCache.cacheFor`: one duration, or `[stale, expires]`. */
export const CacheFor = Schema.Union([Duration, Schema.Tuple([Duration, Duration])]);

// Prefetches a GET visit after `delay` ms. A new run cuts the last one, and
// `Command.interrupt(Prefetch)` cuts a run still waiting: a link the pointer
// only crossed asks for nothing. A request already sent is cached anyway.
export class Prefetch extends Command.Service<Prefetch>()("inertia/Prefetch", {
	args: {
		href: Schema.String,
		data: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
		only: Schema.optional(Schema.Array(Schema.String)),
		except: Schema.optional(Schema.Array(Schema.String)),
		cacheFor: Schema.optional(CacheFor),
		cacheTags: Schema.optional(Schema.Array(Schema.String)),
		delay: Schema.Number,
	},
	success: Schema.Void,
	mode: "switch",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const inertia = yield* Inertia;
			return ({ delay, cacheFor, cacheTags, ...input }) =>
				Effect.sleep(delay).pipe(
					Effect.andThen(
						inertia.prefetch(defined(input) as Omit<VisitInput, "method">, defined({ cacheFor, cacheTags })),
					),
				);
		}),
	);
}
