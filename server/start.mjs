import { mkdirSync } from "node:fs";
import { application } from "./api.mjs";
const apiOnly = process.argv.includes("--api");
const serve = apiOnly ? null : (await import("serve-handler")).default;
const dir = process.env.DATA_DIR || ".data/private";
mkdirSync(dir, { recursive: true, mode: 0o700 });
process.umask(0o077);
application({
  path: dir + "/data.sqlite",
  env: process.env,
  staticHandler: serve
    ? (req, res) => serve(req, res, { public: "out" })
    : null,
}).listen(
  Number(process.env.PORT || (apiOnly ? 45101 : 45100)),
  process.env.BIND || "127.0.0.1",
  () => console.log("EasyInvoice ready"),
);
