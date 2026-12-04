import { InertiaApp } from "../src/index.ts";
import { AuthScreen } from "./AuthScreen.ts";
import { FeedScreen } from "./FeedScreen.ts";
import { PagesIndex } from "./PagesIndex.ts";
import { ProfileScreen } from "./ProfileScreen.ts";
import { SettingsGroup, SettingsLayout, settingsScreen } from "./Settings.ts";

// The one place a component name from the server meets a screen here; each
// screen's props Schema decodes page.props. The title callback adds the app's
// name to each screen's title. The default layout wraps Settings/* in two
// persistent layouts; Help sets its own, the outer one only.
export const App = InertiaApp.make({
	"Auth/Login": InertiaApp.screen(AuthScreen, { mode: "login" }),
	"Auth/Register": InertiaApp.screen(AuthScreen, { mode: "register" }),
	"Feed/Index": FeedScreen,
	"Pages/Index": PagesIndex,
	"Profile/Edit": ProfileScreen,
	"Settings/Account": settingsScreen("Account"),
	"Settings/Notifications": settingsScreen("Notifications"),
	"Settings/Help": InertiaApp.screen(settingsScreen("Help"), {}, { layout: SettingsLayout }),
}, {
	title: (title) => (title ? `${title} - Example` : "Example"),
	layout: (name) =>
		name.startsWith("Settings/")
			? [SettingsLayout, InertiaApp.layout(SettingsGroup, { group: "Profile" })]
			: null,
});
