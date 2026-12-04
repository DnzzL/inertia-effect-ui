import { InertiaApp } from "../src/index.ts";
import { AuthScreen } from "./AuthScreen.ts";
import { FeedScreen } from "./FeedScreen.ts";
import { PagesIndex } from "./PagesIndex.ts";
import { ProfileScreen } from "./ProfileScreen.ts";

// The one place a component name from the server meets a screen here; each
// screen's props Schema decodes page.props. The title callback adds the app's
// name to each screen's title.
export const App = InertiaApp.make({
	"Auth/Login": InertiaApp.screen(AuthScreen, { mode: "login" }),
	"Auth/Register": InertiaApp.screen(AuthScreen, { mode: "register" }),
	"Feed/Index": FeedScreen,
	"Pages/Index": PagesIndex,
	"Profile/Edit": ProfileScreen,
}, { title: (title) => (title ? `${title} - Example` : "Example") });
