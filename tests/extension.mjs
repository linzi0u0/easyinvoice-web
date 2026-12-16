import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = (name) =>
  readFileSync(new URL("../extension/" + name, import.meta.url), "utf8");

test("manifest entries are packaged, with no cookie or proxy access", () => {
  const manifest = JSON.parse(source("manifest.json"));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["storage"]);
  for (const name of [
    manifest.action.default_popup,
    manifest.options_page,
    manifest.background.service_worker,
    ...manifest.content_scripts.flatMap((s) => s.js),
  ])
    assert.ok(source(name).length);
});

async function fixture() {
  const sent = [];
  const job = {
    invoiceCode: "1234567890",
    invoiceNumber: "00000012",
    date: "20261010",
    amount: "88.20",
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
