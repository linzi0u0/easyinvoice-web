"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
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
import { Account, api, retrieve, type Session } from "./account";
import { blank, complete, validDate } from "./fields";
import {
  download,
  details,
  droppedFiles,
  money,
  showDate,
  status,
  type Row,
} from "./batch";
import { Tray, UploadArt, Wave } from "./art";
import { useQuickCheck } from "./useQuickCheck";
import { PluginBatches } from "./PluginBatches";
import { read, stopOCR } from "./read";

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
  async function copy(k: keyof typeof blank | "check") {
    try {
      await navigator.clipboard.writeText(draft[k] ?? "");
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
          <p>{row.error || "请核对票面信息，普通发票请补全校验码。"}</p>
          {(
            [
              ["number", "发票号码", "8 或 20 位数字", "[0-9]{8}|[0-9]{20}"],
              ["code", "发票代码", "数电票可留空", "[0-9]{10}|[0-9]{12}"],
              ["date", "开票日期", "如 20261216", "[0-9]{8}"],
              ["check", "校验码后 6 位", "普通发票按需填写", "[0-9]{6}"],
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
                  value={draft[k] ?? ""}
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
                      source: "",
                      ref: "",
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

          {draft.ref && (
            <p>
              服务返回 {draft.result} · {draft.ref}
            </p>
          )}
          <label htmlFor="result">手动记录（不视为系统核验）</label>
          <select
            id="result"
            value={draft.ref ? "" : draft.result}
            onChange={(e) =>
              setDraft({
                ...draft,
                result: e.target.value as Row["result"],
                source: e.target.value ? "手动记录" : "",
                ref: "",
              })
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
  const [modal, setModal] = useState<"install" | "help" | "clear" | Row | null>(
    null,
  );
  const [session, setSession] = useState<Session>({
    user: null,
    free: true,
    ready: false,
    pay: false,
  });
  const [panel, setPanel] = useState<"account" | "verify" | "share" | null>(
    null,
  );
  const [progress, setProgress] = useState("");
  const [shareKey, setShareKey] = useState("");
  const uid = session.user?.id || "";
  const refresh = async () => setSession(await api("me"));
  useEffect(() => {
    refresh().catch(() => setNotice("账户服务暂不可用，当前仅本地处理。"));
    function handleShare() {
      const key = location.hash.match(/^#share=([a-f0-9]{64})$/)?.[1];
      if (key) {
        setShareKey(key);
        setPanel("share");
        history.replaceState(null, "", location.pathname);
      }
    }
    handleShare();
    window.addEventListener("hashchange", handleShare);
    return () => window.removeEventListener("hashchange", handleShare);
  }, []);
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const lock = useRef(false);
  const busy = rows.filter((r) => r.busy).length;
  const quick = useQuickCheck(uid, setRows, () => setModal("install"));
  const blocked = !!busy || !!progress || quick.active;
  const eligible = rows.filter((r) => complete(r) && !r.result);
  function begin() {
    if (!uid) {
      setPanel("account");
      return;
    }
    if (quick.phase === "paused" && quick.batch) {
      quick.begin([], quick.batch);
      return;
    }
    if (!rows.length) {
      files.current?.click();
      return;
    }
    const missing = rows.find((r) => !r.result && !complete(r));
    if (missing) {
      setNotice("请先补齐这张发票的票面信息。");
      setModal(missing);
      return;
    }
    if (!eligible.length) {
      setPanel("verify");
      return;
    }
    setNotice("");
    quick.begin(eligible);
  }
  async function exportRows() {
    setProgress("正在生成明细…");
    try {
      if (!uid) return await download(rows);
      const bundle = await api("package", uid, {
        rows: details(rows).map((v, i) => ({ ...v, check: rows[i].check })),
      });
      await retrieve(bundle.id, bundle.name, uid);
      setNotice("已保存至个人空间的下载记录。");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "导出失败");
    } finally {
      setProgress("");
    }
  }
  async function checkBatch() {
    setPanel(null);
    let count = 0;
    try {
      for (const r of eligible) {
        setProgress("正在查验 " + ++count + " / " + eligible.length);
        const { number, code, date, amount, check } = r;
        const out = await api("verify", uid, {
          number,
          code,
          date,
          amount,
          check,
        });
        patch(r.id, {
          result: out.status,
          ref: out.ref,
          source: "接口核验",
          error: undefined,
        });
      }
      setNotice("查验完成，共 " + count + " 份。");
    } catch (e) {
      setNotice(
        "查验暂停，保留已完成结果。" +
          (e instanceof Error ? e.message : "服务不可用"),
      );
    } finally {
      setProgress("");
      void refresh().catch(() => {});
    }
  }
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
    if (lock.current || progress || !list.length) return;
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
    if (quick.phase === "complete") quick.reset();
    lock.current = true;
    setQuery("");
    setFilter("全部");
    setRows((old) => [...old, ...batch]);
    try {
      for (const r of batch) {
        if (uid) {
          patch(r.id, { busy: "上传中" });
          try {
            await api("upload", uid, r.file);
            patch(r.id, { upload: "已保存" });
          } catch (e) {
            patch(r.id, { upload: "未保存" });
            setNotice(
              "部分原件未保存，仍可在本地校对。" +
                (e instanceof Error ? e.message : ""),
            );
          }
        }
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
          <div className={quick.ready ? "navlinks linked" : "navlinks"}>
            <a
              className="pluginDownload"
              href="/downloads/easyinvoice-1.3.2.zip"
              download
              onClick={() => setModal("install")}
            >
              <Download />
              下载插件
            </a>
            <button className="howto" onClick={() => setModal("install")}>
              安装教程
            </button>
            <button className="usage" onClick={() => setModal("help")}>
              <CircleHelp />
              使用指南
            </button>

            {uid && (
              <button disabled={blocked} onClick={() => setPanel("verify")}>
                查验记录
              </button>
            )}
            <button
              disabled={blocked}
              className="btn access"
              onClick={() => setPanel("account")}
            >
              {uid ? "个人空间" : "登录 / 注册"}
            </button>
          </div>
        </nav>
      </header>
      <main>
        <div className="heading">
          <div>
            <h1>发票工作台</h1>
            <p>
              {uid
                ? "上传发票后点「开始查验」，完成后自动保存并下载结果。"
                : "游客文件仅在本机处理，登录后可保存记录。"}
            </p>
          </div>
          <div className="actions batchActions">
            <button
              className="btn"
              disabled={!rows.length || blocked}
              onClick={exportRows}
            >
              <Download />
              导出结果
            </button>
            <button
              className="btn primary"
              disabled={!!busy || !!progress || quick.phase === "starting"}
              onClick={quick.active ? quick.pause : begin}
            >
              <ShieldCheck />
              {quick.phase === "starting"
                ? "正在打开…"
                : quick.active
                  ? "暂停查验"
                  : !uid
                    ? "登录后查验"
                    : quick.phase === "paused"
                      ? "继续查验"
                      : !rows.length
                        ? "上传发票"
                        : !eligible.length && rows.every((r) => r.result)
                          ? "查看结果"
                          : "开始查验"}
              {uid && !quick.active && eligible.length > 0 && (
                <span>{eligible.length} 份</span>
              )}
            </button>
          </div>
        </div>
        {quick.message && (
          <div className="quickStatus" role="status">
            <span>{quick.message}</span>
            {!quick.active && (
              <button onClick={() => setPanel("verify")}>
                查验记录 <ChevronRight />
              </button>
            )}
          </div>
        )}
        <div className="top">
          <section
            className={"drop" + (drag ? " drag" : "")}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(!blocked);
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
              if (blocked) return;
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
                disabled={blocked}
                className="btn primary"
                onClick={() => files.current?.click()}
              >
                <Plus />
                选择文件
              </button>
              <button
                disabled={blocked}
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
        {progress && (
          <div className="notice" role="status">
            {progress}
          </div>
        )}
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
                disabled={!rows.length || blocked}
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
                {r.upload && (
                  <small
                    className={r.upload === "已保存" ? "synced" : "unsynced"}
                  >
                    {r.upload}
                  </small>
                )}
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
                  {r.result && !r.ref
                    ? r.source === "官网页面"
                      ? "官网 · "
                      : "手动 · "
                    : ""}
                  {status(r)}
                </small>
              </span>
              <div className="ops">
                <button
                  disabled={!!r.busy || !!progress || quick.active}
                  onClick={() => setModal(r)}
                >
                  校对查验
                  <ChevronRight />
                </button>
                <button
                  disabled={!!r.busy || !!progress || quick.active}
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
          {uid
            ? "登录后导入的原件和导出包会保存在个人空间，可随时删除。"
            : "游客识别仅在当前浏览器进行，刷新前请导出结果。"}
        </footer>
      </main>
      {modal === "install" && (
        <Modal title="安装或更新查验插件" close={() => setModal(null)}>
          <div className="install">
            <div className="pluginHead">
              <div>
                <strong>EasyInvoice 1.3.2</strong>
                <p>桌面浏览器 · ZIP 压缩包</p>
              </div>
              <a
                className="btn primary"
                href="/downloads/easyinvoice-1.3.2.zip"
                download
              >
                <Download />
                下载插件
              </a>
            </div>
            <ol>
              <li>
                <b>解压下载的 ZIP</b>
                <p>
                  将文件夹保留在固定位置，打开后应能看到{" "}
                  <code>manifest.json</code>。
                </p>
              </li>
              <li>
                <b>打开扩展管理页</b>
                <p>
                  在 Chrome 地址栏输入 <code>chrome://extensions/</code>{" "}
                  并回车，打开右上角的「开发者模式」。
                </p>
              </li>
              <li>
                <b>加载插件</b>
                <p>
                  点击「加载已解压的扩展程序」，选择包含{" "}
                  <code>manifest.json</code> 的文件夹。建议在扩展菜单里固定
                  EasyInvoice。
                </p>
              </li>
              <li>
                <b>使用网站账号登录</b>
                <p>
                  刷新本站并登录，上传发票后点击「开始查验」。无需打开插件面板或再次登录。
                </p>
              </li>
            </ol>
            <p>
              请本人完成官网验证码与提交。系统会保存匹配的结论并下载本批
              ZIP。更新插件时请覆盖原文件夹并在扩展管理页点击「重新加载」。
            </p>
          </div>
        </Modal>
      )}
      {modal === "help" && (
        <Modal title="使用指南" close={close}>
          <div className="guide">
            <button className="btn link" onClick={() => setModal("install")}>
              查看插件安装教程 <ChevronRight />
            </button>
            <br />
            <br />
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
              点击「开始查验」，在官网核对字段，输入验证码并提交。请保留本站标签页。结果匹配后自动保存，本批完成后下载
              ZIP。可从「查验记录」继续未完成的任务或重新下载。
            </p>
            <p>
              <LockKeyhole /> 关闭页面会清空工作台。个人空间的文件需单独删除。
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
                  quick.reset();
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
      {panel === "account" && (
        <Modal
          title={uid ? "个人空间" : "登录 EasyInvoice"}
          close={() => setPanel(null)}
        >
          <Account
            session={session}
            refresh={refresh}
            close={() => setPanel(null)}
            logout={() => {
              quick.reset();
              setRows([]);
              setQuery("");
              setNotice("");
              setPanel(null);
              setSession({ ...session, user: null });
            }}
          />
        </Modal>
      )}
      {panel === "share" && (
        <Modal title="收到一份发票明细" close={() => setPanel(null)}>
          <div className="guide">
            <p>链接有效期为 24 小时，请确认分享来源可信后下载。</p>
            <button
              className="btn primary"
              onClick={async () => {
                try {
                  await retrieve(shareKey, "发票明细.zip", "");
                } catch {
                  setNotice("分享已撤销或已过期");
                }
                setPanel(null);
              }}
            >
              下载明细包
            </button>
          </div>
        </Modal>
      )}
      {panel === "verify" && uid && (
        <Modal title="查验记录" close={() => setPanel(null)} wide>
          <PluginBatches
            uid={uid}
            resume={(id) => {
              setPanel(null);
              quick.begin([], id);
            }}
          />
          {session.ready && (
            <div className="guide">
              <b>
                腾讯云接口核验 ·{" "}
                {session.free
                  ? "当前免费"
                  : "剩余 " + session.user?.credits + " 次"}
              </b>
              <p>
                核对后，将待查验发票的票号、代码、日期、金额和校验码提交给腾讯云核验。
              </p>
              <button
                className="btn primary"
                disabled={!eligible.length}
                onClick={checkBatch}
              >
                确认查验 {eligible.length} 份
              </button>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
