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
        ? "无法连接本地服务，请先启动 Spring Boot。"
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
  $("who").textContent = user.email;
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
      email: $("email").value.trim(),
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
click("buy", async () => {
  const order = await api("billing/order", { plan: "ten" });
  notice("已创建模拟订单 " + order.orderId + "。当前免费，不会发起真实付款。");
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
    name: "发票批次 · " + new Date().toLocaleString("zh-CN"),
  });
  $("items").value = "";
  await list();
  notice("已添加 " + items.length + " 张发票。");
});
const names = {
  pending: "排队中",
  running: "处理中",
  done: "已记录",
  failed: "失败",
};
async function list() {
  const rows = await api("batches"),
    target = $("batches");
  target.replaceChildren();
  if (!rows.length) target.append(element("p", "还没有批次，请导入发票。"));
  for (const b of rows) {
    const row = element("div", "", "batch"),
      detail = element("div", "");
    const view = element("button", "查看明细", "link"),
      zip = element("button", "下载 ZIP", "plain");
    row.append(
      element("b", b.name),
      element(
        "span",
        b.done + " / " + b.total + " 已完成 · " + b.failed + " 失败",
      ),
      view,
      zip,
    );
    view.onclick = () =>
      run(async () => {
        if (detail.childElementCount) {
          detail.replaceChildren();
          return;
        }
        const { tasks } = await api("batches/" + b.id);
        for (const t of tasks)
          detail.append(
            element(
              "div",
              [
                t.invoiceNumber,
                t.date,
                "¥" + t.amount,
                names[t.status],
                t.outcome,
                t.detail,
              ]
                .filter(Boolean)
                .join("　"),
              "item",
            ),
          );
      });
    zip.onclick = () =>
      run(async () => {
        const blob = await api("package/" + b.id, undefined, true);
        const a = element("a", "");
        a.href = URL.createObjectURL(blob);
        a.download = "batch-" + b.id + ".zip";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      });
    target.append(row, detail);
  }
}
function reset(state) {
  current = null;
  $("state").textContent = state;
  $("ticket").textContent = "按创建顺序领取，停止后可以继续。";
  $("report").reset();
  $("report").hidden = true;
  $("stop").disabled = true;
  $("start").disabled = false;
}
async function next() {
  reset("待开始");
  const t = await api("tasks/next");
  if (!t) {
    reset("队列为空");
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
click("start", next);
click("refresh", load);
click("stop", async () => {
  if (extension) await chrome.runtime.sendMessage({ type: "stop" });
  reset("已暂停");
});
async function report(failed) {
  if (!current) return;
  const outcome = $("outcome").value.trim() || (failed ? "未完成" : "");
  if (!outcome) throw Error("请先确认查验结果");
  await api("tasks/" + current.id + "/result", {
    outcome,
    failed,
    detail: $("detail").value,
  });
  reset("已记录");
  if (extension) await chrome.runtime.sendMessage({ type: "stop" });
  await load();
  await next();
}
$("report").onsubmit = (e) => {
  e.preventDefault();
  run(() => report(false));
};
click("failed", () => report(true));
if (extension)
  chrome.runtime.onMessage.addListener((msg) => {
    if (!current || msg.id !== current.id) return;
    if (msg.type === "paused") {
      reset("已限流");
      notice("官网提示访问频繁，队列已暂停，请稍后手动继续。");
    }
    if (msg.type === "review") {
      $("outcome").value = msg.outcome;
      notice("请核对官网结论，确认后保存并继续。");
    }
  });
if (await session()) await run(load);
