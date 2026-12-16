"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleHelp,
  Copy,
  Download,
  FileImage,
  FileText,
  FolderOpen,
  LoaderCircle,
  LockKeyhole,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { blank, validDate } from "./fields";
import {
  download,
  droppedFiles,
  money,
  showDate,
  status,
  type Row,
} from "./batch";
import { Tray, UploadArt, Wave } from "./art";
import { read, stopOCR } from "./read";

const official =
  "https://inv-veri.chinatax.gov.cn/fpcygzfw/national-invoice-check";
const filters = ["全部", "待补全", "待查验", "已记录"];
const results = ["", "查验一致", "查验异常"] as const;

function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? "wide" : ""}
      onCancel={close}
    >
      <div className="dialogHead">
        <h2>{title}</h2>
        <button aria-label="关闭" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}

function Editor({
  row,
  close,
  save,
  hasNext,
}: {
  row: Row;
  close: () => void;
  save: (r: Row, next: boolean) => void;
  hasNext: boolean;
}) {
  const [draft, setDraft] = useState(row);
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");
  async function copy(k: keyof typeof blank) {
    try {
      await navigator.clipboard.writeText(draft[k]);
      setCopied(k);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      setError("无法访问剪贴板，请选中字段后手动复制。");
    }
  }
  return (
    <Modal title="校对与查验" close={close} wide>
      <div className="edit">
        <div className="preview">
          {row.preview ? (
            <a href={row.preview} download={row.file.name + ".jpg"}>
              <img src={row.preview} alt="票面预览，点击下载预览图" />
            </a>
          ) : (
            <FileText size={54} />
          )}
          <p>{row.file.name}</p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.date && !validDate(draft.date))
              return setError("开票日期无效，请输入 8 位年月日。");
            const submitter = (e.nativeEvent as SubmitEvent).submitter;
            save(
              { ...draft, error: undefined },
              submitter?.getAttribute("value") === "next",
            );
          }}
        >
          <p>{row.error || "核对票面信息后，逐项复制到查验平台。"}</p>
          {(
            [
              ["number", "发票号码", "8 或 20 位数字", "[0-9]{8}|[0-9]{20}"],
              ["code", "发票代码", "数电票可留空", "[0-9]{10}|[0-9]{12}"],
              ["date", "开票日期", "如 20261216", "[0-9]{8}"],
              [
                "amount",
                "金额（元）",
                "以平台要求为准",
                "-?[0-9]{1,12}([.][0-9]{1,2})?",
              ],
            ] as const
          ).map(([k, label, placeholder, pattern]) => (
            <div key={k}>
              <label htmlFor={k}>{label}</label>
              <div className="field">
                <input
                  id={k}
                  value={draft[k]}
                  placeholder={placeholder}
                  pattern={pattern}
                  title={placeholder}
                  inputMode={k === "amount" ? "decimal" : "numeric"}
                  onChange={(e) => {
                    setError("");
                    setDraft({
                      ...draft,
                      [k]: e.target.value.trim(),
                      result: "",
                    });
                  }}
                />
                <button
                  type="button"
                  aria-label={"复制" + label}
                  disabled={!draft[k]}
                  onClick={() => copy(k)}
                >
                  {copied === k ? <Check /> : <Copy />}
                </button>
              </div>
            </div>
          ))}
          <a
            className="btn link"
            href={official}
            target="_blank"
            rel="noreferrer"
          >
            前往全国增值税发票查验平台 <ArrowUpRight />
          </a>
          <label htmlFor="result">手动记录官网结果</label>
          <select
            id="result"
            value={draft.result}
            onChange={(e) =>
              setDraft({ ...draft, result: e.target.value as Row["result"] })
            }
          >
            {results.map((r) => (
              <option key={r} value={r}>
                {r || "尚未查验"}
              </option>
            ))}
          </select>
          {error && <p role="alert">{error}</p>}
          <div className="actions save">
            <button className={hasNext ? "btn" : "btn primary"}>
              保存信息
            </button>
            {hasNext && (
              <button className="btn primary" value="next">
                保存并下一张
              </button>
            )}
          </div>
        </form>
      </div>
    </Modal>
  );
}

export default function Home() {
  const [rows, setRows] = useState<Row[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("全部");
  const [notice, setNotice] = useState("");
  const [drag, setDrag] = useState(false);
  const [modal, setModal] = useState<"help" | "clear" | Row | null>(null);
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const lock = useRef(false);
  const busy = rows.filter((r) => r.busy).length;
  const recorded = rows.filter((r) => r.result).length;
  const total =
    rows.reduce((sum, r) => sum + Math.round(Number(r.amount) * 100), 0) / 100;
  const counts = new Map<string, number>();
  for (const r of rows)
    if (r.number) counts.set(r.number, (counts.get(r.number) || 0) + 1);
  const shown = rows.filter(
    (r) =>
      (filter === "全部" ||
        (filter === "已记录" ? r.result : status(r) === filter)) &&
      (r.file.name + " " + r.number + " " + r.code)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  function patch(id: number, changes: Partial<Row>) {
    setRows((old) => old.map((r) => (r.id === id ? { ...r, ...changes } : r)));
  }
  useEffect(() => {
    if (!rows.length) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [rows.length]);

  async function ingest(list: File[]) {
    if (lock.current || !list.length) return;
    const batch: Row[] = [];
    const key = (f: File) => [f.name, f.lastModified, f.size].join("/");
    const seen = new Set(rows.map((r) => key(r.file)));
    for (const file of list) {
      if (
        !/\.(pdf|jpe?g|png|webp)$/i.test(file.name) ||
        file.size > 20 * 1024 * 1024 ||
        !file.size ||
        seen.has(key(file)) ||
        rows.length + batch.length >= 100
      )
        continue;
      seen.add(key(file));
      batch.push({
        ...blank,
        id: nextId.current++,
        file,
        busy: "排队中",
        result: "",
      });
    }
    const skipped = list.length - batch.length;
    setNotice(
      skipped
        ? "已跳过 " +
            skipped +
            " 个文件，请检查格式、大小、重复文件或批次上限（100 份）。"
        : "",
    );
    if (!batch.length) return;
    lock.current = true;
    setQuery("");
    setFilter("全部");
    setRows((old) => [...old, ...batch]);
    try {
      for (const r of batch) {
        patch(r.id, { busy: "读取中" });
        try {
          const fields = await read(
            r.file,
            (busy) => patch(r.id, { busy }),
            (preview) => patch(r.id, { preview }),
          );
          patch(r.id, { ...fields, busy: "" });
        } catch {
          patch(r.id, {
            busy: "",
            error: "未能读取票面，请手动填写或换用清晰、未加密的文件。",
          });
        }
      }
    } finally {
      stopOCR();
      lock.current = false;
    }
  }

  const close = () => setModal(null);
  const next =
    modal && typeof modal === "object"
      ? shown[shown.indexOf(modal) + 1]
      : undefined;
  return (
    <>
      <header>
        <nav>
          <div className="brand">
            <span>
              <ReceiptText />
            </span>
            EasyInvoice
          </div>
          <div className="navlinks">
            <button onClick={() => setModal("help")}>
              <CircleHelp />
              使用指南
            </button>
            <i />
            <a href={official} target="_blank" rel="noreferrer">
              官方查验平台
              <ArrowUpRight />
            </a>
          </div>
        </nav>
      </header>
      <main>
        <div className="heading">
          <div>
            <h1>发票工作台</h1>
            <p>批量识别发票信息，核对并记录查验结果。</p>
          </div>
          <button
            className="btn export"
            disabled={!rows.length || !!busy}
            onClick={() =>
              download(rows).catch(() => setNotice("导出失败，请重试。"))
            }
          >
            <Download />
            导出结果
          </button>
        </div>
        <div className="top">
          <section
            className={"drop" + (drag ? " drag" : "")}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(!busy);
            }}
            onDragLeave={(e) => {
              if (
                !(e.relatedTarget instanceof Node) ||
                !e.currentTarget.contains(e.relatedTarget)
              )
                setDrag(false);
            }}
            onDrop={async (e) => {
              e.preventDefault();
              setDrag(false);
              if (busy) return;
              try {
                await ingest(await droppedFiles(e.dataTransfer));
              } catch {
                setNotice("无法读取拖入内容，请使用选择文件按钮。");
              }
            }}
          >
            <UploadArt />
            <h2>
              {busy
                ? "正在识别 " + (rows.length - busy + 1) + " / " + rows.length
                : drag
                  ? "松开即可导入"
                  : "拖入发票文件或文件夹"}
            </h2>
            <p>支持 PDF、JPG、PNG、WebP，单个文件不超过 20 MB</p>
            <div className="actions">
              {([files, folder] as const).map((ref, i) => (
                <input
                  key={i}
                  hidden
                  multiple
                  type="file"
                  ref={ref}
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  {...(i ? { webkitdirectory: "" } : {})}
                  onChange={(e) => {
                    void ingest(Array.from(e.target.files ?? []));
                    e.target.value = "";
                  }}
                />
              ))}
              <button
                disabled={!!busy}
                className="btn primary"
                onClick={() => files.current?.click()}
              >
                <Plus />
                选择文件
              </button>
              <button
                disabled={!!busy}
                className="btn"
                onClick={() => folder.current?.click()}
              >
                <FolderOpen />
                选择文件夹
              </button>
            </div>
          </section>
          <section className="summary">
            <Wave />
            <h2>本批概览</h2>
            <p>发票金额合计（元）</p>
            <strong>
              <small>¥</small>
              {money(total)}
            </strong>
            <div className="metrics" aria-live="polite">
              <div>
                <span>已导入</span>
                <b>{rows.length}</b>
              </div>
              <div>
                <span>待补全</span>
                <b>{rows.filter((r) => status(r) === "待补全").length}</b>
              </div>
              <div>
                <span>已记录</span>
                <b>{recorded}</b>
              </div>
            </div>
          </section>
        </div>
        {notice && (
          <div className="notice" role="status">
            {notice}
            <button aria-label="关闭提示" onClick={() => setNotice("")}>
              <X />
            </button>
          </div>
        )}
        <section className="list">
          <div className="bar">
            <h2>
              发票明细 <span>{rows.length}</span>
            </h2>
            <div className="tools">
              <label>
                <Search />
                <input
                  type="search"
                  aria-label="搜索文件名或发票号码"
                  placeholder="搜索文件名或发票号码"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <button
                disabled={!rows.length || !!busy}
                onClick={() => setModal("clear")}
              >
                <Trash2 />
                清空
              </button>
            </div>
          </div>
          {!!rows.length && (
            <div className="filters">
              {filters.map((f) => (
                <button
                  key={f}
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                >
                  {f}
                </button>
              ))}
            </div>
          )}
          <div className="grid titles">
            <span>文件名</span>
            <span>发票号码</span>
            <span>开票日期</span>
            <span>金额（元）</span>
            <span>状态</span>
            <span>操作</span>
          </div>
          {!shown.length && (
            <div className="empty">
              <Tray />
              <b>{rows.length ? "没有匹配的发票" : "暂无发票"}</b>
              {rows.length ? (
                <button
                  onClick={() => {
                    setFilter("全部");
                    setQuery("");
                  }}
                >
                  重置筛选
                </button>
              ) : (
                <p>导入文件后，识别结果将显示在这里</p>
              )}
            </div>
          )}
          {shown.map((r) => (
            <div className="grid line" key={r.id}>
              <div className="filename">
                {/\.pdf$/i.test(r.file.name) ? (
                  <FileText color="#ec6460" />
                ) : (
                  <FileImage />
                )}
                <span title={r.file.name}>{r.file.name}</span>
              </div>
              <span>
                {r.number || "—"}
                {(counts.get(r.number) ?? 0) > 1 && <em>重复票号</em>}
              </span>
              <span>{showDate(r.date) || "—"}</span>
              <span>{r.amount ? money(+r.amount) : "—"}</span>
              <span>
                <small className="badge" data-status={status(r)}>
                  {r.busy && <LoaderCircle />}
                  {status(r)}
                </small>
              </span>
              <div className="ops">
                <button disabled={!!r.busy} onClick={() => setModal(r)}>
                  校对查验
                  <ChevronRight />
                </button>
                <button
                  disabled={!!r.busy}
                  aria-label={"移除" + r.file.name}
                  onClick={() =>
                    setRows((old) => old.filter((x) => x.id !== r.id))
                  }
                >
                  <X />
                </button>
              </div>
            </div>
          ))}
        </section>
        <footer>
          <ShieldCheck />
          发票仅在当前浏览器处理，不上传服务器。关闭页面前请导出结果。
        </footer>
      </main>
      {modal === "help" && (
        <Modal title="使用指南" close={close}>
          <div className="guide">
            <b>1　导入发票</b>
            <p>
              每批最多 100 份。每个文件对应一张发票，PDF
              仅读取第一页。首次识别图片需要下载文字识别模型。
            </p>
            <b>2　核对票面</b>
            <p>
              点击「校对查验」检查号码、代码、日期和金额。合计包含所有已填金额，重复票号也会计入。请核对含税与不含税金额。
            </p>
            <b>3　查验并导出</b>
            <p>
              复制所需字段到官方平台，按页面提示完成查验，再返回手动记录结果。导出包包含全部明细的
              CSV 和 JSON，不含原件。
            </p>
            <p>
              <LockKeyhole /> 刷新或关闭页面会清除本批数据。
            </p>
          </div>
        </Modal>
      )}
      {modal === "clear" && (
        <Modal title="清空本批发票？" close={close}>
          <div className="guide">
            <p>
              将移除全部 {rows.length}{" "}
              份发票及查验记录。此操作无法撤销，原始文件不受影响。
            </p>
            <div className="actions">
              <button className="btn" onClick={close}>
                取消
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  setRows([]);
                  setNotice("");
                  setFilter("全部");
                  setQuery("");
                  close();
                }}
              >
                确认清空
              </button>
            </div>
          </div>
        </Modal>
      )}
      {modal && typeof modal === "object" && (
        <Editor
          key={modal.id}
          row={modal}
          close={close}
          hasNext={!!next && !next.busy}
          save={(r, advance) => {
            patch(r.id, r);
            setModal(advance && next ? next : null);
          }}
        />
      )}
    </>
  );
}
