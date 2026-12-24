/** Build the self-contained ESM app. Requires an Octop dashboard checkout. */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const uiDir = path.dirname(fileURLToPath(import.meta.url));
const dashboard = process.env.OCTOP_DASHBOARD_DIR;
if (!dashboard) throw new Error("Set OCTOP_DASHBOARD_DIR to the Octop dashboard directory");
const require = createRequire(path.join(dashboard, "package.json"));
const esbuild = require("esbuild");

await esbuild.build({
  absWorkingDir: uiDir,
  entryPoints: ["src/mount.jsx"],
  outfile: "index.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["es2020"],
  minify: true,
  legalComments: "eof",
  define: { "process.env.NODE_ENV": '"production"' },
  nodePaths: [path.join(dashboard, "node_modules")],
});
