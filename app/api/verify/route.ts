import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";


const run = promisify(execFile);

export async function POST(req: Request) {
  try {
    const { file, fields } = await req.json();
    if (!file) return NextResponse.json({ ok: false, error: "file required" }, { status: 400 });
    const full = path.join(process.cwd(), ".data", file);
    const script = path.join(process.cwd(), "python", "verify.py");
    const { stdout } = await run("python", [script, full, JSON.stringify(fields ?? {})], { encoding: "utf8", timeout: 180000 });
    const line = stdout.trim().split("\n").pop() ?? "{}";
    const j = JSON.parse(line);
    return NextResponse.json(j);
  } catch (e) {
    return NextResponse.json({ ok: false, message: String(e) }, { status: 500 });
  }
}
