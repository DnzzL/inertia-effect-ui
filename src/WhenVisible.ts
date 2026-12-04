import { Effect, Schema, Stream } from "effect";
import { Command, Mount, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Inertia } from "./inertia.ts";
import { Visible } from "./visible.ts";
import { Reload } from "./Visit.ts";

const VisibleMessage = UiSchema.TaggedEnum({
	/** A page swapped in: whether it has every prop of `data`. */
	Synced: { present: Schema.Boolean },
	Seen: { visible: Schema.Boolean },
	Loaded: {},
});

const Props = Schema.Struct({
	/** The props to load: one name or several, dot paths too (`team.members`). */
	data: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
	/** More of the reload: `data` (query), `except`, `reset`. */
	params: Schema.optional(
		Schema.Struct({
			data: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
			except: Schema.optional(Schema.Array(Schema.String)),
			reset: Schema.optional(Schema.Array(Schema.String)),
		}),
	),
	/** Px around the viewport that count as in view: loads before it shows. */
	buffer: Schema.optional(Schema.Number),
	/** Load again each time it comes into view, not just the first. */
	always: Schema.optional(Schema.Boolean),
});

const keysOf = (data: typeof Props.Type.data) => (typeof data === "string" ? [data] : data);

// The value at a dot path (`team.members`), as core's partial reloads read it.
const at = (props: unknown, path: string) =>
	path
		.split(".")
		.reduce<unknown>(
			(value, key) =>
				value !== null && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined,
			props,
		);

const load = (props: typeof Props.Type) =>
	Reload.make({ ...props.params, only: keysOf(props.data), preserveErrors: true }).pipe(
		Command.as(VisibleMessage.Loaded()),
	);

/**
 * Loads props once an element comes into view (Inertia's `<WhenVisible>`):
 * `WhenVisible(h, { props: { data: "stats" }, view: (visible) => [
 * visible.loaded ? stats(h.props.stats) : "Loading…", visible.sentinel(h.div)] })`.
 * Headless: the consumer draws the fallback and the content from `loaded`,
 * the props from its own. `sentinel` is the element watched; in view (grown
 * by `buffer` px), it reloads `data` as `only`, `params` beside, the page's
 * errors kept. `loaded`: every prop of `data` is on the page, or a load
 * finished (failed included: no retry loop). Loaded, it loads again only with
 * `always`. A page that drops the props makes it not `loaded`: the sentinel,
 * drawn again, loads them once in view. `fetching` while a load runs; one at
 * a time. Requires `Reload`: the component that draws it
 * provides `Reload.layer`.
 */
export const WhenVisible = Html.component({
	name: "InertiaWhenVisible",
	props: Props,
	model: Schema.Struct({ loaded: Schema.Boolean, fetching: Schema.Boolean }),
	message: VisibleMessage,
}).make({
	init: () => ({ loaded: false, fetching: false }),
	update: {
		// No load here: a sentinel unmounted after a load still last said "in
		// view". One drawn again reports where it is, as Inertia's observer.
		Synced: ($, { present }) => $.evolve({ loaded: present }),
		Seen: ($, { visible }) =>
			visible && !$.model.fetching && ($.props.always === true || !$.model.loaded)
				? $.evolve({ fetching: true }).run(load($.props))
				: $.model,
		Loaded: ($) => $.evolve({ loaded: true, fetching: false }),
	},
	subscriptions: ({ props }) => [
		Subscription.make("inertia/visible", keysOf(props.data).join(","), (keys) =>
			Stream.unwrap(Effect.map(Inertia, (i) => i.swaps)).pipe(
				Stream.map(({ page }) =>
					VisibleMessage.Synced({ present: keys.split(",").every((key) => at(page.props, key) !== undefined) }),
				),
			),
		),
	],
	parts: (p, model) => ({
		loaded: model.loaded,
		fetching: model.fetching,
		sentinel: p.part("div", (div) =>
			div.onMount(
				Visible({ buffer: p.props.buffer ?? 0 }).pipe(Mount.map((visible) => VisibleMessage.Seen({ visible }))),
			),
		),
	}),
});
