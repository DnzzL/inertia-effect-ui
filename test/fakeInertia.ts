import { Effect, Layer, Stream } from "effect";
import { Inertia } from "../src/index.ts";

// An Inertia whose members die unless the test gives them.
export const fakeInertia = (members: Partial<typeof Inertia.Service>) =>
	Layer.succeed(
		Inertia,
		Inertia.of({
			swaps: Stream.empty,
			flashes: Stream.empty,
			track: () => Stream.die("unused"),
			visit: () => Effect.die("unused"),
			reload: () => Effect.die("unused"),
			prefetch: () => Effect.die("unused"),
			flush: () => Effect.die("unused"),
			poll: () => Stream.die("unused"),
			...members,
		}),
	);
