import { api, session } from "./api.js";
const official =
  "https://inv-veri.chinatax.gov.cn/fpcygzfw/national-invoice-check";
const sites = ["https://vizsell.com", "https://www.vizsell.com"];
chrome.action.onClicked.addListener(async () => {
  const { job } = await chrome.storage.session.get("job");
  if (job?.site) {
    await chrome.tabs.update(job.desk, { active: true });
    return;
  }
  await chrome.tabs.create({ url: "https://vizsell.com/" });
});
async function sendSite(job, type, outcome) {
  return chrome.tabs.sendMessage(
    job.desk,
    { type, id: job.task.id, outcome },
    { frameId: 0 },
  );
}
async function webJob(msg, sender, job) {
  const desk = sender.tab.id;
  if (msg.type === "site-stop") {
    if (job?.site && job.desk === desk && job.task.id === msg.id)
      await chrome.storage.session.remove("job");
    return { ok: true };
  }
  if (job && (!job.site || job.desk !== desk))
    return { ok: false, error: "已有查验任务，请回到原页面继续或暂停" };
  if (msg.type === "site-ready") return { ok: true };
  if (msg.type !== "site-open" || !msg.task) return;
  if (job && job.site && job.desk === desk)
    await chrome.tabs.remove(job.official).catch(() => {});
  const tab = await chrome.tabs.create({ url: "about:blank" });
  await chrome.storage.session.set({
    job: { site: true, desk, official: tab.id, task: msg.task },
  });
  await chrome.tabs.update(tab.id, { url: official });
  return { ok: true };
}
async function websiteResult(msg, job) {
  if (msg.id !== job.task.id) return;
  if (
    msg.type !== "rate-limit" &&
    (msg.type !== "result" || typeof msg.outcome !== "string")
  )
    return;
  const answer = await sendSite(
    job,
    msg.type === "rate-limit" ? "site-paused" : "site-result",
    msg.outcome,
  );
  if (!answer?.ok) return { ok: false };
  const latest = (await chrome.storage.session.get("job")).job;
  if (latest?.task.id !== job.task.id || latest.official !== job.official)
    return;
  if (answer.next) {
    if (
      answer.next.batchId !== job.task.batchId ||
      answer.next.status !== "running"
    )
      return;
    await chrome.storage.session.set({ job: { ...job, task: answer.next } });
    await chrome.tabs.update(job.official, { url: official, active: true });
  } else {
    await chrome.storage.session.remove("job");
    await chrome.tabs.update(job.desk, { active: true });
  }
  return { ok: true };
}
async function route(msg, sender) {
  if (!sender.tab || sender.frameId !== 0) return;
  const { job } = await chrome.storage.session.get("job");
  if (sites.includes(new URL(sender.url).origin))
    return webJob(msg, sender, job);
  if (sender.url === chrome.runtime.getURL("index.html")) {
    if (!(await session()) || job?.site) return;
    if (msg.type === "stop") {
      await chrome.storage.session.remove("job");
      return { ok: true };
    }
    if (msg.type !== "open") return;
    const task = await api("tasks/" + msg.task.id);
    if (task.status !== "running") return;
    const tab = await chrome.tabs.create({ url: "about:blank" });
    await chrome.storage.session.set({
      job: { task, desk: sender.tab.id, official: tab.id },
    });
    await chrome.action.setPopup({ tabId: tab.id, popup: "popup.html" });
    await chrome.tabs.update(tab.id, { url: official });
    return { ok: true };
  }
  if (
    !job ||
    sender.tab.id !== job.official ||
    new URL(sender.url).origin + new URL(sender.url).pathname !== official
  )
    return;
  if (msg.type === "form") return { ...job.task, fromSite: !!job.site };
  if (msg.type === "captcha-ocr") {
    const body = {
      imageBase64: msg.imageBase64 || "",
      hint: msg.hint || "",
    };
    if (await session()) {
      try {
        return await api("captcha/ocr", body);
      } catch (e) {
        return { ok: false, error: e.message };
      }
    }
    if (job.site) {
      try {
        const r = await chrome.tabs.sendMessage(job.desk, {
          type: "site-ocr",
          ...body,
        });
        if (r) return r;
      } catch (e) {}
    }
    return { ok: false, error: "未登录" };
  }
  if (job.site) return websiteResult(msg, job);
  if (!(await session())) return;
  if (msg.type === "rate-limit") {
    await chrome.storage.session.remove("job");
    try {
      await api("events/rate-limit", { phase: "submit" });
    } finally {
      await chrome.runtime.sendMessage({ type: "paused", id: job.task.id });
    }
  } else if (msg.type === "result" && typeof msg.outcome === "string") {
    await chrome.runtime.sendMessage({
      type: "review",
      id: job.task.id,
      outcome: msg.outcome.slice(0, 120),
    });
  } else return;
  await chrome.tabs.update(job.desk, { active: true });
  return { ok: true };
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (["screenshot", "paused", "review"].includes(msg.type)) return;
  route(msg, sender).then(
    (v) => reply(v ?? null),
    () => reply(null),
  );
  return true;
});
chrome.tabs.onRemoved.addListener(async (id) => {
  const { job } = await chrome.storage.session.get("job");
  if (job && (job.official === id || job.desk === id)) {
    await chrome.storage.session.remove("job");
    if (job.site && job.official === id)
      await sendSite(job, "site-closed").catch(() => {});
  }
});
