import { api, extension, session, saveToken } from "./api.js";
const $ = (id) => document.getElementById(id);
let current = null,
  working = false;
function notice(message = "") {
  $("message").hidden = !message;
  $("message").textContent = message;
}
async function run(action) {
  if (working) return;
  working = true;
  notice();
  try {
    await action();
  } catch (error) {
    notice(
      error.message === "Failed to fetch"
        ? "无法连接工作台服务，请检查网络后重试。"
        : error.message,
    );
  } finally {
    working = false;
  }
}
function click(id, fn) {
  $(id).onclick = () => run(fn);
}
function element(tag, text, cls = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = cls;
  return node;
}
async function load() {
  const user = await api("me");
  $("who").textContent = user.username || user.email;
  $("quota").textContent =
    (user.quota < 0 ? "免费使用" : "总次数 " + user.quota) +
    " · 已完成 " +
    user.used +
    " 张";
  $("auth").hidden = true;
  $("desk").hidden = false;
  $("logout").hidden = false;
  await list();
}
$("login").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    const body = {
      username: $("email").value.trim(),
      password: $("password").value,
    };
    if (e.submitter.id === "register") await api("auth/register", body);
    const result = await api("auth/login", body);
    $("password").value = "";
    await saveToken(result.token);
    await load();
  });
};
click("logout", async () => {
  await saveToken("");
  location.reload();
});

$("files").onchange = () =>
  run(async () => {
    const files = Array.from($("files").files);
    $("files").value = "";
    if (files.length > 100) throw Error("每批最多 100 张");
    const errors = [];
    for (const [i, file] of files.entries()) {
      notice("正在识别 " + (i + 1) + " / " + files.length);
      try {
        if (file.size > 20 * 1024 * 1024) throw Error("文件过大");
        const data = new FormData();
        data.append("file", file);
        const { fields: f } = await api("recognize", data);
        const line = [f.invoiceCode, f.invoiceNumber, f.date, f.amount].join(
          ",",
        );
        if (!f.invoiceNumber || !f.date || !f.amount) errors.push(file.name);
        $("items").value += ($("items").value ? "\n" : "") + line;
      } catch {
        errors.push(file.name);
      }
    }
    notice(
      errors.length
        ? "请检查或手动补全：" + errors.join("、")
        : "已识别，请核对后创建批次。",
    );
  });
click("create", async () => {
  const lines = $("items")
    .value.trim()
    .split(/\r?\n/)
    .filter((s) => s.trim());
  if (!lines.length || lines.length > 100)
    throw Error("请输入 1 至 100 行发票");
  const items = lines.map((line, i) => {
    const fields = line.split(/[,，\t]/).map((s) => s.trim());
    if (fields.length === 3) fields.unshift("");
    const [invoiceCode, invoiceNumber, date, amount] = fields;
    if (
      fields.length !== 4 ||
      !/^(\d{20}|\d{8})$/.test(invoiceNumber) ||
      ((invoiceNumber.length === 8 || invoiceCode) &&
        !/^\d{10}(\d{2})?$/.test(invoiceCode)) ||
      !/^\d{8}$/.test(date) ||
      !/^-?\d{1,12}(\.\d{1,2})?$/.test(amount)
    )
      throw Error("请核对第 " + (i + 1) + " 行");
    return { invoiceCode, invoiceNumber, date, amount };
  });
  await api("batches", {
    items,
    name:
      $("batchName").value.trim() ||
      "发票批次 · " + new Date().toLocaleString("zh-CN"),
  });
  $("items").value = "";
  $("batchName").value = "";
  await list();
  notice("已添加 " + items.length + " 张发票。");
});
const names = {
  pending: "排队中",
  running: "处理中",
  done: "已记录",
  failed: "失败",
};
function action(label, handler, cls = "plain") {
  const button = element("button", label, cls);
  button.onclick = () => run(handler);
  return button;
}
async function download(id, format) {
  const blob = await api(
    (format === "xlsx" ? "excel/" : "package/") + id,
    undefined,
    true,
  );
  const a = element("a", "");
  a.href = URL.createObjectURL(blob);
  a.download = "batch-" + id + "." + format;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
let editing = null;
function edit(t) {
  editing = t;
  $("editCode").value = t.invoiceCode;
  $("editNumber").value = t.invoiceNumber;
  $("editDate").value = t.date;
  $("editAmount").value = t.amount;
  $("editError").textContent = "";
  $("editor").showModal();
}
$("cancelEdit").onclick = () => $("editor").close();
$("correction").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    try {
      await api("tasks/" + editing.id + "/correct", {
        invoiceCode: $("editCode").value.trim(),
        invoiceNumber: $("editNumber").value.trim(),
        date: $("editDate").value.trim(),
        amount: $("editAmount").value.trim(),
      });
    } catch (error) {
      $("editError").textContent = error.message;
      return;
    }
    $("editor").close();
    await list();
    notice("票面字段已更新。");
  });
};
async function list() {
  const rows = await api("batches"),
    target = $("batches");
  target.replaceChildren();
  if (!rows.length) target.append(element("p", "还没有批次，请导入发票。"));
  if (!current) {
    const active = rows.find((b) => b.running);
    $("start").textContent = active ? "继续未完成任务" : "开始处理";
    $("ticket").textContent = active
      ? "未完成批次 · " + active.name
      : "从处理列表选择批次，或按创建顺序开始。";
  }
  for (const b of rows) {
    const row = element("div", "", "batch"),
      detail = element("div", "");
    const processed = b.done + b.failed;
    row.append(
      element("b", b.name),
      element(
        "span",
        b.done +
          " 已记录 · " +
          b.failed +
          " 失败 · " +
          (b.total - processed) +
          " 剩余",
      ),
    );
    if (processed < b.total) {
      const start = action(
        b.running || processed ? "继续此批" : "开始此批",
        () => next(b.id),
        "",
      );
      start.disabled = !!current;
      row.append(start);
    }
    const view = action(
      "查看明细",
      async () => {
        if (detail.childElementCount) {
          detail.replaceChildren();
          view.textContent = "查看明细";
          return;
        }
        const { tasks } = await api("batches/" + b.id);
        for (const t of tasks) {
          const item = element("div", "", "item");
          item.append(
            element(
              "span",
              [
                t.invoiceNumber,
                t.date,
                "¥" + t.amount,
                names[t.status],
                t.outcome,
                t.detail,
                t.hasScreenshot ? "附截图" : "",
              ]
                .filter(Boolean)
                .join("　"),
            ),
          );
          if (t.status === "pending")
            item.append(action("校对", () => edit(t), "link"));
          detail.append(item);
        }
        view.textContent = "收起明细";
      },
      "link",
    );
    row.append(
      view,
      action("Excel", () => download(b.id, "xlsx")),
      action("下载 ZIP", () => download(b.id, "zip")),
    );
    const bar = element("progress", "");
    bar.max = b.total;
    bar.value = processed;
    bar.setAttribute(
      "aria-label",
      b.name + " 已处理 " + processed + " / " + b.total,
    );
    target.append(row, bar, detail);
  }
}
let screenshot = "";
function attach(png) {
  screenshot = png;
  if (png) $("preview").src = png;
  else $("preview").removeAttribute("src");
  $("evidence").hidden = !png;
  $("imageFile").value = "";
}
$("removeImage").onclick = () => attach("");
$("imageFile").onchange = () =>
  run(async () => {
    const file = $("imageFile").files[0];
    if (!file) return;
    if (file.type !== "image/png" || file.size > 2 * 1024 * 1024) {
      attach("");
      throw Error("请选择 2 MB 以内的 PNG 图片");
    }
    const id = current?.id;
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(Error("无法读取图片"));
      reader.readAsDataURL(file);
    });
    if (id && current?.id === id) attach(data);
  });
function reset(state) {
  current = null;
  attach("");
  $("state").textContent = state;
  $("ticket").textContent = "按创建顺序领取，停止后可以继续。";
  $("report").reset();
  $("report").hidden = true;
  $("stop").disabled = true;
  $("start").disabled = false;
}
async function next(batchId) {
  if (current) return;
  reset("待开始");
  const t = await api("tasks/next" + (batchId ? "?batchId=" + batchId : ""));
  if (!t) {
    reset(batchId ? "本批已处理完" : "队列为空");
    await list();
    return;
  }
  current = t;
  $("state").textContent = "待确认";
  $("start").disabled = true;
  $("stop").disabled = false;
  $("ticket").textContent = [
    t.invoiceCode,
    t.invoiceNumber,
    t.date,
    "¥" + t.amount,
  ]
    .filter(Boolean)
    .join(" · ");
  $("report").hidden = false;
  await list();
  if (extension) {
    const result = await chrome.runtime.sendMessage({ type: "open", task: t });
    if (!result?.ok) notice("请重新打开工作台或手动录入结果。");
  } else notice("本地预览仅测试任务流程，不访问外部平台。");
}
click("start", () => next());
click("refresh", load);
click("stop", async () => {
  if (!current) return;
  await api("tasks/" + current.id + "/release", {});
  if (extension) await chrome.runtime.sendMessage({ type: "stop" });
  reset("已暂停");
  await list();
});
async function report(failed) {
  if (!current) return;
  const outcome = $("outcome").value.trim() || (failed ? "未完成" : "");
  if (!outcome) throw Error("请先确认查验结果");
  const batchId = current.batchId;
  await api("tasks/" + current.id + "/result", {
    screenshotBase64: screenshot || undefined,
    outcome,
    failed,
    detail: $("detail").value,
  });
  reset("已记录");
  if (extension) await chrome.runtime.sendMessage({ type: "stop" });
  await load();
  await next(batchId);
}
$("report").onsubmit = (e) => {
  e.preventDefault();
  run(() => report(false));
};
click("failed", () => report(true));
if (extension)
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (!current || msg.id !== current.id) return;
    if (
      msg.type === "screenshot" &&
      sender.url === chrome.runtime.getURL("popup.html")
    ) {
      if (
        working ||
        !msg.png?.startsWith("data:image/png;base64,") ||
        msg.png.length > 2796226
      )
        return;
      attach(msg.png);
      notice("已添加当前查验页截图，请预览并确认。");
      reply({ ok: true });
      return;
    }
    if (msg.type === "paused") {
      reset("已限流");
      notice("官网提示访问频繁，队列已暂停，请稍后手动继续。");
    }
    if (
      msg.type === "review" &&
      sender.id === chrome.runtime.id &&
      !sender.tab
    ) {
      $("outcome").value = msg.outcome;
      notice("请核对官网结论，确认后保存并继续。");
    }
  });
if (!extension) {
  $("auth").querySelector("p").textContent =
    "单独启动 Java 时使用本地邮箱，联调时使用本地测试网站账号。";
  $("email").placeholder = "邮箱或本地用户名";
}
if (await session()) await run(load);
