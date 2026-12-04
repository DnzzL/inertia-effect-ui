import { Effect, Schema } from "effect";
import { Command } from "effect/ui";
import { defined, Inertia, type ReloadInput, type VisitInput } from "./inertia.ts";

const Paths = Schema.optional(Schema.Array(Schema.String));

// A visit whose outcome the component doesn't need: the result is the next
// page, which reaches the root through Inertia.swaps, not a message, and its
// errors are on that page (or in core's dialog). Used by Link, logout, trash
// and the partial reload. `Command.interrupt(Visit)` cancels the request.
export class Visit extends Command.Service<Visit>()("inertia/Visit", {
	args: {
		href: Schema.String,
		method: Schema.Literals(["get", "post", "put", "patch", "delete"]),
		only: Paths,
		except: Paths,
		data: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
		replace: Schema.optional(Schema.Boolean),
		preserveState: Schema.optional(Schema.Boolean),
		preserveScroll: Schema.optional(Schema.Boolean),
		reset: Paths,
		async: Schema.optional(Schema.Boolean),
		invalidateCacheTags: Paths,
	},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const inertia = yield* Inertia;
			return (args) => inertia.visit(defined(args) as VisitInput).pipe(Effect.ignore);
		}),
	);

	static to = (href: string) =>
		Visit.make({ href, method: "get" }).pipe(Command.asNoop);
}

// `Inertia.reload` as a Command: the current URL again, async, state and
// scroll kept, `only`/`except`/`reset` picking the props, `preserveErrors`
// keeping the page's errors. Its errors are on the page, as for Visit.
// `Command.interrupt(Reload)` cancels the request; `h.isRunning(Reload)`
// says it's loading.
export class Reload extends Command.Service<Reload>()("inertia/Reload", {
	args: {
		only: Paths,
		except: Paths,
		reset: Paths,
		data: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
		preserveErrors: Schema.optional(Schema.Boolean),
	},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const inertia = yield* Inertia;
			return (args) => inertia.reload(defined(args) as ReloadInput).pipe(Effect.ignore);
		}),
	);
}
