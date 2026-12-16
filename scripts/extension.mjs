import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { zipSync } from "fflate";
const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
const names = [
  "manifest.json",
  "api.js",
  "background.js",
  "index.html",
  "official.js",
  "site.js",
  "popup.html",
  "popup.js",
  "style.css",
  "workspace.js",
];
const files = Object.fromEntries(
  names.map((name) => [name, readFileSync("extension/" + name)]),
);
if (
  !files["api.js"].toString().includes("https://vizsell.com/plugin") ||
  manifest.host_permissions.some((s) => s.includes("127.0.0.1"))
)
  throw Error("Check plugin production endpoint");
mkdirSync("public/downloads", { recursive: true });
writeFileSync(
  "public/downloads/easyinvoice-" + manifest.version + ".zip",
  zipSync(files, { mtime: new Date(2026, 0, 1) }),
);
