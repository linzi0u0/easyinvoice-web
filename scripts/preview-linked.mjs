import { request } from "node:http";
import serve from "serve-handler";
import { application } from "../server/api.mjs";

import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { unzipSync, zipSync } from "fflate";

// Build a distinct unpacked extension from the tested ZIP. Keep production files intact.
const { version } = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
const download = "/downloads/easyinvoice-" + version + ".zip";
const files = unzipSync(readFileSync("out" + download));
const dir = ".data/java/extension-local";
mkdirSync(dir, { recursive: true });
for (const [name, bytes] of Object.entries(files)) {
  if (!/^[a-z]+\.(js|html|json|css)$/.test(name))
    throw Error("Unexpected extension entry");
  const source = Buffer.from(bytes)
    .toString("utf8")
    .replaceAll("https://www.vizsell.com/*", "http://127.0.0.1/*")
    .replaceAll('"https://www.vizsell.com"', '"http://127.0.0.1:45106"')
    .replaceAll('"https://vizsell.com"', '"http://127.0.0.1:45106"')
    .replaceAll("https://vizsell.com/plugin", "http://127.0.0.1:45107")
    .replaceAll("https://vizsell.com/*", "http://127.0.0.1/*")
    .replaceAll("https://vizsell.com/", "http://127.0.0.1:45106/")
    .replaceAll("vizsell.com", "本地预览")
    .replaceAll("EasyInvoice 发票查验", "EasyInvoice 本地测试")
    .replaceAll("发送至 Vizsell", "发送至本机");
  files[name] = Buffer.from(source);
  writeFileSync(dir + "/" + name, files[name]);
}
const localZip = Buffer.from(zipSync(files));
writeFileSync(".data/java/easyinvoice-local.zip", localZip);
copyFileSync("target/easyinvoice-1.0.0.jar", ".data/java/preview.jar");

// A disposable site account store for the local Java workspace preview.
const site = application({
  path: ":memory:",
  env: {},
  staticHandler(req, res) {
    if (req.url === download) {
      res.writeHead(200, {
        "content-type": "application/zip",
        "cache-control": "no-store",
        "content-disposition": "attachment; filename=easyinvoice-local.zip",
      });
      return res.end(localZip);
    }
    if (!req.url.startsWith("/plugin/api/workspace/"))
      return serve(req, res, { public: "out" });
    const upstream = request(
      {
        hostname: "127.0.0.1",
        port: 45107,
        path: req.url.slice("/plugin".length),
        method: req.method,
        headers: req.headers,
      },
      (reply) => {
        res.writeHead(reply.statusCode, reply.headers);
        reply.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  },
});
site.listen(45106, "127.0.0.1", () => {
  const java = spawn("java", ["-jar", ".data/java/preview.jar"], {
    stdio: "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      BIND: "127.0.0.1",
      PORT: "45107",
      WEBSITE_API: "http://127.0.0.1:45106",
      DB_URL: "jdbc:h2:mem:preview",
      JWT_SECRET: "",
      BILLING_MOCK_SECRET: "",
    },
  });
  const stop = () => {
    java.kill();
    site.close();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  java.on("error", (err) => {
    console.error(err.message);
    site.close();
    process.exitCode = 1;
  });
  java.on("exit", (code) => {
    site.close();
    process.exitCode = code || 0;
  });
  console.log("Website preview http://127.0.0.1:45106 · local extension", dir);
});
