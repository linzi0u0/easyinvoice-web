"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, RefreshCw } from "lucide-react";

type Batch = {
  id: string;
  name: string;
  total: number;
  done: number;
  failed: number;
  running: number;
  createdAt: string;
};
type Item = {
  id: string;
  invoiceNumber: string;
  amount: string;
  status: "done" | "failed" | "running" | "pending";
  outcome: string | null;
  hasScreenshot: boolean;
};
const states = {
  done: "已记录",
  failed: "失败",
  running: "处理中",
  pending: "排队中",
};
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "批次请求失败";
function request<T>(owner: string, path: string, body?: object): Promise<T>;
function request(
  owner: string,
  path: string,
  body: undefined,
  binary: true,
): Promise<Blob>;
async function request(
  owner: string,
  path: string,
  body?: object,
  binary = false,
): Promise<unknown> {
  const response = await fetch("/plugin/api/workspace/" + path, {
    method: body ? "POST" : "GET",
    cache: "no-store",
    redirect: "error",
    credentials: "same-origin",
    headers: {
      "X-Owner": owner,
      "X-EasyInvoice": "1",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = response.headers
    .get("content-type")
    ?.includes("application/json");
  if (
    !response.ok ||
    (binary
      ? !response.headers.get("content-type")?.startsWith("application/") ||
        json
      : !json)
  ) {
    const msg = json ? (await response.json()).error : "";
    throw Error(msg || "暂时无法访问插件服务，请稍后刷新。");
  }
  return binary ? response.blob() : response.json();
}

export async function downloadBatch(
  uid: string,
  id: string,
  kind: "excel" | "package",
) {
  const data = await request(uid, kind + "/" + id, undefined, true);
  const a = document.createElement("a");
  a.download = "batch-" + id + (kind === "excel" ? ".xlsx" : ".zip");
  a.href = URL.createObjectURL(data);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function PluginBatches({
  uid,
  resume,
}: {
  uid: string;
  resume: (id: string) => void;
}) {
  const [batches, setBatches] = useState<Batch[]>();
  const [expanded, setExpanded] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const revision = useRef(0);

  const refresh = useCallback(async () => {
    const version = ++revision.current;
    setSyncing(true);
    try {
      const data = await request<Batch[]>(uid, "batches");
      const details = expanded
        ? await request<Item[]>(uid, "batches/" + expanded)
        : [];
      if (version !== revision.current) return;
      setBatches(data);
      setItems(details);
      setError("");
    } catch (e) {
      if (version === revision.current) {
        setBatches(undefined);
        setItems([]);
        setError(errorText(e));
      }
    } finally {
      if (version === revision.current) setSyncing(false);
    }
  }, [uid, expanded]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let active = true;
    async function tick() {
      if (!document.hidden) await refresh();
      if (active) timer = setTimeout(tick, 5000);
    }
    void tick();
    return () => {
      active = false;
      revision.current++;
      clearTimeout(timer);
    };
  }, [refresh]);

  async function save(id: string, kind: "excel" | "package") {
    setBusy(true);
    try {
      await downloadBatch(uid, id, kind);
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="pluginQueue">
      {notice && <p role="status">{notice}</p>}
      <div className="queueHead">
        <h3>处理进度</h3>
        <button onClick={refresh} disabled={syncing} aria-label="刷新处理进度">
          <RefreshCw />每 5 秒更新
        </button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !batches ? (
        <p>正在读取批次…</p>
      ) : !batches.length ? (
        <p>还没有查验记录。请先上传发票并点击「开始查验」。</p>
      ) : null}
      {batches?.map((b) => {
        const processed = b.done + b.failed;
        return (
          <article key={b.id}>
            <div className="queueHead">
              <b>{b.name}</b>
              <span>
                已处理 {processed} / {b.total}
              </span>
            </div>
            <progress
              value={processed}
              max={b.total}
              aria-label={b.name + " 处理进度"}
            />
            <div className="queueHead">
              <small>
                {b.done} 已记录 · {b.failed} 失败 · {b.running} 处理中 ·{" "}
                {b.total - processed - b.running} 排队中
              </small>
              <div className="queueLinks">
                {processed < b.total && (
                  <button disabled={busy} onClick={() => resume(b.id)}>
                    继续查验
                  </button>
                )}
                <button
                  aria-expanded={expanded === b.id}
                  onClick={() => {
                    setItems([]);
                    setExpanded(expanded === b.id ? "" : b.id);
                  }}
                >
                  {expanded === b.id ? "收起" : "明细"}
                </button>
                <button disabled={busy} onClick={() => save(b.id, "excel")}>
                  <Download />
                  Excel
                </button>
                <button disabled={busy} onClick={() => save(b.id, "package")}>
                  <Download />
                  ZIP
                </button>
              </div>
            </div>
            {expanded === b.id && (
              <div className="queueItems">
                {!items.length && <p>正在读取明细…</p>}
                {items.map((t) => (
                  <div key={t.id}>
                    <span>{t.invoiceNumber}</span>
                    <span>¥{t.amount}</span>
                    <span>
                      {states[t.status]} {t.outcome}
                      {t.hasScreenshot ? " · 附截图" : ""}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </article>
        );
      })}
      <p>
        这里保存浏览器读取和本人记录的结果。ZIP 包含 Excel、JSON
        和已保存的截图。
      </p>
    </section>
  );
}
