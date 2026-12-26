import { cpSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";

// The website: the same rules and checks, without access to the computer.
const shim = (n) => resolve(`online/shims/${n}.ts`);
mkdirSync("site", { recursive: true });
await build({
  entryPoints: { app: "online/app.ts" },
  outdir: "site",
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  assetNames: "fonts/[name]",
  loader: { ".woff2": "file", ".woff": "file" },
  inject: [shim("process")],
  logLevel: "info",
  plugins: [
    {
      name: "browser",
      setup(b) {
        b.onResolve({ filter: /^\.\/sys$/ }, () => ({ path: shim("sys") }));
        b.onResolve({ filter: /^node:(fs|os)$/ }, (a) => ({ path: shim(a.path.slice(5)) }));
        b.onResolve({ filter: /^node:path$/ }, () => ({ path: resolve("node_modules/path-browserify/index.js") }));
      },
    },
  ],
});
for (const f of ["index.html", "system.js", "icon.svg"]) cpSync(`online/${f}`, `site/${f}`);
