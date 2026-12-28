#!/usr/bin/env node
// Zero-dependency dev server for the interactive bench.
//
// The interesting part: the browser runs the exact same TypeScript modules
// as the CLI and tests. When the page imports ../src/tracer.ts, this server
// reads the .ts file, strips its types with Node's built-in
// module.stripTypeScriptTypes, and serves the result as JavaScript. No
// bundler, no build output to keep in sync, no node_modules.
//
//   node --no-warnings server.ts        # then open http://localhost:4180
//
// (--no-warnings silences Node's experimental-feature notice for type
// stripping. The code only uses erasable type syntax, so stripping is a
// purely mechanical transform.)

import { readFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.env.PORT ?? 4180);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/web/index.html";

  // Only the web assets and the shared src modules are public.
  if (!pathname.startsWith("/web/") && !pathname.startsWith("/src/")) {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
    return;
  }
  const filePath = normalize(join(ROOT, pathname));
  if (!filePath.startsWith(ROOT) || !existsSync(filePath)) {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
    return;
  }

  if (pathname.endsWith(".ts")) {
    const source = readFileSync(filePath, "utf8");
    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
    res.end(stripTypeScriptTypes(source));
    return;
  }
  res.writeHead(200, { "content-type": MIME[extname(filePath)] ?? "application/octet-stream" });
  res.end(readFileSync(filePath));
});

server.listen(PORT, () => {
  console.log(`caustic bench at http://localhost:${PORT}`);
});
