const fs = await import("node:fs/promises");
const path = await import("node:path");
const { execFileSync } = await import("node:child_process");

const ROOT = process.cwd();
const URL = "https://inv-veri.chinatax.gov.cn/fpcygzfw/national-invoice-check";

const input = JSON.parse(await fs.readFile(path.join(ROOT, ".data", "verify_input.json"), "utf8"));
const t = await taskSpace("verify-" + Date.now());
const page = t.page("p1");

let result = { ok: false, message: "no result" };

try {
  await page.goto(URL, { timeout: 90000 });
  await page.waitForTimeout(4000);
  if (input.clearCookies) {
    try { await page.cdp("Network.clearBrowserCookies"); } catch (e) { }
    await page.waitForTimeout(400);
  }

  const f = input.fields || {};
  const s = (x) => String(x ?? "").replace(/\s+/g, "");
  if (f.invoiceCode) await page.fill("input.t-input__inner >> nth=0", s(f.invoiceCode));
  await page.fill("input.t-input__inner >> nth=1", s(f.invoiceNumber));
  await page.fill("input.t-input__inner >> nth=2", s(f.date));
  await page.fill("input.t-input__inner >> nth=3", s(f.amount));
  await page.waitForTimeout(500);

  // request captcha image
  const pre = await page.evaluate(() => {
    const img = [...document.querySelectorAll("img")].find((e) => (e.naturalWidth === 120 && e.naturalHeight === 50) || (e.src || "").includes("code."));
    if (!img) return null;
    const r = img.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  if (pre) await page.mouse.click(pre.x, pre.y, { label: "request captcha" });
  await page.waitForTimeout(1500);

  const cap = await page.evaluate(() => {
    const hint = (document.body.innerText.match(/请输入验证码[^\n]*/) || [""])[0].split("点击图片")[0].trim();
    const img = [...document.querySelectorAll("img")].find((e) => (e.src || "").startsWith("data:image") && e.naturalWidth === 120 && e.naturalHeight === 50);
    return { hint, src: img ? img.src : null };
  });
  if (!cap.src) throw new Error("captcha img not found");
  let b64 = cap.src.split(",")[1];
  try { b64 = decodeURIComponent(b64); } catch (e) { }
  const capPath = path.join(ROOT, ".data", "captcha.png");
  await fs.writeFile(capPath, Buffer.from(b64.replace(/\s+/g, ""), "base64"));

  const ocrOut = execFileSync("python", [path.join(ROOT, "python", "captcha_ocr.py"), capPath, cap.hint], { encoding: "utf8" });
  const ocr = JSON.parse(ocrOut.trim().split("\n").pop());
  const conf = ocr.conf == null ? 0 : Number(ocr.conf);
  const ans = String(ocr.text || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!ans || conf < 0.80) {
    result = { ok: false, message: "skipped low confidence", hint: cap.hint, ocr, conf };
  } else {
    await page.fill("input.t-input__inner >> nth=4", ans);
    await page.click("loc=role:button[name='查 验']", { label: "submit invoice query" });
    await page.waitForTimeout(2500);
    const st = await page.evaluate(() => document.body.innerText.replace(/\s+/g, " "));
    let outcome;
    if (st.includes("访问过于频繁")) outcome = "rate-limited";
    else if (st.includes("验证码错误")) outcome = "captcha-error";
    else if (st.includes("验证码失效")) outcome = "captcha-expired";
    else {
      const m = st.match(/查验结果：\S+/);
      outcome = m ? m[0] : "captcha-ok";
    }
    let detail = "";
    if (st.includes("发票详情")) detail = st.slice(st.indexOf("发票详情")).slice(0, 800);
    let screenshot = "";
    try {
      const rdir = path.join(ROOT, ".data", "results");
      await fs.mkdir(rdir, { recursive: true });
      const fn = (s(f.invoiceNumber) || "invoice") + "-" + Date.now() + ".png";
      await page.screenshot({ path: path.join(rdir, fn) });
      screenshot = fn;
    } catch (e) { }
    result = { ok: true, outcome, hint: cap.hint, ocr, conf, answer: ans, detail, screenshot };
  }
} catch (e) {
  result = { ok: false, message: String(e) };
}
console.log("VERIFY_RESULT " + JSON.stringify(result));
