import { api, session } from "./api.js";
const official =
  "https://inv-veri.chinatax.gov.cn/fpcygzfw/national-invoice-check";
async function route(msg, sender) {
  if (!sender.tab || sender.frameId !== 0 || !(await session())) return;
  const { job } = await chrome.storage.session.get("job");
  if (sender.url === chrome.runtime.getURL("index.html")) {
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
    await chrome.tabs.update(tab.id, { url: official });
    return { ok: true };
  }
  if (
    !job ||
    sender.tab.id !== job.official ||
    !sender.url.startsWith(official)
  )
    return;
  if (msg.type === "form") return job.task;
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
  if (job && (job.official === id || job.desk === id))
    await chrome.storage.session.remove("job");
});
