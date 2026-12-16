import test from "node:test";
import assert from "node:assert/strict";
import { fromText, fromQR, validDate, complete } from "../app/fields.ts";

test("extract and retain leading zeros", () => {
  const f = fromText(
    "发票号码：00123456789012345678\n开票日期：2026年3月8日\n税额 50.00\n价税合计（小写）￥1,080.50",
  );
  assert.deepEqual(f, {
    number: "00123456789012345678",
    code: "",
    date: "20260308",
    amount: "1080.50",
  });
  assert.ok(complete(f));
});
test("date isn't an invoice number", () => {
  assert.equal(fromText("20261216").number, "");
  assert.equal(validDate("20260229"), false);
  assert.equal(validDate("20240229"), true);
});
test("QR data", () => {
  assert.ok(
    complete(fromQR("01,01,0012345678,00123456,11.50,20260208,123456,")),
  );
  assert.equal(fromQR("https://example.test/"), undefined);
});
test("prefer invoice total to a line amount", () => {
  assert.equal(fromText("金额 50.00\n价税合计（小写）￥53.00").amount, "53.00");
});
