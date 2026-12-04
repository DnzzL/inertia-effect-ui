import { Effect, Queue, Schema, Stream } from "effect";
import { Mount } from "effect/ui";

// Reports whether the element is in the viewport, grown by `buffer` px on
// each side, each time that changes. Shared by InfiniteScroll and WhenVisible.
export const Visible = Mount.makeStream(
	"inertia/Visible",
	{ args: { buffer: Schema.Number } },
	(node: Element, { buffer }) =>
		Stream.callback<boolean>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const observer = new IntersectionObserver(
						(entries) => {
							for (const entry of entries) Queue.offerUnsafe(queue, entry.isIntersecting);
						},
						{ rootMargin: `${buffer}px` },
					);
					observer.observe(node);
					return observer;
				}),
				(observer) => Effect.sync(() => observer.disconnect()),
			),
		),
);
