import type { IncomingMessage } from "node:http";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

// The Inertia server to proxy to: test/fixtures/server.ts by default.
const SERVER = process.env["INERTIA_SERVER"] ?? "http://127.0.0.1:8013";

const body = (req: IncomingMessage) =>
	new Promise<Buffer>((resolve) => {
		const chunks: Buffer[] = [];
		req.on("data", (c: Buffer) => chunks.push(c));
		req.on("end", () => resolve(Buffer.concat(chunks)));
	});

const escape = (text: string) =>
	text.replace(/[&<>"]/g, (c) => `&${({ "&": "amp", "<": "lt", ">": "gt", '"': "quot" } as const)[c as "&"]};`);

// An Inertia page's HTML gets the example's stylesheet and the wire panel
// (example/wire.ts), whose first entry is this document request: there
// before any script runs.
const withWire = (html: string, method: string, url: string, status: number) => {
	const component = /&quot;component&quot;:&quot;([^&]+)&quot;|"component":"([^"]+)"/.exec(html);
	if (component === null) return html;
	const ssr = html.includes('data-server-rendered="true"');
	const entry =
		`<li><div class="line"><span class="chip request">${escape(method)}</span><span>${escape(url)}</span><span class="note">document</span></div>` +
		`<div class="line"><span class="chip response">${status}</span><span>${escape((component[1] ?? component[2] ?? "").replaceAll("\\/", "/"))}</span>` +
		`<span class="note">${ssr ? "HTML rendered by the server" : "HTML shell, client renders"}</span></div></li>`;
	return html
		.replace("</head>", '<link rel="stylesheet" href="/example/style.css"></head>')
		.replace("</body>", `<aside id="wire" aria-hidden="true"><h2>On the wire</h2><ol>${entry}</ol></aside></body>`);
};

// Dev stand-in for "the server renders the HTML": everything that is not a Vite module
// goes to the Inertia server, same origin so the cookies and XSRF work. The
// server's HTML (its <script data-page>) gets our entry module instead of the
// React one, which a real deployment would do from resources/views/app.html.
const inertiaServer = (): Plugin => ({
	name: "inertia-server",
	configureServer(server) {
		server.middlewares.use(async (req, res, next) => {
			const url = req.url ?? "/";
			if (/^\/(src|example|@|node_modules)\//.test(url) || url.startsWith("/@")) {
				return next();
			}
			const headers = new Headers();
			for (const [k, v] of Object.entries(req.headers)) {
				if (k !== "host" && typeof v === "string") headers.set(k, v);
			}
			const hasBody = req.method !== "GET" && req.method !== "HEAD";
			let upstream: Response;
			try {
				upstream = await fetch(SERVER + url, {
					method: req.method ?? "GET",
					headers,
					...(hasBody ? { body: new Uint8Array(await body(req)) } : {}),
					redirect: "manual",
				});
			} catch {
				res.statusCode = 502;
				res.setHeader("content-type", "text/plain; charset=utf-8");
				res.end(`Inertia server unreachable at ${SERVER}. Start it: bun test/fixtures/server.ts\n`);
				return;
			}
			res.statusCode = upstream.status;
			upstream.headers.forEach((v, k) => {
				if (["set-cookie", "content-length", "content-encoding"].includes(k)) return;
				// The server builds absolute redirects from the Host it sees (its own).
				res.setHeader(k, k === "location" || k === "x-inertia-location" ? v.replace(SERVER, "") : v);
			});
			res.setHeader("set-cookie", upstream.headers.getSetCookie());
			let out = Buffer.from(await upstream.arrayBuffer());
			if (upstream.headers.get("content-type")?.includes("text/html")) {
				const html = withWire(out.toString(), req.method ?? "GET", url, upstream.status).replace(
					"</body>",
					'<script type="module" src="/example/main.ts"></script></body>',
				);
				out = Buffer.from(await server.transformIndexHtml(url, html));
			}
			res.end(out);
		});
	},
});

export default defineConfig({
	root: fileURLToPath(new URL("..", import.meta.url)),
	plugins: [inertiaServer()],
	server: { port: 5174, strictPort: true },
});
