import { build } from "esbuild";

// One file without dependencies, so that "npx github:Fhiroj93/wontrun" and the GitHub Action start at once.
await build({
  entryPoints: ["src/cli.ts"],
  outfile: "dist/cli.mjs",
  bundle: true,
  platform: "node",
  target: "node18",
  format: "esm",
  legalComments: "none",
  banner: { js: `#!/usr/bin/env node\nimport{createRequire as __r}from'node:module';const require=__r(import.meta.url);` },
});
