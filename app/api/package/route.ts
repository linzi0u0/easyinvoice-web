import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile } from "node:fs/promises";
import path from "node:path";

const run = promisify(execFile);

export async function GET() {
  try {
    const script = path.join(process.cwd(), "python", "package_results.py");
    await run("python", [script], { encoding: "utf8", timeout: 60000 });
    const zipPath = path.join(process.cwd(), ".data", "results.zip");
    const buf = await readFile(zipPath);
    return new NextResponse(buf, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="invoice-results.zip"',
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}
