import { Schema } from "effect";
import { config } from "@inertiajs/core";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { defined } from "./inertia.ts";
import { CacheFor, Prefetch } from "./Prefetch.ts";
import { Visit } from "./Visit.ts";

const LinkMessage = UiSchema.TaggedEnum({
	Clicked: {},
	Entered: {},
	Left: {},
	Pressed: {},
});

const Method = Schema.Literals(["get", "post", "put", "patch", "delete"]);
const PrefetchOn = Schema.Literals(["hover", "mount", "click"]);

// What core's shouldIntercept checks, from the click payload: a modified or
// non-primary click, or another browsing context, is the browser's.
const intercepts = (
	click: { button: number; ctrl: boolean; meta: boolean; shift: boolean; alt: boolean },
	target: string | undefined,
) =>
	click.button === 0 &&
	!click.ctrl &&
	!click.meta &&
	!click.shift &&
	!click.alt &&
	(target === undefined || target === "" || target === "_self");

const Props = Schema.Struct({
	href: Schema.String,
	method: Schema.optional(Method),
	data: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
	only: Schema.optional(Schema.Array(Schema.String)),
	except: Schema.optional(Schema.Array(Schema.String)),
	reset: Schema.optional(Schema.Array(Schema.String)),
	async: Schema.optional(Schema.Boolean),
	replace: Schema.optional(Schema.Boolean),
	preserveState: Schema.optional(Schema.Boolean),
	preserveScroll: Schema.optional(Schema.Boolean),
	/** When to prefetch the page: `true` is "hover". GET links only. */
	prefetch: Schema.optional(Schema.Union([Schema.Boolean, PrefetchOn, Schema.Array(PrefetchOn)])),
	cacheFor: Schema.optional(CacheFor),
	cacheTags: Schema.optional(Schema.Array(Schema.String)),
});

const prefetchesOn = (props: typeof Props.Type, on: typeof PrefetchOn.Type) => {
	const { prefetch, method } = props;
	if (prefetch === undefined || prefetch === false || (method ?? "get") !== "get") return false;
	return prefetch === true ? on === "hover" : typeof prefetch === "string" ? prefetch === on : prefetch.includes(on);
};

const prefetch = (props: typeof Props.Type, delay: number) => {
	const { href, data, only, except, cacheFor, cacheTags } = props;
	return Prefetch.make({ ...defined({ data, only, except, cacheFor, cacheTags }), href, delay }).pipe(
		Command.asNoop,
	);
};

/**
 * A link that visits through Inertia: `Link(h, { props, view: (link) =>
 * link.root(h.a).children("Next") })`. Headless: `root` sets `href` and the
 * click, the consumer draws the `<a>`. A ctrl/⌘/shift/alt or middle click,
 * or a `target` other than `_self`, is left to the browser. `prefetch`
 * fetches the page ahead: on hover (75 ms over it, as core), on mount, or on
 * mousedown ("click"); the click then uses the cached page. Requires
 * `Visit` and `Prefetch`: the component that draws it provides their layers
 * (effect/ui services don't flow down to children).
 */
export const Link = Html.component({
	name: "InertiaLink",
	props: Props,
	model: Schema.Struct({}),
	message: LinkMessage,
}).make({
	init: ($) =>
		prefetchesOn($.props, "mount") ? $.set({}).run(prefetch($.props, 0)) : $.set({}),
	update: {
		Clicked: ($) => {
			const { method, prefetch: _, cacheFor, cacheTags, ...visit } = $.props;
			// A prefetch still waiting is pointless now; sent during the visit,
			// core would hide the progress bar.
			return $.run(
				Command.interrupt(Prefetch),
				Visit.make({ ...visit, method: method ?? "get" }).pipe(Command.asNoop),
			);
		},
		Entered: ($) =>
			prefetchesOn($.props, "hover")
				? $.run(prefetch($.props, config.get("prefetch.hoverDelay")))
				: $.model,
		// A prefetch still waiting is dropped; one sent is cached anyway.
		Left: ($) =>
			prefetchesOn($.props, "hover") ? $.run(Command.interrupt(Prefetch)) : $.model,
		Pressed: ($) => (prefetchesOn($.props, "click") ? $.run(prefetch($.props, 0)) : $.model),
	},
	parts: (p) => ({
		root: p.part("a", (a) =>
			a
				.attr("href", p.props.href)
				.on("pointerenter", LinkMessage.Entered())
				.on("pointerleave", LinkMessage.Left())
				.on("mousedown", (press) => (press.button === 0 ? LinkMessage.Pressed() : undefined))
				// The consumer's target is only known on the finished element.
				.forward((node) =>
					node.on(
						"click",
						(click) =>
							intercepts(click, node.elementAttrs["target"])
								? LinkMessage.Clicked()
								: undefined,
						{ preventDefault: true },
					),
				),
		),
	}),
});
