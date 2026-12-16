import type { Fields } from "./fields";
import { complete } from "./fields";

export type Row = Fields & {
  id: number;
  file: File;
  busy: string;
  error?: string;
  preview?: string;
  check?: string;
  source?: string;
  ref?: string;
  upload?: string;
  result:
    | ""
    | "查验一致"
    | "查验异常"
    | "核验通过"
    | "信息不一致"
    | "发票作废"
    | "红字发票";
};
export const status = (r: Row) =>
  r.busy || r.result || (complete(r) ? "待查验" : "待补全");
export const showDate = (d: string) =>
  d.length === 8 ? d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6) : d;
export const money = (n: number) =>
  n.toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export function details(rows: Row[]) {
  return rows.map((r) => ({
    文件名: r.file.name,
    发票号码: r.number,
    发票代码: r.code,
    开票日期: showDate(r.date),
    金额: r.amount,
    状态: status(r),
    提示: r.error ?? "",
    来源: r.source || (r.result ? "手动记录" : ""),
    查验流水: r.ref || "",
  }));
}
export async function download(rows: Row[]) {
  const { zipSync, strToU8 } = await import("fflate");
  const data = details(rows);
  function cell(value: string) {
    // Protect spreadsheet imports from formulas and keep long identifiers as text.
    if (/^[\s]*[=+@-]/.test(value) && !/^-\d+(\.\d+)?$/.test(value))
      value = "'" + value;
    if (/^\d{8,}$/.test(value)) value += "\t";
    return '"' + value.replaceAll('"', '""') + '"';
  }
  const csv = [Object.keys(data[0]), ...data.map((r) => Object.values(r))]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
  const zip = zipSync({
    "发票明细.csv": strToU8("\ufeff" + csv),
    "发票明细.json": strToU8(JSON.stringify(data, null, 2)),
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([new Uint8Array(zip)], { type: "application/zip" }),
  );
  a.download = "发票明细-" + new Date().toISOString().slice(0, 10) + ".zip";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export async function droppedFiles(data: DataTransfer) {
  async function walk(entry: FileSystemEntry): Promise<File[]> {
    if (entry.isFile)
      return [
        await new Promise<File>((resolve, reject) =>
          (entry as FileSystemFileEntry).file(resolve, reject),
        ),
      ];
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const files: File[] = [];
    while (true) {
      const entries = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject),
      );
      if (!entries.length) return files;
      for (const child of entries) files.push(...(await walk(child)));
    }
  }
  const entries = Array.from(data.items, (i) => i.webkitGetAsEntry?.()).filter(
    (e) => !!e,
  );
  return entries.length
    ? (await Promise.all(entries.map(walk))).flat()
    : Array.from(data.files);
}
