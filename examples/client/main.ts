import { Effect, Layer } from "effect";
import { Inertia, InertiaApp } from "inertia-effect-ui";
import { Contact } from "./Contact.ts";
import { Home } from "./Home.ts";

// Component name sent by the server → screen. The title callback adds the
// shared appName to each screen's title.
const App = InertiaApp.make(
	{ Home, Contact },
	{ title: (title, page) => `${title} - ${page.props["appName"]}` },
);

Layer.launch(InertiaApp.mount(App).pipe(Layer.provide(Inertia.layer()))).pipe(Effect.runFork);
