import { Effect, Layer } from "effect";
import { Inertia, InertiaApp } from "inertia-effect-ui";
import { Contact } from "./Contact.ts";
import { Home } from "./Home.ts";

// Component name sent by the server → screen.
const App = InertiaApp.make({ Home, Contact });

Layer.launch(InertiaApp.mount(App).pipe(Layer.provide(Inertia.layer()))).pipe(Effect.runFork);
