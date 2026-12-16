import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";


const run = promisify(execFile);

export async function GET() {
  try {
    const script = path.join(process.cwd(), "python", "proxy_ctl.py");
    const { stdout } = await run("python", [script, "status"], { encoding: "utf8", timeout: 60000 });
    const line = stdout.trim().split("\n").pop() ?? "{}";
    return NextResponse.json(JSON.parse(line));
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}

export async function POST() {
  try {
    const script = path.join(process.cwd(), "python", "proxy_ctl.py");
    const { stdout } = await run("python", [script, "switch"], { encoding: "utf8", timeout: 120000 });
    const line = stdout.trim().split("\n").pop() ?? "{}";
    return NextResponse.json(JSON.parse(line));
  } catch (e) {
    return NextResponse.json({ ok: false, message: String(e) }, { status: 500 });
  }
}
