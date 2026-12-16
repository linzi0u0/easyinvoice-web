import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Download, FolderOpen, LogOut, Share2, Trash2 } from "lucide-react";

export type Session = {
  user: { id: string; name: string; credits: number } | null;
  free: boolean;
  ready: boolean;
  pay: boolean;
};
type Entry = {
  id: string;
  name: string;
  kind: "upload" | "export";
  created: number;
  size: number;
  downloads: number;
  last: number | null;
  expires: number | null;
};
export async function api(
  route: string,
  uid = "",
  body?: unknown,
  binary = false,
) {
  const res = await fetch("/api/" + route, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "X-EasyInvoice": "1",
      "X-Owner": uid,
      ...(body instanceof File
        ? { "X-File-Name": encodeURIComponent(body.name) }
        : {}),
      "Content-Type":
        body instanceof File ? "application/octet-stream" : "application/json",
    },
    body: body instanceof File ? body : JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    throw new Error(detail.error || "请求未完成，请稍后重试");
  }
  return binary ? res.blob() : res.json();
}
export async function retrieve(id: string, name: string, uid: string) {
  const blob = uid
    ? await api("download", uid, { id }, true)
    : await api("shared", "", { key: id }, true);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function Account({
  session,
  refresh,
  close,
  logout,
}: {
  session: Session;
  refresh: () => Promise<void>;
  close: () => void;
  logout: () => void;
}) {
  const [signup, setSignup] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [tab, setTab] = useState<"upload" | "export" | "payment">("upload");
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [invoice, setInvoice] = useState<{ id: string; qr: string } | null>(
    null,
  );
  const uid = session.user?.id || "";
  const history = async () => {
    const data = await api("history", uid);
    setEntries(data.files);
  };
  useEffect(() => {
    if (!uid) return;
    api("history", uid)
      .then((data) => setEntries(data.files))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [uid]);
  useEffect(() => {
    if (!invoice) return;
    const timer = setInterval(async () => {
      try {
        const r = await api("xorpay/status?id=" + invoice.id, uid);
        if (r.paid) {
          setInvoice(null);
          setError("已到账 10 次");
          await refresh();
        }
      } catch {
        setError("未能查询支付进度");
      }
    }, 3000);
    const timeout = setTimeout(() => {
      clearInterval(timer);
      setInvoice(null);
      setError("请刷新账户查询到账情况");
    }, 600000);
    return () => {
      clearInterval(timer);
      clearTimeout(timeout);
    };
  }, [invoice, uid]);
  async function act(fn: () => Promise<void>) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }
  if (!session.user)
    return (
      <form
        className="signin"
        onSubmit={(e) => {
          e.preventDefault();
          const fields = Object.fromEntries(new FormData(e.currentTarget));
          void act(async () => {
            await api(signup ? "register" : "login", "", fields);
            await refresh();
            close();
          });
        }}
      >
        <p>登录后，新导入的发票和导出的明细会保存到个人空间。</p>
        <label htmlFor="username">用户名</label>
        <input
          id="username"
          name="username"
          placeholder="3–32 位中英文、数字或下划线"
          autoComplete="username"
          minLength={3}
          maxLength={32}
          required
        />
        <label htmlFor="password">密码</label>
        <input
          type="password"
          id="password"
          name="password"
          placeholder="至少 10 位"
          minLength={10}
          maxLength={128}
          autoComplete={signup ? "new-password" : "current-password"}
          required
        />
        {error && <p role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>
          {signup ? "注册并登录" : "登录"}
        </button>
        <button
          type="button"
          className="switch"
          onClick={() => {
            setSignup(!signup);
            setError("");
          }}
        >
          {signup ? "已有账号，去登录" : "没有账号？免费注册"}
        </button>
      </form>
    );
  const filtered = entries.filter((item) => item.kind === tab);
  return (
    <div className="account">
      <div className="identity">
        <b>{session.user.name}</b>
        <button
          disabled={busy}
          onClick={() =>
            act(async () => {
              await api("logout", uid, {});
              logout();
            })
          }
        >
          <LogOut />
          退出登录
        </button>
      </div>
      <div className="filters">
        {(["upload", "export", "payment"] as const).map((key, i) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => {
              setTab(key);
              setLink("");
              setError("");
            }}
          >
            {["我的上传", "下载记录", "查验次数"][i]}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {tab === "payment" ? (
        <section className="prices">
          <span>
            {session.free
              ? "当前免费 · 不扣次数"
              : "剩余 " + session.user.credits + " 次"}
          </span>
          <h2>¥1 / 10 次</h2>
          <p>
            {session.free
              ? "免费期间无需购买。"
              : "获得明确的核验结果后扣次。手动记录免费。"}
          </p>
          {session.pay && !invoice && (
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                act(async () => setInvoice(await api("xorpay/create", uid, {})))
              }
            >
              微信支付 ¥1
            </button>
          )}
          {invoice && (
            <>
              <QRCodeSVG value={invoice.qr} size={180} />
              <p>请使用微信扫码支付，到账后自动更新</p>
            </>
          )}
        </section>
      ) : (
        <>
          {link && (
            <div className="share">
              <p>持链接者可在 24 小时内下载明细，请仅发送给可信收件人。</p>
              <input
                aria-label="分享链接"
                readOnly
                value={link}
                onFocus={(e) => e.target.select()}
              />
              <button
                onClick={() =>
                  act(async () => {
                    await navigator.clipboard.writeText(link);
                    setError("已复制链接");
                  })
                }
              >
                复制链接
              </button>
            </div>
          )}
          {loading ? (
            <p>读取中…</p>
          ) : !filtered.length ? (
            <div className="empty">
              <FolderOpen />
              <p>{tab === "upload" ? "暂无保存的发票" : "暂无导出包"}</p>
            </div>
          ) : (
            filtered.map((item) => {
              const shared = (item.expires || 0) > Date.now();
              return (
                <div className="entry" key={item.id}>
                  <div>
                    <b>{item.name}</b>
                    <p>
                      {new Date(item.created).toLocaleString("zh-CN")} ·{" "}
                      {Math.ceil(item.size / 1024)} KB · 已下载 {item.downloads}{" "}
                      次
                    </p>
                    {item.last && (
                      <p>
                        最近下载 {new Date(item.last).toLocaleString("zh-CN")}
                      </p>
                    )}
                  </div>
                  <div className="actions">
                    <button
                      disabled={busy}
                      onClick={() =>
                        act(async () => {
                          await retrieve(item.id, item.name, uid);
                          await history();
                        })
                      }
                    >
                      <Download />
                      下载
                    </button>
                    {tab === "export" && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          act(async () => {
                            const { key } = await api("share", uid, {
                              id: item.id,
                              revoke: shared,
                            });
                            setLink(
                              key ? location.origin + "/#share=" + key : "",
                            );
                            await history();
                          })
                        }
                      >
                        <Share2 />
                        {shared ? "撤销分享" : "分享"}
                      </button>
                    )}
                    <button
                      disabled={busy}
                      aria-label={"删除" + item.name}
                      onClick={() => {
                        if (confirm("永久删除这份云端文件并撤销关联分享？"))
                          void act(async () => {
                            await api("delete", uid, { id: item.id });
                            setLink("");
                            await history();
                          });
                      }}
                    >
                      <Trash2 />
                    </button>
                  </div>
                </div>
              );
            })
          )}
          <p>
            仅本人可见。导出包可单独分享，有效期 24 小时。个人空间最多 500
            份，共 500 MB。
          </p>
        </>
      )}
    </div>
  );
}
