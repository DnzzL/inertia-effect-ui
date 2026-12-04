import { expect, test } from "vitest";
import * as lib from "../src/index.ts";

test("public surface", () => {
	expect(Object.keys(lib).sort()).toEqual([
		"Form",
		"FormSubmit",
		"HttpException",
		"Inertia",
		"InertiaApp",
		"InfiniteScroll",
		"Link",
		"MissingInitialPage",
		"NetworkError",
		"Prefetch",
		"Reload",
		"ScrollLoad",
		"ValidationError",
		"Visit",
		"VisitCancelled",
		"WhenVisible",
	]);
	expect(Object.keys(lib.InertiaApp).sort()).toEqual(["layout", "make", "mount", "screen"]);
});
