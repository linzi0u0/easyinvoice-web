document.querySelector("#open").onclick = () =>
  chrome.runtime.openOptionsPage();
chrome.storage.session.get("token").then(({ token }) => {
  document.querySelector("#status").textContent = token
    ? "已登录 · 查看处理列表"
    : "请在工作台登录或注册";
});
