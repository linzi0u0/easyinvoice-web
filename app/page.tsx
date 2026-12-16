"use client";

import { useState } from "react";

type Row = {
  name: string;
  file: string;
  status: string;
  text?: string;
  fields?: Record<string, string>;
  result?: string;
};

const TARGET = "https://inv-veri.chinatax.gov.cn/fpcygzfw/national-invoice-check";

export default function Home() {
  const [rows, setRows] = useState<Row[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  function pushLog(s: string) {
    setLog((l) => [...l.slice(-200), s]);
  }

  function patch(i: number, p: Partial<Row>) {
    setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  }

  async function onFolder(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    setBusy(true);
    const out: Row[] = [];
    for (const f of files) {
      const fd = new FormData();
      fd.append("file", f);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const j = await res.json();
      out.push({ name: f.name, file: j.file ?? "", status: j.ok ? "uploaded" : "upload failed" });
    }
    setRows(out);
    setLog(["uploaded " + out.length + " files"]);
    setBusy(false);
  }

  async function recognizeAll() {
    setBusy(true);
    for (let i = 0; i < rows.length; i++) {
      if (!rows[i].file) continue;
      patch(i, { status: "recognizing" });
      try {
        const res = await fetch("/api/recognize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ file: rows[i].file }),
        });
        const j = await res.json();
        patch(i, { status: j.ok ? "recognized" : "recognize failed", text: j.text, fields: j.fields });
      } catch (e) {
        patch(i, { status: "recognize error" });
      }
    }
    setBusy(false);
  }

  async function verifyAll() {
    setBusy(true);
    for (let i = 0; i < rows.length; i++) {
      if (!rows[i].file) continue;
      patch(i, { status: "verifying" });
      try {
        const res = await fetch("/api/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ file: rows[i].file, fields: rows[i].fields }),
        });
        const j = await res.json();
        patch(i, { status: j.ok ? "verified" : "verify failed", result: j.result ?? j.message });
      } catch (e) {
        patch(i, { status: "verify error" });
      }
    }
    setBusy(false);
  }

  async function switchProxy() {
    const res = await fetch("/api/proxy", { method: "POST" });
    const j = await res.json();
    pushLog("proxy switch: " + (j.message ?? JSON.stringify(j)));
  }

  return (
    <main style={{ padding: 24, fontFamily: "sans-serif" }}>
      <h1>easyinvoice-web invoice batch check</h1>
      <p>target: {TARGET}</p>

      <div style={{ display: "flex", gap: 12, marginBottom: 12 }}>
        <input
          type="file"
          multiple
          // @ts-ignore
          webkitdirectory=""
          onChange={onFolder}
          disabled={busy}
        />
        <button onClick={recognizeAll} disabled={busy || !rows.length}>Batch recognize</button>
        <button onClick={verifyAll} disabled={busy || !rows.length}>Batch verify</button>
        <button onClick={switchProxy} disabled={busy}>Switch IP</button>
        <a href="/api/package" download>下载结果包 (zip)</a>
      </div>

      <table cellPadding={6} border={1} style={{ borderCollapse: "collapse", width: "100%" }}>
        <thead>
          <tr>
            <th>file</th><th>status</th><th>invoice no</th><th>date</th><th>amount</th><th>result</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{r.name}</td>
              <td>{r.status}</td>
              <td>{r.fields?.invoiceNumber ?? ""}</td>
              <td>{r.fields?.date ?? ""}</td>
              <td>{r.fields?.amount ?? ""}</td>
              <td>{r.result ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <pre style={{ marginTop: 16, background: "#f5f5f5", padding: 12 }}>{log.join("\n")}</pre>
    </main>
  );
}
