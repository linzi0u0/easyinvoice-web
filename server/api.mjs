import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { hash, validNotification, order, verify } from "./services.mjs";
import { zipSync, strToU8 } from "fflate";
import { complete } from "../app/fields.ts";

const token = () => randomBytes(32).toString("hex");
const password = (pw, salt) =>
  promisify(scrypt)(pw, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 });
function requireOK(ok, status, message) {
  if (!ok) throw Object.assign(Error(message), { status });
}
const day = 86400000;
function formatFile(bytes, name) {
  const ext = name.split(".").pop().toLowerCase();
  const head = bytes.subarray(0, 12);
  return (
    (ext === "pdf" && head.toString().startsWith("%PDF-")) ||
    (ext === "png" && head.toString("hex").startsWith("89504e470d0a1a0a")) ||
    (["jpg", "jpeg"].includes(ext) &&
      head.toString("hex").startsWith("ffd8ff")) ||
    (ext === "webp" && /^RIFF....WEBP$/s.test(head.toString("latin1")))
  );
}
function pack(rows, recorded) {
  requireOK(
    Array.isArray(rows) && rows.length > 0 && rows.length <= 100,
    400,
    "明细数量无效",
  );
  const keys = [
    "文件名",
    "发票号码",
    "发票代码",
    "开票日期",
    "金额",
    "状态",
    "提示",
    "来源",
    "查验流水",
  ];
  const clean = rows.map((row) =>
    Object.fromEntries(
      keys.map((k) => [k, String(row[k] ?? "").slice(0, 250)]),
    ),
  );
  for (const [i, r] of clean.entries()) {
    if (r.查验流水 || r.来源 === "接口核验") {
      const f = {
        number: r.发票号码,
        code: r.发票代码,
        date: r.开票日期.replaceAll("-", ""),
        amount: r.金额,
        check: String(rows[i].check || ""),
      };
      const verified = recorded(hash(JSON.stringify(f)), r.查验流水);
      requireOK(verified, 400, "未找到对应的核验记录");
      r.状态 = verified.status;
      r.来源 = "接口核验";
    } else {
      requireOK(
        ["", "待查验", "待补全", "查验一致", "查验异常"].includes(r.状态),
        400,
        "状态无效",
      );
      r.来源 = ["查验一致", "查验异常"].includes(r.状态) ? "手动记录" : "";
    }
  }
  function cell(v) {
    if (/^\s*[=+@-]/.test(v) && !/^-\d+(\.\d+)?$/.test(v)) v = "'" + v;
    if (/^\d{8,}$/.test(v)) v += "\t";
    return '"' + v.replaceAll('"', '""') + '"';
  }
  const csv = [keys, ...clean.map((r) => Object.values(r))]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
  return Buffer.from(
    zipSync({
      "发票明细.csv": strToU8("\ufeff" + csv),
      "发票明细.json": strToU8(JSON.stringify(clean, null, 2)),
    }),
  );
}
export function application({
  path,
  env,
  staticHandler,
  provider = verify,
  checkout = order,
}) {
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA busy_timeout=5000;",
  );
  db.exec(
    [
      "CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT UNIQUE, salt TEXT, pw BLOB, credits INTEGER DEFAULT 0 CHECK(credits>=0))",
      "CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY,uid TEXT,expires INTEGER)",
      "CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,uid TEXT,kind TEXT,name TEXT,created INTEGER,bytes BLOB,downloads INTEGER DEFAULT 0,last INTEGER,share TEXT,expires INTEGER)",
      "CREATE INDEX IF NOT EXISTS owner ON files(uid,created)",
      "CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,uid TEXT,aoid TEXT UNIQUE,paid INTEGER DEFAULT 0,created INTEGER)",
      "CREATE TABLE IF NOT EXISTS checks(id TEXT PRIMARY KEY,uid TEXT,fingerprint TEXT,status TEXT,ref TEXT,created INTEGER,charged INTEGER)",
      "CREATE INDEX IF NOT EXISTS byowner ON checks(uid,created)",
    ].join(";"),
  );
  const run = (s, ...a) => db.prepare(s).run(...a);
  const one = (s, ...a) => db.prepare(s).get(...a);
  function atomic(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = fn();
      db.exec("COMMIT");
      return r;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  const free = env.BILLING !== "paid";
  const ready = !!(
    env.VERIFY_PROVIDER === "tencent" &&
    env.TENCENT_SECRET_ID &&
    env.TENCENT_SECRET_KEY
  );
  const pay = !!(
    !free &&
    ready &&
    env.XORPAY_AID &&
    env.XORPAY_APP_SECRET &&
    env.SITE_URL
  );
  const production = env.NODE_ENV === "production";
  const cookie = production ? "__Host-einvoice" : "einvoice";
  const active = new Set();
  const limits = new Map();
  function limit(key, max, interval = 60000) {
    const t = Date.now();
    if (limits.size > 10000)
      for (const [k, v] of limits) if (v.until < t) limits.delete(k);
    if (!limits.has(key) || limits.get(key).until < t)
      limits.set(key, { n: 0, until: t + interval });
    requireOK(++limits.get(key).n <= max, 429, "操作频繁，请稍后重试");
  }
  function refund(row) {
    if (
      run("DELETE FROM checks WHERE id=? AND status IS NULL", row.id).changes &&
      row.charged
    )
      run("UPDATE users SET credits=credits+1 WHERE id=?", row.uid);
  }
  // This service runs as one writer. Recover interrupted reservations on boot.
  atomic(() =>
    db
      .prepare("SELECT * FROM checks WHERE status IS NULL")
      .all()
      .forEach(refund),
  );
  let proxy = false;
  async function handle(req, res) {
    const url = new URL(req.url, "http://localhost");
    const route = url.pathname;
    if (!route.startsWith("/api/") && staticHandler)
      return staticHandler(req, res);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const send = (data = { ok: true }) => {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(data));
    };
    const post = req.method === "POST";
    const ip = production ? req.headers["x-real-ip"] : req.socket.remoteAddress;
    requireOK(post || req.method === "GET", 405, "请求方式无效");
    if (post && route !== "/api/xorpay/notify") {
      requireOK(
        req.headers["x-easyinvoice"] === "1" &&
          (!production ||
            [env.SITE_URL, "https://www.vizsell.com"].includes(
              req.headers.origin,
            )),
        403,
        "请从本站提交",
      );
    }
    const raw = async (max = 128 * 1024) => {
      const chunks = [];
      let n = 0;
      for await (const chunk of req) {
        n += chunk.length;
        requireOK(n <= max, 413, "文件过大");
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    };
    async function json() {
      const body = await raw();
      try {
        const result = JSON.parse(body);
        if (!result || typeof result !== "object") throw Error();
        return result;
      } catch {
        requireOK(false, 400, "请求格式不正确");
      }
    }
    const digest = hash(
      (req.headers.cookie || "")
        .split(";")
        .map((s) => s.trim())
        .find((s) => s.startsWith(cookie + "="))
        ?.slice(cookie.length + 1) || "",
    );
    const user = one(
      "SELECT id,name,credits FROM users JOIN sessions ON users.id=sessions.uid WHERE digest=? AND expires>?",
      digest,
      Date.now(),
    );
    const setCookie = (value, ttl) =>
      res.setHeader(
        "Set-Cookie",
        cookie +
          "=" +
          value +
          "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
          ttl +
          (production ? "; Secure" : ""),
      );
    if (route === "/api/me")
      return send({ user: user ?? null, free, ready, pay });
    if (post && ["/api/register", "/api/login"].includes(route)) {
      limit("auth" + ip, 30);
      limit("global-auth", 120);
      const { username, password: pw } = await json();
      const name = String(username ?? "")
        .trim()
        .toLowerCase();
      requireOK(
        /^[a-z0-9_\u4e00-\u9fff]{3,32}$/.test(name) &&
          typeof pw === "string" &&
          pw.length >= 10 &&
          pw.length <= 128,
        400,
        "用户名需 3–32 位中英文、数字或下划线，密码需 10–128 位",
      );
      limit("login" + name, 12);
      let u = one("SELECT * FROM users WHERE name=?", name);
      const salt = u?.salt || token();
      const secret = await password(pw, salt);
      if (route === "/api/register") {
        limit("signup" + ip, 8, day);
        const id = token();
        requireOK(
          run(
            "INSERT OR IGNORE INTO users(id,name,salt,pw) VALUES(?,?,?,?)",
            id,
            name,
            salt,
            secret,
          ).changes,
          409,
          "用户名已被使用",
        );
        u = { id };
      } else
        requireOK(u && timingSafeEqual(secret, u.pw), 401, "用户名或密码错误");
      const sid = token();
      run(
        "DELETE FROM sessions WHERE expires<=? OR digest=?",
        Date.now(),
        digest,
      );
      run(
        "INSERT INTO sessions VALUES(?,?,?)",
        hash(sid),
        u.id,
        Date.now() + 7 * day,
      );
      setCookie(sid, 604800);
      return send();
    }
    if (post && route === "/api/logout") {
      run("DELETE FROM sessions WHERE digest=?", digest);
      setCookie("", 0);
      return send();
    }
    if (post && route === "/api/xorpay/notify") {
      const p = Object.fromEntries(
        new URLSearchParams((await raw()).toString()),
      );
      requireOK(validNotification(p, env.XORPAY_APP_SECRET), 403, "签名无效");
      atomic(() => {
        const o = one(
          "SELECT * FROM orders WHERE id=? AND aoid=?",
          p.order_id,
          p.aoid,
        );
        requireOK(o, 404, "订单不存在");
        if (run("UPDATE orders SET paid=1 WHERE id=? AND paid=0", o.id).changes)
          run("UPDATE users SET credits=credits+10 WHERE id=?", o.uid);
      });
      return res.end("success");
    }
    function fileResponse(file) {
      requireOK(file, 404, "文件不存在或链接已失效");
      res.setHeader(
        "Content-Disposition",
        "attachment; filename*=UTF-8''" + encodeURIComponent(file.name),
      );
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Security-Policy", "sandbox");
      run(
        "UPDATE files SET downloads=downloads+1,last=? WHERE id=?",
        Date.now(),
        file.id,
      );
      res.end(file.bytes);
    }
    if (post && route === "/api/shared") {
      limit("shared" + ip, 30);
      const { key } = await json();
      return fileResponse(
        one(
          "SELECT id,name,bytes FROM files WHERE kind='export' AND share=? AND expires>?",
          hash(String(key)),
          Date.now(),
        ),
      );
    }
    requireOK(user, 401, "请先登录");
    const uid = user.id;
    requireOK(
      req.headers["x-owner"] === uid,
      409,
      "登录账户已变化，请刷新页面",
    );
    if (route === "/api/history") {
      limit("history" + uid, 120);
      const files = db
        .prepare(
          "SELECT id,name,kind,created,last,downloads,expires,length(bytes) size FROM files WHERE uid=? ORDER BY created DESC",
        )
        .all(uid);
      return send({ files });
    }
    if (post && ["/api/upload", "/api/package"].includes(route)) {
      limit("uploads" + uid, 150);
      limit("uploads-ip" + ip, 300);
      const upload = route === "/api/upload";
      let filename = "";
      if (upload) {
        try {
          filename = decodeURIComponent(req.headers["x-file-name"] || "");
        } catch {
          requireOK(false, 400, "文件名无效");
        }
      }
      const name = upload
        ? filename
        : "发票明细-" + new Date().toISOString().slice(0, 10) + ".zip";
      requireOK(
        name && name.length < 220 && !/[\\\/\u0000-\u001f]/.test(name),
        400,
        "文件名无效",
      );
      const bytes = upload
        ? await raw(20 * 1024 * 1024)
        : pack((await json()).rows, (fp, ref) =>
            one(
              "SELECT status FROM checks WHERE uid=? AND fingerprint=? AND ref=? AND status IS NOT NULL",
              uid,
              fp,
              ref,
            ),
          );
      requireOK(!upload || formatFile(bytes, name), 400, "文件内容与格式不符");
      const id = token();
      const used = one(
        "SELECT COUNT(*) n,coalesce(sum(length(bytes)),0) size FROM files WHERE uid=?",
        uid,
      );
      requireOK(
        used.n < 500 && used.size + bytes.length <= 500 * 1024 * 1024,
        413,
        "个人空间已满，请删除旧记录",
      );
      requireOK(
        one("SELECT coalesce(sum(length(bytes)),0) total FROM files").total +
          bytes.length <=
          8 * 1024 ** 3,
        507,
        "存储空间不足",
      );
      run(
        "INSERT INTO files(id,uid,kind,name,created,bytes) VALUES(?,?,?,?,?,?)",
        id,
        uid,
        upload ? "upload" : "export",
        name,
        Date.now(),
        bytes,
      );
      return send({ id, name });
    }
    if (
      post &&
      ["/api/download", "/api/share", "/api/delete"].includes(route)
    ) {
      limit("file" + uid, 120);
      const { id, revoke } = await json();
      requireOK(typeof id === "string", 400, "请选择文件");
      if (route === "/api/download")
        return fileResponse(
          one("SELECT id,name,bytes FROM files WHERE id=? AND uid=?", id, uid),
        );
      if (route === "/api/delete") {
        run("DELETE FROM files WHERE uid=? AND id=?", uid, id);
        return send();
      }
      const key = revoke ? null : token();
      requireOK(
        run(
          "UPDATE files SET share=?, expires=? WHERE id=? AND uid=? AND kind='export'",
          key ? hash(key) : null,
          key ? Date.now() + day : null,
          id,
          uid,
        ).changes,
        404,
        "未找到导出包",
      );
      return send({ key });
    }
    if (post && route === "/api/xorpay/create") {
      requireOK(pay, 403, free ? "当前免费，无需付费" : "支付暂不可用");
      limit("orders" + uid, 4);
      const id = "ei" + randomBytes(14).toString("hex");
      const { aoid, qr } = await checkout(id, env);
      run(
        "INSERT INTO orders(id,uid,aoid,created) VALUES(?,?,?,?)",
        id,
        uid,
        aoid,
        Date.now(),
      );
      return send({ id, qr });
    }
    if (route === "/api/xorpay/status") {
      const row = one(
        "SELECT paid FROM orders WHERE id=? AND uid=?",
        url.searchParams.get("id"),
        uid,
      );
      requireOK(row, 404, "订单不存在");
      return send({ paid: !!row.paid });
    }
    if (route === "/api/proxy") {
      requireOK(
        env.OPERATOR_UID === uid && env.VERIFY_PROXY_URL,
        403,
        "仅允许已配置的管理员管理查验线路",
      );
      if (post) {
        const { enabled } = await json();
        requireOK(typeof enabled === "boolean", 400, "参数无效");
        proxy = enabled;
      }
      return send({ enabled: proxy });
    }
    if (post && route === "/api/verify") {
      requireOK(ready, 503, "站内核验暂未开通，本次未扣次");
      const { number, code, date, amount, check = "" } = await json();
      const f = { number, code, date, amount, check };
      requireOK(
        Object.values(f).every(
          (s) => typeof s === "string" && s.length <= 24,
        ) &&
          complete(f) &&
          (!check || (/^\d{6}$/.test(check) && number.length === 8)),
        400,
        "请核对票面字段",
      );
      const fingerprint = hash(JSON.stringify(f));
      const known = one(
        "SELECT status,ref FROM checks WHERE uid=? AND fingerprint=? AND status IS NOT NULL AND created>?",
        uid,
        fingerprint,
        Date.now() - day,
      );
      if (known) return send({ ...known, cached: true });
      requireOK(
        !active.has(uid) && active.size < 8,
        429,
        "查验正在进行，请稍后重试",
      );
      limit("check" + uid, 100, day);
      limit("verify" + ip, 200, day);
      limit("total", Number(env.CHECK_DAILY_LIMIT || 500), day);
      const row = { id: token(), uid, charged: free ? 0 : 1 };
      atomic(() => {
        if (!free)
          requireOK(
            run(
              "UPDATE users SET credits=credits-1 WHERE id=? AND credits>0",
              uid,
            ).changes,
            402,
            "查验次数不足",
          );
        run(
          "INSERT INTO checks(id,uid,fingerprint,created,charged) VALUES(?,?,?,?,?)",
          row.id,
          uid,
          fingerprint,
          Date.now(),
          row.charged,
        );
      });
      active.add(uid);
      try {
        const result = await provider(f, env, proxy);
        run(
          "UPDATE checks SET status=?,ref=? WHERE id=?",
          result.status,
          result.ref,
          row.id,
        );
        return send(result);
      } catch {
        atomic(() => refund(row));
        requireOK(false, 502, "未取得有效查验结果，未扣次，请稍后重试");
      } finally {
        active.delete(uid);
      }
    }
    requireOK(false, 404, "未找到接口");
  }
  const server = createServer((req, res) =>
    handle(req, res).catch((e) => {
      if (res.headersSent) return res.destroy();
      res.writeHead(e.status || 500, {
        "Content-Type": "application/json; charset=utf-8",
      });
      res.end(
        JSON.stringify({ error: e.status ? e.message : "服务暂时不可用" }),
      );
    }),
  );
  server.on("close", () => db.close());
  return server;
}
