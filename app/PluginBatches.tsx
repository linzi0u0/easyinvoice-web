"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, RefreshCw, ListChecks } from "lucide-react";
import type { Row } from "./batch";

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

export function PluginBatches({ uid, rows }: { uid: string; rows: Row[] }) {
  const [batches, setBatches] = useState<Batch[]>();
  const [expanded, setExpanded] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [created, setCreated] = useState(false);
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

  async function create() {
    if (!rows.length || busy || created) return;
    setBusy(true);
    try {
      await request(uid, "batches", {
        name: "网站导入 · " + new Date().toLocaleString("zh-CN"),
        items: rows.map((r) => ({
          invoiceCode: r.code,
          invoiceNumber: r.number,
          date: r.date,
          amount: r.amount,
        })),
      });
      setCreated(true);
      setNotice(
        "已创建批次。请到插件工作台点击「刷新」，选择对应批次开始处理。",
      );
      await refresh();
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function save(id: string, kind: "excel" | "package") {
    setBusy(true);
    try {
      const data = await request(uid, kind + "/" + id, undefined, true);
      const a = document.createElement("a");
      a.download = "batch-" + id + (kind === "excel" ? ".xlsx" : ".zip");
      a.href = URL.createObjectURL(data);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="pluginQueue">
      <div className="queueIntro">
        <div>
          <h3>插件辅助查验</h3>
          <p>
            将已校对的票号、代码、日期和金额同步到插件。请在官网逐张完成验证码和提交。
          </p>
        </div>
        <button
          className="btn primary"
          disabled={!rows.length || busy || created || !batches}
          onClick={create}
        >
          <ListChecks />
          {created ? "已建批" : "创建批次 · " + rows.length + " 份"}
        </button>
      </div>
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
        <p>暂无批次。可从这里创建，也可在插件里导入发票。</p>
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
        此处展示本人在插件中确认的记录。ZIP 包含 Excel、JSON 和已保存的截图。
      </p>
    </section>
  );
}
