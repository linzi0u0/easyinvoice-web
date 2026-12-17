// Automates: fill invoice fields -> fetch captcha -> server OCR -> fill captcha -> submit -> collect result.
async function assist() {
  const task = await chrome.runtime.sendMessage({ type: "form" });
  if (!task) return;

  const box = document.createElement("aside"),
    tip = document.createElement("p"),
    button = document.createElement("button");
  box.style.cssText =
    "position:fixed;right:16px;bottom:16px;z-index:2147483647;width:300px;padding:15px;background:white;color:#183251;border:1px solid #bdd6ff;border-radius:12px;box-shadow:0 6px 24px #0002;font:14px/1.6 sans-serif";
  button.textContent = task.fromSite ? "重新读取结果" : "回传本票结果";
  button.style.cssText =
    "padding:8px 14px;color:#fff;background:#2363ea;border:0;border-radius:8px;cursor:pointer";
  tip.textContent = task.fromSite
    ? "EasyInvoice · 正在自动填写、识别验证码并查验…"
    : "EasyInvoice · 请补全并核对票面字段，亲自完成验证码和提交。";
  box.append(tip, button);
  document.body.append(box);

  const fields = [
    [/发票代码/, task.invoiceCode],
    [/发票号码|票据号码/, task.invoiceNumber],
    [/开票日期/, task.date],
    [/金额|价税合计/, task.amount],
  ];
  const seen = new WeakSet();
  let sending = false,
    paused = false,
    busy = false,
    autoStarted = false;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function setInput(input, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
      input,
      value,
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  async function collect(manual) {
    if (sending || paused) return;
    const visible = document.body.innerText.replace(box.innerText, "");
    const text = visible.replace(/\s+/g, "");
    const matches = [
      ...text.matchAll(
        /查验结果[:：](?:该发票)?(查验一致|一致|不一致|查验不一致|发票作废|已作废|查无此票)/g,
      ),
    ];
    const numbers = visible.match(/\d+/g) || [];
    const valid =
      matches.length === 1 &&
      numbers.includes(task.invoiceNumber) &&
      !/验证码错误|验证码失效|访问过于频繁/.test(text) &&
      (!task.fromSite ||
        task.invoiceNumber.length === 20 ||
        numbers.includes(task.invoiceCode));
    if (!valid) {
      if (manual)
        tip.textContent = "未找到与本张票号匹配的明确结论，请核对查验结果。";
      return;
    }
    sending = true;
    button.disabled = true;
    const reply = await chrome.runtime
      .sendMessage({ type: "result", id: task.id, outcome: matches[0][1] })
      .catch(() => null);
    if (reply?.ok) {
      observer.disconnect();
      tip.textContent = task.fromSite
        ? "已保存到 Vizsell。"
        : "请在工作台确认。";
    } else {
      tip.textContent = "回传未完成，请回到工作台查看进度。";
      button.disabled = false;
      button.onclick = () => {
        sending = false;
        return collect(true);
      };
    }
  }

  function captchaImg() {
    return [...document.querySelectorAll("img")].find(
      (e) =>
        (e.naturalWidth === 120 && e.naturalHeight === 50) ||
        (e.src || "").includes("code."),
    );
  }

  function captchaHint() {
    const m = document.body.innerText.match(/请输入验证码[^\n]*/);
    return m ? m[0].trim() : "";
  }

  async function waitFreshCaptcha(prev) {
    for (let i = 0; i < 40; i++) {
      const img = [...document.querySelectorAll("img")].find(
        (e) =>
          (e.src || "").startsWith("data:image") &&
          e.naturalWidth === 120 &&
          e.naturalHeight === 50 &&
          e.src !== prev,
      );
      if (img) return img;
      await sleep(150);
    }
    return null;
  }

  async function solveCaptcha() {
    for (let attempt = 0; attempt < 4; attempt++) {
      const img = captchaImg();
      if (!img) return "";
      const prev = img.src;
      img.click();
      const fresh = await waitFreshCaptcha(prev);
      if (!fresh) return "";
      let b64 = fresh.src.split(",")[1] || "";
      try {
        b64 = decodeURIComponent(b64);
      } catch (e) {}
      b64 = b64.replace(/\s+/g, "");
      const ocr = await chrome.runtime
        .sendMessage({ type: "captcha-ocr", imageBase64: b64, hint: captchaHint() })
        .catch(() => null);
      if (ocr?.text && Number(ocr.conf ?? 0) >= 0.8)
        return String(ocr.text).toUpperCase().replace(/\s+/g, "");
    }
    return "";
  }

  async function submitOnce() {
    const ans = await solveCaptcha();
    if (!ans) return "skip";
    const inputs = [...document.querySelectorAll("input.t-input__inner")];
    const ci =
      inputs[4] ||
      [...document.querySelectorAll("input")].find(
        (i) =>
          /验证码/.test(
            i.closest(".t-form__item,.t-form-item,.el-form-item")?.innerText ||
              i.placeholder ||
              "",
          ),
      );
    if (!ci) return "";
    setInput(ci, ans);
    const btn = [...document.querySelectorAll("button")].find(
      (b) => b.textContent.replace(/\s+/g, "") === "查验",
    );
    if (!btn) return "";
    btn.click();
    for (let i = 0; i < 60; i++) {
      await sleep(200);
      if (tip) tip.textContent = "EasyInvoice · 已提交，等待查验结果…";
      const t = document.body.innerText.replace(/\s+/g, " ");
      if (t.includes("访问过于频繁")) {
        paused = true;
        observer.disconnect();
        void chrome.runtime.sendMessage({ type: "rate-limit", id: task.id });
        return "rate-limit";
      }
      if (t.includes("验证码错误") || t.includes("验证码失效")) return "retry";
      if (/查验结果\s*[:：]/.test(t)) return "result";
      if (t.includes("单张发票每天最多查验5次")) {
        paused = true;
        observer.disconnect();
        void chrome.runtime.sendMessage({ type: "rate-limit", id: task.id });
        return "rate-limit";
      }
    }
    return "timeout";
  }

  async function automate() {
    if (busy || sending || paused) return;
    busy = true;
    try {
      for (let round = 0; round < 5; round++) {
        if (paused || sending) return;
        const r = await submitOnce();
        if (r === "result") {
          await collect(false);
          return;
        }
        if (r === "rate-limit" || r === "timeout") return;
        if (r === "skip" || r === "retry") {
          await sleep(500);
          continue;
        }
        return;
      }
      tip.textContent =
        "EasyInvoice · 验证码未能通过，请检查验证码或稍后重试。";
    } finally {
      busy = false;
    }
  }

  function inspect() {
    if (document.body.innerText.includes("访问过于频繁")) {
      paused = true;
      observer.disconnect();
      button.disabled = true;
      tip.textContent = "队列已暂停，请稍后手动继续。";
      void chrome.runtime.sendMessage({ type: "rate-limit", id: task.id });
      return;
    }
    if (task.fromSite && /查验结果\s*[:：]/.test(document.body.innerText)) {
      void collect(false);
      if (sending) return;
    }
    for (const input of document.querySelectorAll("input")) {
      if (
        seen.has(input) ||
        input.disabled ||
        input.readOnly ||
        input.value ||
        !input.getClientRects().length
      )
        continue;
      const label = input
        .closest(".t-form__item,.t-form-item,.el-form-item")
        ?.querySelector("label,.t-form__label,.el-form-item__label")?.innerText;
      const hint = [
        label,
        input.labels?.[0]?.innerText,
        input.placeholder,
        input.getAttribute("aria-label"),
      ].join(" ");
      if (/验证码|校验码|密码/.test(hint)) continue;
      const match = fields.find(([pattern]) => pattern.test(hint));
      if (!match?.[1]) continue;
      // The portal changes the amount label after it recognizes a 20-digit number.
      if (
        match === fields[3] &&
        task.invoiceNumber.length === 20 &&
        /不含税/.test(hint)
      )
        continue;
      seen.add(input);
      setInput(input, match[1]);
    }
    if (task.fromSite && !autoStarted) {
      const values = [...document.querySelectorAll("input")].map((i) => i.value);
      if (task.invoiceNumber && values.includes(String(task.invoiceNumber))) {
        autoStarted = true;
        setTimeout(() => {
          void automate();
        }, 800);
      }
    }
  }

  const observer = new MutationObserver(inspect);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  inspect();
  button.onclick = () => collect(true);
}
void assist();
