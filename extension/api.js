export const extension = location.protocol === "chrome-extension:";
export const root = extension ? "https://vizsell.com/plugin" : "";
export async function session() {
  return extension
    ? (await chrome.storage.session.get("token")).token
    : sessionStorage.token;
}
export async function saveToken(token) {
  if (extension) {
    await chrome.storage.session.clear();
    if (token) await chrome.storage.session.set({ token });
  } else if (token) sessionStorage.token = token;
  else sessionStorage.removeItem("token");
}
export async function api(path, body, zip = false) {
  const token = await session();
  const multipart = body instanceof FormData;
  const response = await fetch(root + "/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(multipart ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: multipart ? body : JSON.stringify(body),
    redirect: "error",
    cache: "no-store",
  });
  if (response.status === 204) return null;
  if (!response.ok) {
    if (response.status === 401 && token) {
      await saveToken("");
      if (typeof document !== "undefined") location.reload();
    }
    const data = await response.json().catch(() => ({}));
    throw new Error(
      data.error ||
        {
          400: "请核对输入字段",
          401: "请检查账号密码",
          409: "任务状态已改变",
          429: "操作已暂停，请稍后继续",
        }[response.status] ||
        "请求未完成",
    );
  }
  return zip ? response.blob() : response.json();
}
