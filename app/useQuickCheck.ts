import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { Row } from "./batch";
import { downloadBatch } from "./PluginBatches";

function tell(kind: string, data: object = {}) {
  window.postMessage(
    { channel: "easyinvoice-site-v1", kind, ...data },
    location.origin,
  );
}
export function useQuickCheck(
  owner: string,
  setRows: Dispatch<SetStateAction<Row[]>>,
  install: () => void,
) {
  const [phase, setPhase] = useState<
    "idle" | "starting" | "running" | "paused" | "complete" | "error"
  >("idle");
  const [batch, setBatch] = useState("");
  const [message, setMessage] = useState("");
  const waiting = useRef(false);
  const detected = useRef(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    function receive(event: MessageEvent) {
      if (
        event.source !== window ||
        event.origin !== location.origin ||
        event.data?.channel !== "easyinvoice-extension-v1"
      )
        return;
      const data = event.data;
      if (data.kind === "ready") {
        detected.current = true;
        setReady(true);
        return;
      }
      if (!owner || data.owner !== owner || !waiting.current) return;
      if (data.batchId && !/^[a-f0-9-]{36}$/.test(data.batchId)) return;
      clearTimeout(timeout.current);
      if (data.batchId) setBatch(data.batchId);
      switch (data.kind) {
        case "running":
          setPhase("running");
          setMessage(
            "正在查验尾号 " +
              data.number.slice(-4) +
              " 的发票，请在税务官网核对信息、填写验证码并提交。",
          );
          break;
        case "recorded":
          setRows((old) =>
            old.map((r) =>
              r.number === data.number &&
              (r.code || "") === (data.code || "") &&
              !r.result
                ? {
                    ...r,
                    result: ["查验一致", "一致"].includes(data.outcome)
                      ? "查验一致"
                      : "查验异常",
                    source: "官网页面",
                    error: undefined,
                  }
                : r,
            ),
          );
          break;
        case "paused":
          waiting.current = false;
          setPhase("paused");
          setMessage(
            data.limited
              ? "官网提示访问频繁，已暂停。请稍后继续。"
              : "进度已保留，点击继续查验即可。",
          );
          break;
        case "error":
          waiting.current = false;
          setPhase("error");
          setMessage(data.message || "请从查验记录继续。");
          break;
        case "complete":
          waiting.current = false;
          setPhase("complete");
          setMessage("结果已保存，正在准备 ZIP。");
          void downloadBatch(owner, data.batchId, "package")
            .then(() => {
              setMessage("本批已完成，已发起 ZIP 下载。可从查验记录再次下载。");
            })
            .catch(() =>
              setMessage("结果已保存，下载未完成，请从查验记录重新下载。"),
            );
      }
    }
    window.addEventListener("message", receive);
    tell("ping");
    return () => {
      window.removeEventListener("message", receive);
      clearTimeout(timeout.current);
    };
  }, [owner, setRows]);
  function reset() {
    waiting.current = false;
    clearTimeout(timeout.current);
    setBatch("");
    setPhase("idle");
    setMessage("");
  }
  function begin(rows: Row[], id?: string) {
    if (waiting.current) return;
    if (!detected.current) {
      tell("ping");
      install();
      return;
    }
    waiting.current = true;
    setPhase("starting");
    setBatch(id || "");
    setMessage("正在打开税务官网…");
    timeout.current = setTimeout(() => {
      waiting.current = false;
      setPhase("error");
      setMessage("插件未响应，请刷新页面并查看查验记录。");
    }, 15000);
    tell("start", {
      owner,
      batchId: id,
      items: id
        ? undefined
        : rows.map((r) => ({
            invoiceNumber: r.number,
            invoiceCode: r.code,
            date: r.date,
            amount: r.amount,
          })),
    });
  }
  return {
    phase,
    batch,
    message,
    ready,
    active: phase === "starting" || phase === "running",
    begin,
    reset,
    pause: () => tell("stop", { owner }),
  };
}
