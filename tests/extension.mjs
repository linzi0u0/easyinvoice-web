import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = (name) =>
  readFileSync(new URL("../extension/" + name, import.meta.url), "utf8");

test("manifest entries are packaged, with no cookie or proxy access", () => {
  const manifest = JSON.parse(source("manifest.json"));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["storage", "activeTab"]);
  for (const name of [
    "popup.html",
    manifest.options_page,
    manifest.background.service_worker,
    ...manifest.content_scripts.flatMap((s) => s.js),
  ])
    assert.ok(source(name).length);
});

async function fixture(overrides = {}) {
  const sent = [];
  const job = {
    invoiceCode: "1234567890",
    invoiceNumber: "00000012",
    date: "20261010",
    amount: "88.20",
    ...overrides,
  };
  class Field {
    constructor(placeholder) {
      this.placeholder = placeholder;
      this.events = [];
    }
    get value() {
      return this.text || "";
    }
    set value(text) {
      this.text = text;
    }
    getClientRects() {
      return [1];
    }
    getAttribute() {
      return "";
    }
    closest() {
      return null;
    }
    dispatchEvent(e) {
      this.events.push(e.type);
    }
  }
  const inputs = [
    "发票代码",
    "发票号码",
    "开票日期",
    "发票金额",
    "请输入验证码",
  ].map((s) => new Field(s));
  const body = { innerText: "", append() {} };
  let button, check;
  const document = {
    body,
    querySelectorAll: () => inputs,
    createElement: (name) => {
      const el = { style: {}, append() {} };
      if (name === "button") button = el;
      return el;
    },
  };
  const chrome = {
    runtime: {
      sendMessage: async (msg) => {
        if (msg.type === "form") return job;
        sent.push(msg);
        return { ok: true };
      },
    },
  };
  const MutationObserver = class {
    constructor(cb) {
      check = cb;
    }
    observe() {}
    disconnect() {}
  };
  const script = source("official.js").replace("void assist();", "assist();");
  await vm.runInNewContext(script, {
    chrome,
    document,
    MutationObserver,
    HTMLInputElement: Field,
    Event,
    setTimeout,
    clearTimeout,
  });
  return { body, check, button, sent, inputs };
}

test("invoice fields are filled, manual challenge untouched, explicit matching results only", async () => {
  const { body, button, sent, inputs } = await fixture();
  assert.deepEqual(
    inputs.map((i) => i.value),
    ["1234567890", "00000012", "20261010", "88.20", ""],
  );
  assert.deepEqual(inputs[1].events, ["input", "change"]);
  assert.deepEqual(inputs[4].events, []);
  body.innerText = "99999999 查验结果：一致";
  await button.onclick();
  assert.equal(sent.length, 0);
  body.innerText = "120000001234 查验结果：一致";
  await button.onclick();
  assert.equal(sent.length, 0);
  body.innerText = "00000012 查验结果：不一致";
  await button.onclick();
  assert.equal(sent[0].outcome, "不一致");
});

test("rate limit pauses work", async () => {
  const { body, check, sent, button } = await fixture();
  body.innerText = "您的访问过于频繁，请稍后再试";
  check();
  assert.equal(sent[0].type, "rate-limit");
  assert.equal(button.disabled, true);
});

test("all workspace and popup controls are present in their pages", () => {
  for (const [js, html] of [
    ["workspace.js", "index.html"],
    ["popup.js", "popup.html"],
  ]) {
    const ids = [...source(html).matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length);
    for (const [, id] of source(js).matchAll(/(?:\$|click)\("([^"]+)"/g))
      assert.ok(ids.includes(id), html + " lacks " + id);
  }
});

test("capture requires the matching job tab and an explicit click", async () => {
  for (const otherTab of [false, true]) {
    const els = {
      capture: { hidden: true },
      privacy: { hidden: true },
      status: {},
      open: {},
    };
    const sent = [];
    const tab = {
      id: 7,
      windowId: 3,
      url: "https://inv-veri.chinatax.gov.cn/fpcygzfw/national-invoice-check",
    };
    let captures = 0;
    const chrome = {
      storage: {
        session: {
          get: async () => ({
            token: "local",
            job: { official: 7, task: { id: "t1" } },
          }),
        },
      },
      runtime: {
        sendMessage: async (m) => {
          sent.push(m);
          return { ok: true };
        },
      },
      tabs: {
        query: async () => [tab],
        captureVisibleTab: async () => {
          ++captures;
          if (otherTab) tab.id = 8;
          return "data:image/png;base64,abc";
        },
      },
    };
    await vm.runInNewContext(
      source("popup.js").replace("void setup();", "setup();"),
      { chrome, URL, document: { getElementById: (id) => els[id] } },
    );
    assert.equal(captures, 0);
    await els.capture.onclick();
    assert.equal(captures, 1);
    assert.equal(sent.length, otherTab ? 0 : 1);
    if (!otherTab) assert.equal(sent[0].id, "t1");
  }
});

test("website mode records one exact result without editing the challenge or submitting", async () => {
  const number = "00123456789012345678";
  const { body, check, sent, inputs } = await fixture({
    fromSite: true,
    invoiceNumber: number,
    id: "fixture1",
  });
  for (const text of [
    "00123456789012345679 查验结果：一致",
    number + " 验证码错误 查验结果：一致",
    number + " 查验结果：不一致 查验结果：一致",
  ]) {
    body.innerText = text;
    check();
    assert.equal(sent.length, 0);
  }
  body.innerText = number + " 查验结果：查验一致";
  check();
  check();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].id, "fixture1");
  assert.equal(sent[0].outcome, "查验一致");
  assert.deepEqual(inputs[4].events, []);
});

test("website bridge ignores other origins, uses website session and stops at batch end", async () => {
  const pages = [],
    requests = [],
    messages = [];
  const loc = { origin: "https://vizsell.com" };
  let listener, receive;
  const window = {
    postMessage: (m) => pages.push(m),
    addEventListener: (_, fn) => (listener = fn),
  };
  window.top = window;
  const chrome = {
    runtime: {
      id: "test",
      sendMessage: async (msg) => {
        messages.push(msg);
        return { ok: true };
      },
      onMessage: { addListener: (fn) => (receive = fn) },
    },
  };
  const task = {
    id: "t1",
    batchId: "b1",
    invoiceNumber: "00000000000000000010",
    invoiceCode: "",
  };
  async function fetch(url, options) {
    requests.push(url);
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.headers["X-Owner"], "a".repeat(64));
    if (url.endsWith("/next")) return { status: 204 };
    return {
      ok: true,
      json: async () => (url.endsWith("/start") ? task : { outcome: "一致" }),
    };
  }
  vm.runInNewContext(source("site.js"), {
    window,
    chrome,
    location: loc,
    fetch,
  });
  const data = {
    channel: "easyinvoice-site-v1",
    kind: "start",
    owner: "a".repeat(64),
    items: [],
  };
  await listener({ source: window, origin: "https://example.test", data });
  assert.equal(requests.length, 0);
  await listener({ source: window, origin: loc.origin, data });
  assert.deepEqual(
    messages.map((m) => m.type),
    ["site-ready", "site-open"],
  );
  const sender = { id: "test" };
  assert.equal(
    receive({ type: "site-result", id: "wrong" }, sender, () => {}),
    undefined,
  );
  const answer = await new Promise((resolve) =>
    receive(
      { type: "site-result", id: "t1", outcome: "一致" },
      sender,
      resolve,
    ),
  );
  assert.equal(answer.ok, true);
  assert.deepEqual(
    pages.map((e) => e.kind),
    ["ready", "running", "recorded", "complete"],
  );
  assert.equal(requests.length, 3);
});
