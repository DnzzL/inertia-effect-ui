// A fake Inertia v3 server, in memory, no deps: the protocol the adapter
// speaks, nothing more. Run it (`bun test/fixtures/server.ts`, PORT=8013) or
// import `startServer` from a test.
//
//   initial visit   → HTML with <script data-page="app" type="application/json">
//   X-Inertia visit → JSON page object, `X-Inertia: true`
//   version drift   → 409 + X-Inertia-Location (GET /__version?v=… changes it)
//   moved page      → 409 + X-Inertia-Redirect (/old-profile → /profile)
//   mutations       → 303 back/forward; validation errors: 302 back, flashed in props.errors,
//                     under errors[bag] with X-Inertia-Error-Bag
//   raw errors      → 422 JSON (POST /profile/strict), 500 HTML (GET /crash), not Inertia
//   uploads         → multipart/form-data (POST /profile with an avatar)
//   non-text fields → POST /preferences: a string (bio, timezone, theme), a boolean (newsletter),
//                     an array (topics), as JSON; errors for a long bio or an unknown topic
//   partial reload  → X-Inertia-Partial-Data / -Except, dot-notated paths (workspace.name);
//                     always props (errors, auth) kept, optional props (stats, slow) only when asked
//   GET /feed       → deferred props in groups (activity, trending), merge/prepend by the scroll
//                     merge intent with matchPropsOn (posts.id), scrollProps (?page=), X-Inertia-Reset,
//                     deepMergeProps (metrics), a BigInt (preserveBigIntegers), once props (categories,
//                     skipped on X-Inertia-Except-Once-Props), flash (POST /feed/posts), an optional
//                     prop loaded when visible (suggestions)
//   SSR             → with an SSR server (`ssr`, INERTIA_SSR_URL), the HTML holds its {head, body}
//                     (POST /render); unreachable or failing (cookie ssr=down) → client-side HTML
//   history         → signed-in pages encryptHistory; the page after logout clearHistory
//   non-GET         → X-XSRF-TOKEN must match the XSRF-TOKEN cookie, else 419
//   GET /settings/* → account, notifications, help: pages that share persistent layouts
//                     (signed out too), shared data `appName`
import { createServer, type IncomingMessage, type Server } from "node:http";
import { randomUUID } from "node:crypto";

export const VERSION = "v1";

interface PageNode {
	id: string;
	title: string;
	children: PageNode[];
}
interface User {
	name: string;
	avatar: { name: string; size: number } | null;
	team: string;
	email: string;
	password: string;
	slug: string;
	pages: PageNode[];
	preferences: Preferences;
}
interface Preferences {
	bio: string;
	timezone: string;
	newsletter: boolean;
	topics: string[];
	theme: string;
}
interface Post {
	id: number;
	title: string;
	served: number;
}
interface Session {
	xsrf: string;
	user?: User;
	errors: Record<string, unknown>;
	flash: Record<string, unknown>;
	posts?: Post[];
	polls: number;
	clearHistory?: boolean;
}

const readBody = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
	const chunks: Buffer[] = [];
	for await (const c of req) chunks.push(c as Buffer);
	const type = String(req.headers["content-type"] ?? "");
	if (type.startsWith("multipart/form-data")) {
		const form = await new Response(Buffer.concat(chunks), {
			headers: { "content-type": type },
		}).formData();
		return Object.fromEntries(form.entries());
	}
	const raw = Buffer.concat(chunks).toString();
	if (raw === "") return {};
	try {
		return JSON.parse(raw);
	} catch {
		return Object.fromEntries(new URLSearchParams(raw));
	}
};

const str = (v: unknown) => (typeof v === "string" ? v : "");

// Dot-notated paths: `workspace.name` picks or drops a nested prop.
const pick = (props: Record<string, unknown>, paths: string[]) => {
	const out: Record<string, unknown> = {};
	for (const path of paths) {
		const [head, ...rest] = path.split(".");
		if (!Object.hasOwn(props, head!)) continue;
		const value = props[head!];
		if (rest.length === 0) out[head!] = value;
		else if (typeof value === "object" && value !== null)
			out[head!] = {
				...(out[head!] as object | undefined),
				...pick(value as Record<string, unknown>, [rest.join(".")]),
			};
	}
	return out;
};
const drop = (props: Record<string, unknown>, paths: string[]) => {
	const out = { ...props };
	for (const path of paths) {
		const [head, ...rest] = path.split(".");
		if (rest.length === 0) delete out[head!];
		else if (typeof out[head!] === "object" && out[head!] !== null)
			out[head!] = drop(out[head!] as Record<string, unknown>, [rest.join(".")]);
	}
	return out;
};

// JSON with BigInts as {"$bigint": "…"}, the page marked preserveBigIntegers, as Laravel encodes them.
const encode = (page: Record<string, unknown>) => {
	let big = false;
	const json = JSON.stringify(page, (_k, v) => {
		if (typeof v !== "bigint") return v;
		big = true;
		return { $bigint: v.toString() };
	});
	return big ? JSON.stringify({ ...JSON.parse(json), preserveBigIntegers: true }) : json;
};

const PER_PAGE = 5;

const remove = (nodes: PageNode[], id: string): boolean => {
	const i = nodes.findIndex((n) => n.id === id);
	if (i >= 0) {
		nodes.splice(i, 1);
		return true;
	}
	return nodes.some((n) => remove(n.children, id));
};

export const startServer = (port = 0, ssr?: string): Promise<{ server: Server; url: string }> => {
	const sessions = new Map<string, Session>();
	let version = VERSION;
	const users = new Map<string, User>();
	let nextId = 1;

	const handler = async (req: IncomingMessage, res: import("node:http").ServerResponse) => {
		const url = new URL(req.url ?? "/", "http://fake");
		const path = url.pathname;
		const method = req.method ?? "GET";
		const inertia = req.headers["x-inertia"] === "true";

		const cookies = Object.fromEntries(
			(req.headers.cookie ?? "").split(/;\s*/).filter(Boolean).map((c) => {
				const [k, ...v] = c.split("=");
				return [k, decodeURIComponent(v.join("="))];
			}),
		);
		let sid = cookies["sid"];
		let session = sid ? sessions.get(sid) : undefined;
		const setCookies: string[] = [];
		if (!sid || !session) {
			sid = randomUUID();
			session = { xsrf: randomUUID(), errors: {}, flash: {}, polls: 0 };
			sessions.set(sid, session);
			setCookies.push(`sid=${sid}; Path=/; HttpOnly; SameSite=Lax`);
			setCookies.push(`XSRF-TOKEN=${session.xsrf}; Path=/; SameSite=Lax`);
		}
		const s = session;
		const send = (status: number, headers: Record<string, string>, body = "") => {
			res.writeHead(status, {
				...headers,
				...(setCookies.length > 0 ? { "set-cookie": setCookies } : {}),
			});
			res.end(body);
		};
		const redirect = (to: string) => send(303, { location: to });
		const back = () => redirect(req.headers["referer"] ? new URL(String(req.headers["referer"])).pathname : "/");
		// Validation failed: errors flashed (under the bag if asked), 302 back to
		// the form, as Laravel answers.
		const invalid = (errors: Record<string, string>) => {
			const bag = req.headers["x-inertia-error-bag"];
			s.errors = typeof bag === "string" && bag !== "" ? { [bag]: errors } : errors;
			return send(302, { location: req.headers["referer"] ? new URL(String(req.headers["referer"])).pathname : "/" });
		};

		const header = (name: string) =>
			typeof req.headers[name] === "string" && req.headers[name] !== ""
				? String(req.headers[name]).split(",")
				: undefined;
		// What a partial reload of `component` asks for, if it is one.
		const partialOf = (component: string) => {
			const only = header("x-inertia-partial-data");
			const except = header("x-inertia-partial-except");
			const partial =
				req.headers["x-inertia-partial-component"] === component &&
				(only !== undefined || except !== undefined);
			return { partial, only, except, reset: header("x-inertia-reset") ?? [] };
		};
		// Regular props; `always` ones ignore the partial filters; `optional`
		// ones are resolved only when a partial reload selects them; `deferred`
		// ones too, the full page listing them by group (deferredProps); `once`
		// ones are skipped when the client says it has them
		// (X-Inertia-Except-Once-Props). `page`: more page fields (mergeProps…).
		const render = async (
			component: string,
			props: Record<string, unknown>,
			kinds: {
				always?: Record<string, unknown>;
				optional?: Record<string, () => unknown>;
				deferred?: Record<string, Record<string, () => unknown>>;
				once?: Record<string, () => unknown>;
				page?: Record<string, unknown>;
			} = {},
		) => {
			const always = { ...kinds.always, errors: s.errors };
			s.errors = {};
			const flash = s.flash;
			s.flash = {};
			const { partial, only, except } = partialOf(component);
			const lazy = {
				...kinds.optional,
				...Object.assign({}, ...Object.values(kinds.deferred ?? {})),
			} as Record<string, () => unknown>;
			const onceKept = header("x-inertia-except-once-props") ?? [];
			let out = props;
			if (partial) {
				const wanted = (k: string) => only === undefined || only.some((p) => p.split(".")[0] === k);
				let all = { ...props };
				for (const k of Object.keys(lazy).filter(wanted)) all[k] = await lazy[k]!();
				for (const k of Object.keys(kinds.once ?? {}))
					if (only?.some((p) => p.split(".")[0] === k)) all[k] = await kinds.once![k]!();
				if (only !== undefined) all = pick(all, only);
				out = except !== undefined ? drop(all, except) : all;
			} else {
				out = { ...props };
				for (const k of Object.keys(kinds.once ?? {}))
					if (!onceKept.includes(k)) out[k] = await kinds.once![k]!();
			}
			const page = {
				component,
				props: { ...out, ...always },
				url: path + url.search,
				version,
				flash,
				// As Laravel's EncryptHistory middleware on the signed-in routes.
				...(s.user ? { encryptHistory: true } : {}),
				...(s.clearHistory ? { clearHistory: true } : {}),
				...kinds.page,
				...(kinds.deferred !== undefined && !partial
					? {
							deferredProps: Object.fromEntries(
								Object.entries(kinds.deferred).map(([group, ps]) => [group, Object.keys(ps)]),
							),
						}
					: {}),
				...(kinds.once !== undefined
					? {
							onceProps: Object.fromEntries(
								Object.keys(kinds.once).map((k) => [k, { prop: k, expiresAt: null }]),
							),
						}
					: {}),
			};
			delete s.clearHistory;
			if (inertia) {
				return send(
					200,
					{ "content-type": "application/json", "x-inertia": "true", vary: "X-Inertia" },
					encode(page),
				);
			}
			// As Laravel's SSR gateway: no answer → the page renders on the client.
			const rendered =
				ssr === undefined
					? undefined
					: await fetch(`${cookies["ssr"] === "down" ? "http://127.0.0.1:1" : ssr}/render`, {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: encode(page),
						})
							.then((r) => (r.ok ? (r.json() as Promise<{ head: string[]; body: string }>) : undefined))
							.catch(() => undefined);
			send(
				200,
				{ "content-type": "text/html; charset=utf-8" },
				`<!doctype html><html><head><meta charset="utf-8">${rendered?.head.join("") || "<title>Inertia</title>"}</head><body>` +
					(rendered?.body ??
						`<script data-page="app" type="application/json">${encode(page).replace(/</g, "\\u003c")}</script>` +
							`<div id="app"></div>`) +
					`</body></html>`,
			);
		};

		// Test hook: a deploy, the assets changed.
		if (method === "GET" && path === "/__version") {
			version = url.searchParams.get("v") ?? VERSION;
			return send(200, { "content-type": "text/plain" }, version);
		}
		// Version drift: a stale client gets a hard reload instead of a stale page.
		if (inertia && method === "GET" && req.headers["x-inertia-version"] !== version) {
			return send(409, { "x-inertia-location": url.pathname + url.search });
		}
		if (method !== "GET" && req.headers["x-xsrf-token"] !== s.xsrf) {
			return send(419, { "content-type": "text/plain" }, "CSRF token mismatch");
		}

		const body = method === "GET" ? {} : await readBody(req);
		const user = s.user;
		const ws = path.match(/^\/w\/([^/]+)\/pages(?:\/([^/]+))?$/);

		if (method === "GET" && (path === "/login" || path === "/register")) {
			if (user) return redirect(`/dashboard`);
			return render(path === "/login" ? "Auth/Login" : "Auth/Register", {});
		}
		if (method === "POST" && path === "/register") {
			const errors: Record<string, string> = {};
			const email = str(body["email"]);
			if (str(body["name"]).trim() === "") errors["name"] = "The name field is required.";
			if (!/^\S+@\S+\.\S+$/.test(email)) errors["email"] = "Enter a full email address, like ada@example.com.";
			else if (users.has(email)) errors["email"] = "The email has already been taken.";
			if (str(body["password"]).length < 8) errors["password"] = "Use at least 8 characters for the password.";
			else if (body["password"] !== body["password_confirmation"])
				errors["password"] = "Type the same password in both fields.";
			if (Object.keys(errors).length > 0) return invalid(errors);
			const u: User = {
				name: str(body["name"]),
				avatar: null,
				team: "",
				email,
				password: str(body["password"]),
				slug: `ws-${nextId++}`,
				pages: [],
				preferences: { bio: "", timezone: "UTC", newsletter: false, topics: [], theme: "light" },
			};
			users.set(email, u);
			s.user = u;
			return redirect("/dashboard");
		}
		if (method === "POST" && path === "/login") {
			const u = users.get(str(body["email"]));
			if (!u || u.password !== body["password"])
				return invalid({ email: "These credentials do not match our records." });
			s.user = u;
			// 302, as Laravel answers a POST: the browser follows it with a GET.
			return send(302, { location: "/dashboard" });
		}
		if (method === "POST" && path === "/logout") {
			delete s.user;
			s.clearHistory = true;
			return redirect("/login");
		}

		// Signed out too: screens sharing persistent layouts. `appName` is the
		// shared data a layout reads.
		const settings = path.match(/^\/settings\/(account|notifications|help)$/);
		if (method === "GET" && settings) {
			const section = settings[1]!;
			return render(`Settings/${section[0]!.toUpperCase()}${section.slice(1)}`, { appName: "Example" });
		}

		if (!user) return redirect("/login");
		if (method === "GET" && path === "/dashboard") return redirect(`/w/${user.slug}/pages`);
		if (method === "GET" && path === "/profile")
			return render("Profile/Edit", {
				user: { name: user.name, avatar: user.avatar },
				team: user.team,
				pageCount: user.pages.length,
				preferences: user.preferences,
			});
		if (method === "POST" && path === "/profile") {
			const name = str(body["name"]).trim();
			if (name === "") return invalid({ name: "The name field is required." });
			user.name = name;
			const avatar = body["avatar"];
			if (avatar instanceof File) user.avatar = { name: avatar.name, size: avatar.size };
			return back();
		}
		if (method === "POST" && path === "/preferences") {
			const topics = Array.isArray(body["topics"]) ? body["topics"].map(str) : [];
			const errors: Record<string, string> = {};
			if (str(body["bio"]).length > 80) errors["bio"] = "The bio may not be greater than 80 characters.";
			if (topics.some((t) => !["php", "go", "rust"].includes(t))) errors["topics"] = "Pick a listed topic.";
			if (Object.keys(errors).length > 0) return invalid(errors);
			user.preferences = {
				bio: str(body["bio"]),
				timezone: str(body["timezone"]),
				newsletter: body["newsletter"] === true,
				topics,
				theme: str(body["theme"]),
			};
			return back();
		}
		if (method === "POST" && path === "/team") {
			const name = str(body["name"]).trim();
			if (name === "") return invalid({ name: "The team name field is required." });
			user.team = name;
			return back();
		}
		// What a JSON API answers, not Inertia: core shows it in its modal.
		if (method === "POST" && path === "/profile/strict")
			return send(
				422,
				{ "content-type": "application/json" },
				JSON.stringify({ message: "The name is invalid.", errors: { name: ["The name is invalid."] } }),
			);
		if (method === "GET" && path === "/crash")
			return send(500, { "content-type": "text/html" }, "<h1>Server Error</h1><p>Something broke.</p>");
		// Any method: core follows with a GET.
		if (path === "/old-profile")
			return inertia ? send(409, { "x-inertia-redirect": "/profile" }) : redirect("/profile");
		if (path === "/feed" || path === "/feed/posts") {
			const posts = (s.posts ??= Array.from({ length: 20 }, (_, i) => ({
				id: i + 1,
				title: `Post ${i + 1}`,
				served: 0,
			})));
			if (method === "POST") {
				const title = str(body["title"]).trim();
				if (title === "") return invalid({ title: "The title field is required." });
				posts.push({ id: posts.length + 1, title, served: 0 });
				s.flash = { toast: `Published “${title}”` };
				return redirect("/feed");
			}
			if (method === "GET") {
				const { partial, only, reset } = partialOf("Feed/Index");
				const asks = (prop: string) =>
					!partial || only === undefined || only.some((p) => p.split(".")[0] === prop);
				const current = Math.max(1, Number(url.searchParams.get("page") ?? 1));
				const last = Math.ceil(posts.length / PER_PAGE);
				const slice = posts.slice((current - 1) * PER_PAGE, current * PER_PAGE);
				// `served` tells a post sent again (matched by id) from a new one.
				if (asks("posts")) for (const p of slice) p.served++;
				const polled = partial && asks("metrics");
				if (polled) s.polls++;
				const resetPosts = reset.includes("posts");
				const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
				return render(
					"Feed/Index",
					{
						posts: slice.map((p) => ({ ...p })),
						// A poll sends the changed leaf only: deep-merged into the rest.
						metrics: polled
							? { live: { polls: s.polls } }
							: { views: BigInt("9007199254740993"), live: { online: 1, polls: s.polls } },
					},
					{
						deferred: {
							default: {
								activity: async () => (await sleep(100), [`${user.name} opened the feed`]),
							},
							slow: {
								trending: async () => (
									await sleep(Number(url.searchParams.get("delay") ?? 800)), ["#effect", "#inertia"]
								),
							},
						},
						once: { categories: () => ["News", "Tech"] },
						optional: {
							suggestions: async () => (await sleep(300), ["Grace", "Alan", "Barbara", "Edsger"]),
						},
						page: {
							// Merged unless reset; the previous page is prepended (the client's
							// merge intent). Listed only when sent, as Laravel does: core would
							// merge an absent prop into undefined.
							...(resetPosts || !asks("posts")
								? {}
								: req.headers["x-inertia-infinite-scroll-merge-intent"] === "prepend"
									? { prependProps: ["posts"] }
									: { mergeProps: ["posts"] }),
							matchPropsOn: ["posts.id"],
							...(asks("metrics") ? { deepMergeProps: ["metrics"] } : {}),
							scrollProps: {
								posts: {
									pageName: "page",
									currentPage: current,
									previousPage: current > 1 ? current - 1 : null,
									nextPage: current < last ? current + 1 : null,
									reset: resetPosts,
								},
							},
						},
					},
				);
			}
		}
		if (ws && ws[1] === user.slug) {
			const workspace = { slug: user.slug, name: `${user.name}'s workspace` };
			if (method === "GET" && !ws[2])
				return render(
					"Pages/Index",
					{ workspace, pages: user.pages },
					{
						always: { auth: { name: user.name } },
						// Costly: only on demand, and slow enough to cancel.
						optional: {
							stats: async () => {
								await new Promise((r) => setTimeout(r, Number(url.searchParams.get("delay") ?? 800)));
								return { count: user.pages.length };
							},
						},
					},
				);
			if (method === "POST" && !ws[2]) {
				const title = str(body["title"]).trim();
				if (title === "") return invalid({ title: "The title field is required." });
				user.pages.push({ id: `p${nextId++}`, title, children: [] });
				return back();
			}
			if (method === "DELETE" && ws[2]) {
				remove(user.pages, ws[2]);
				return redirect(`/w/${user.slug}/pages`);
			}
		}
		send(404, { "content-type": "text/plain" }, "Not found");
	};

	return new Promise((resolve) => {
		const server = createServer((req, res) => {
			handler(req, res).catch((e) => {
				res.writeHead(500);
				res.end(String(e));
			});
		});
		server.listen(port, "127.0.0.1", () => {
			const addr = server.address();
			const p = typeof addr === "object" && addr ? addr.port : port;
			resolve({ server, url: `http://127.0.0.1:${p}` });
		});
	});
};

if (import.meta.main) {
	const port = Number(process.env["PORT"] ?? 8013);
	const { url } = await startServer(port, process.env["INERTIA_SSR_URL"]);
	console.log(`fake inertia server on ${url}`);
}
