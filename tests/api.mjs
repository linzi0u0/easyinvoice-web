import test from "node:test";
import assert from "node:assert/strict";
import { application } from "../server/api.mjs";
import { sign } from "../server/services.mjs";
const creds = { username: "testuser", password: "long-test-password" };
const fields = {
  number: "12345678901234567890",
  code: "",
  date: "20261201",
  amount: "199.99",
};
async function setup(t, paid = false) {
  const env = {
    VERIFY_PROVIDER: "tencent",
    SITE_URL: "https://example.test",
    XORPAY_APP_SECRET: "test",
    XORPAY_AID: "123",
    BILLING: paid ? "paid" : "free",
    TENCENT_SECRET_ID: "test",
    TENCENT_SECRET_KEY: "test",
  };
  let fail = false;
  const server = application({
    path: ":memory:",
    env,
    checkout: async () => ({ aoid: "aoid1", qr: "fake-qr" }),
    provider: async () => {
      if (fail) throw Error();
      return { status: "核验通过", ref: "ref123" };
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  function client() {
    let cookie = "",
      uid = "";
    async function call(path, body, expected = 200) {
      const res = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api/" + path,
        {
          method: body === undefined ? "GET" : "POST",
          headers: {
            cookie,
            "x-owner": uid,
            "x-file-name": "1.pdf",
            "x-easyinvoice": "1",
          },
          body:
            body === undefined
              ? undefined
              : typeof body === "string"
                ? body
                : JSON.stringify(body),
        },
      );
      const set = res.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      const bytes = Buffer.from(await res.arrayBuffer());
      assert.equal(
        res.status,
        expected,
        path + " " + bytes.toString().slice(0, 100),
      );
      const data = res.headers.get("content-type")?.includes("application/json")
        ? JSON.parse(bytes)
        : bytes;
      if (path === "me") uid = data.user?.id || "";
      return data;
    }
    return call;
  }
  const a = client();
  await a("register", creds);
  await a("me");
  return {
    a,
    client,
    env,
    fail: () => {
      fail = true;
    },
  };
}
test("private files, shared archives, revocation and logout", async (t) => {
  const { a, client } = await setup(t);
  const b = client();
  await b("history", undefined, 401);
  await b("register", { ...creds, username: "second" });
  await b("me");
  await a("upload", "invalid", 400);
  const file = await a("upload", "%PDF-1.6 test");
  await b("download", file, 404);
  await b("delete", file);
  await a("share", file, 404);
  assert.equal((await a("download", file)).toString(), "%PDF-1.6 test");
  await a(
    "package",
    {
      rows: [
        {
          文件名: "1.pdf",
          状态: "核验通过",
          来源: "接口核验",
          查验流水: "forged",
        },
      ],
    },
    400,
  );
  const bundle = await a("package", { rows: [{ 文件名: "1.pdf" }] });
  await b("share", bundle, 404);
  const link = await a("share", bundle);
  assert.equal((await client()("shared", link)).slice(0, 2).toString(), "PK");
  assert.equal(
    (await a("history")).files.find((f) => f.id === bundle.id).downloads,
    1,
  );
  await a("share", { ...bundle, revoke: true });
  await b("shared", link, 404);
  await a("delete", bundle);
  await a("logout", {});
  await a("history", undefined, 401);
  await a("login", { ...creds, password: "wrong-password" }, 401);
  await a("login", creds);
  await a("me");
  assert.equal((await a("history")).files.length, 1);
});
test("free mode blocks orders, caches results, and denies proxy controls", async (t) => {
  const { a, env } = await setup(t);
  await a("xorpay/create", {}, 403);
  await a("proxy", { enabled: true }, 403);
  await a("verify", { ...fields, date: "invalid" }, 400);
  assert.equal((await a("verify", fields)).ref, "ref123");
  assert.ok((await a("verify", fields)).cached);
  assert.equal((await a("me")).user.credits, 0);
  env.OPERATOR_UID = (await a("me")).user.id;
  env.VERIFY_PROXY_URL = "https://example.test";
  assert.ok((await a("proxy", { enabled: true })).enabled);
});
test("signed callbacks bind order, price and provider ID, and credit exactly once", async (t) => {
  const { a, client, fail } = await setup(t, true);
  await a("verify", fields, 402);
  const { id } = await a("xorpay/create", {});
  const notify = (price, aoid = "aoid1", secret = "test", expected = 200) =>
    client()(
      "xorpay/notify",
      new URLSearchParams({
        order_id: id,
        aoid,
        pay_price: price,
        pay_time: "12",
        sign: sign([aoid, id, price, "12"], secret),
      }).toString(),
      expected,
    );
  await notify("0.01", "aoid1", "test", 403);
  await notify("1", "aoid1", "invalid", 403);
  await notify("1", "other", "test", 404);
  await Promise.all([notify("1.00"), notify("1.00")]);
  assert.equal((await a("me")).user.credits, 10);
  await a("verify", fields);
  await a("verify", fields);
  fail();
  await a("verify", { ...fields, amount: "200.00" }, 502);
  assert.equal((await a("me")).user.credits, 9);
});

test("disabled verification cannot consume a credit or place an order", async (t) => {
  const { a, env } = await setup(t, true);
  // A fresh instance represents the production configuration without a provider.
  const server = application({
    path: ":memory:",
    env: { ...env, VERIFY_PROVIDER: "" },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const info = await fetch(
    "http://127.0.0.1:" + server.address().port + "/api/me",
  ).then((r) => r.json());
  assert.equal(info.ready, false);
  assert.equal(info.pay, false);
});
