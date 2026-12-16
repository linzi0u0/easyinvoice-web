import { NextResponse } from "next/server";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";


const UPLOAD_DIR = path.join(process.cwd(), ".data", "uploads");

export async function POST(req: Request) {
  const fd = await req.formData();
  const f = fd.get("file");
  if (!(f instanceof File)) {
    return NextResponse.json({ ok: false, error: "no file" }, { status: 400 });
  }
  await mkdir(UPLOAD_DIR, { recursive: true });
  const safe = path.basename(f.name).replace(/[^\w.\-\u4e00-\u9fa5]/g, "_");
  const file = path.join(UPLOAD_DIR, safe);
  await writeFile(file, Buffer.from(await f.arrayBuffer()));
  return NextResponse.json({ ok: true, file: path.join("uploads", safe) });
}
