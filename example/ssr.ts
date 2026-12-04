// The SSR server (POST /render, PORT=13714 by default, as Laravel expects):
// core's createServer with the example's App. `bun example/ssr.ts`.
import createServer from "@inertiajs/core/server";
import { Effect } from "effect";
import { render } from "../src/server.ts";
import { App } from "./App.ts";

createServer((page) => Effect.runPromise(render(App, page)), Number(process.env["PORT"] ?? 13714));
