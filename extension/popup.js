document.querySelector("#open").onclick = () =>
  chrome.runtime.openOptionsPage();
chrome.storage.session.get("token").then(({ token }) => {
  document.querySelector("#status").textContent = token
    ? "已登录 · 查看处理列表"
    : "使用 vizsell.com 账号登录";
});
