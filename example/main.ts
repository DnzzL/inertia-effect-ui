import "./wire.ts";
import { Effect, Layer } from "effect";
import { App } from "./App.ts";
import { Inertia, InertiaApp } from "../src/index.ts";

// Hydrates the SSR server's HTML, or renders when the page came without it.
Layer.launch(
	InertiaApp.mount(App).pipe(
		// ?errorDialog=off: core's modal stays shut, the screens show the failure.
		Layer.provide(
			Inertia.layer({
				errorDialog: new URLSearchParams(location.search).get("errorDialog") !== "off",
			}),
		),
	),
).pipe(Effect.runFork);
