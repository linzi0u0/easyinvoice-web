// Runs in the isolated world on the signed-in website. Cookies remain in the browser.
(() => {
  const sites = ["https://vizsell.com", "https://www.vizsell.com"];
  if (window !== window.top || !sites.includes(location.origin)) return;
  let active = null,
    busy = false;
  const notify = (kind, data = {}) =>
    window.postMessage(
      { channel: "easyinvoice-extension-v1", kind, ...data },
      location.origin,
    );
  const post = async (owner, path, body = {}) => {
    const response = await fetch("/plugin/api/workspace/" + path, {
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EasyInvoice": "1",
        "X-Owner": owner,
      },
      body: JSON.stringify(body),
    });
    if (response.status === 204) return null;
    const value = await response.json();
    if (!response.ok) throw Error(value.error || "请刷新网站并重试");
    return value;
  };
  function update(kind, more = {}) {
    if (!active) return;
    const { owner, task } = active;
    notify(kind, { owner, batchId: task.batchId, id: task.id, ...more });
  }
  async function stop(limited = false) {
    if (!active) return;
    const { owner, task } = active;
    await post(owner, "tasks/" + task.id + "/pause?limited=" + limited);
    update("paused", { limited });
    active = null;
  }
  async function start(data) {
    const { owner, batchId, items } = data;
    if (active) throw Error("请先暂停当前批次");
    if (
      !/^[a-f0-9]{64}$/.test(owner) ||
      (batchId && !/^[a-f0-9-]{36}$/.test(batchId))
    )
      return;
    const ready = await chrome.runtime.sendMessage({ type: "site-ready" });
    if (!ready?.ok) throw Error(ready?.error || "插件未就绪，请刷新网站");
    const task = batchId
      ? await post(owner, "batches/" + batchId + "/next")
      : await post(owner, "start", {
          name: "网站查验 · " + new Date().toLocaleString("zh-CN"),
          items,
        });
    if (!task) {
      notify("complete", { batchId, owner });
      return;
    }
    active = { owner, task };
    const opened = await chrome.runtime.sendMessage({
      type: "site-open",
      task,
    });
    if (!opened?.ok) throw Error("无法打开查验页，请从查验记录继续");
    update("running", { number: task.invoiceNumber });
  }
  function error(e, owner) {
    notify("error", {
      owner,
      batchId: active?.task.batchId,
      message: e?.message || "连接中断，请刷新后继续",
    });
    active = null;
  }
  window.addEventListener("message", async (event) => {
    const data = event.data;
    if (
      event.source !== window ||
      event.origin !== location.origin ||
      data?.channel !== "easyinvoice-site-v1"
    )
      return;
    if (data.kind === "ping") {
      notify("ready");
      return;
    }
    if (busy || !["start", "stop"].includes(data.kind)) return;
    busy = true;
    try {
      if (data.kind === "stop") {
        if (active && active.owner === data.owner) {
          const id = active.task.id;
          await stop();
          await chrome.runtime.sendMessage({ type: "site-stop", id });
        }
      } else await start(data);
    } catch (e) {
      error(e, data.owner);
    } finally {
      busy = false;
    }
  });
  async function receive(msg) {
    const { task, owner } = active;
    if (msg.type === "site-paused" || msg.type === "site-closed") {
      await stop(msg.type === "site-paused");
      return { ok: true };
    }
    const result = await post(owner, "tasks/" + task.id + "/record", {
      invoiceNumber: task.invoiceNumber,
      outcome: msg.outcome,
    });
    update("recorded", {
      number: task.invoiceNumber,
      code: task.invoiceCode,
      outcome: result.outcome,
    });
    const next = await post(owner, "batches/" + task.batchId + "/next");
    if (next) {
      active = { owner, task: next };
      update("running", { number: next.invoiceNumber });
    } else {
      update("complete");
      active = null;
    }
    return { ok: true, next };
  }
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (!active || sender.id !== chrome.runtime.id || sender.tab) return;
    if (msg.type === "site-ocr") {
      post(active.owner, "captcha/ocr", {
        imageBase64: msg.imageBase64 || "",
        hint: msg.hint || "",
      }).then(reply, (e) => reply({ ok: false, error: e.message }));
      return true;
    }
    if (
      msg.id !== active.task.id ||
      !["site-result", "site-paused", "site-closed"].includes(msg.type)
    )
      return;
    if (busy) {
      reply({ ok: false });
      return;
    }
    busy = true;
    const owner = active.owner;
    receive(msg)
      .then(reply, (e) => {
        error(e, owner);
        reply({ ok: false });
      })
      .finally(() => {
        busy = false;
      });
    return true;
  });
  notify("ready");
})();
