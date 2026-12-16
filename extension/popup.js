const $ = (id) => document.getElementById(id);
$("open").onclick = () => chrome.runtime.openOptionsPage();

async function officialTab() {
  const { job } = await chrome.storage.session.get("job");
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!job || tab?.id !== job.official || !tab.url || tab.pendingUrl) return;
  const url = new URL(tab.url);
  if (
    url.origin !== "https://inv-veri.chinatax.gov.cn" ||
    url.pathname !== "/fpcygzfw/national-invoice-check"
  )
    return;
  return { tab, id: job.task.id };
}

async function setup() {
  const { token } = await chrome.storage.session.get("token");
  $("status").textContent = token
    ? "已登录 · 查看处理列表"
    : "使用 vizsell.com 账号登录";
  const active = token && (await officialTab());
  if (!active) return;
  $("capture").hidden = $("privacy").hidden = false;
  $("capture").onclick = async () => {
    $("capture").disabled = true;
    try {
      if ((await officialTab())?.id !== active.id) throw Error();
      const png = await chrome.tabs.captureVisibleTab(active.tab.windowId, {
        format: "png",
      });
      const check = await officialTab();
      if (check?.id !== active.id || check.tab.url !== active.tab.url)
        throw Error();
      if (png.length > 2796226) {
        $("status").textContent = "图片超过 2 MB，请在工作台选择裁剪后的 PNG。";
        return;
      }
      const reply = await chrome.runtime.sendMessage({
        type: "screenshot",
        id: active.id,
        png,
      });
      if (!reply?.ok) throw Error();
      $("status").textContent = "截图已放入工作台，请回传结论后核对保存。";
    } catch {
      $("status").textContent =
        "请确认查验页和工作台仍为同一任务，或手动附图。";
    } finally {
      $("capture").disabled = false;
    }
  };
}
void setup();
