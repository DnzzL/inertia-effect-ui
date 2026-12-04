import { Effect, Layer } from "effect";
import { Inertia, InertiaApp } from "inertia-effect-ui";
import { Contact } from "./Contact.ts";
import { Home } from "./Home.ts";
import { Layout } from "./Layout.ts";

// Component name sent by the server → screen. The title callback adds the
// shared appName to each screen's title; Layout wraps every screen.
const App = InertiaApp.make(
	{ Home, Contact },
	{ title: (title, page) => `${title} - ${page.props["appName"]}`, layout: () => Layout },
);

Layer.launch(InertiaApp.mount(App).pipe(Layer.provide(Inertia.layer()))).pipe(Effect.runFork);
