import { complete, fromQR, fromText, type Fields } from "./fields";
import type { Worker } from "tesseract.js";

const base = "/engines/";
let worker: Worker | undefined;

export function stopOCR() {
  void worker?.terminate();
  worker = undefined;
}

async function scan(
  canvas: HTMLCanvasElement,
  fields: Fields,
  progress: (s: string) => void,
) {
  const { default: decode } = await import("jsqr");
  const { width, height } = canvas;
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, width, height);
  const qr = fromQR(decode(pixels.data, width, height)?.data ?? "");
  if (qr && (fields.amount || qr.amount))
    return { ...qr, amount: fields.amount || qr.amount };
  if (qr) fields = qr;
  progress("加载文字识别");
  if (!worker) {
    const { createWorker, OEM } = await import("tesseract.js");
    const path = location.origin + base;
    worker = await createWorker(["chi_sim", "eng"], OEM.LSTM_ONLY, {
      workerPath: path + "worker.min.js",
      corePath: path,
      langPath: path,
      workerBlobURL: false,
      errorHandler: () => {
        stopOCR();
      },
    });
  }
  progress("识别文字");
  const result = await worker.recognize(canvas);
  const ocr = fromText(result.data.text);
  return {
    number: fields.number || ocr.number,
    date: fields.date || ocr.date,
    code: fields.code || ocr.code,
    amount: fields.amount || ocr.amount,
  };
}

export async function read(
  file: File,
  progress: (s: string) => void,
  preview: (url: string) => void,
) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  let fields = fromText("");
  if (/\.pdf$/i.test(file.name)) {
    const pdf = await import("pdfjs-dist");
    pdf.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
    const job = pdf.getDocument({
      data: await file.arrayBuffer(),
      cMapUrl: base + "cmaps/",
      cMapPacked: true,
      standardFontDataUrl: base + "standard_fonts/",
      wasmUrl: base + "wasm/",
    });
    try {
      const doc = await job.promise;
      const page = await doc.getPage(1);
      const content = await page.getTextContent();
      fields = fromText(
        content.items
          .map((item) =>
            "str" in item ? item.str + (item.hasEOL ? "\n" : "") : "",
          )
          .join(""),
      );
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: 2000 / Math.max(size.width, size.height),
      });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvas, viewport }).promise;
    } finally {
      await job.destroy();
    }
  } else {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(2, 2000 / Math.max(bmp.width, bmp.height));
    canvas.width = bmp.width * scale;
    canvas.height = bmp.height * scale;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
  }
  preview(canvas.toDataURL("image/jpeg", 0.84));
  return complete(fields) ? fields : scan(canvas, fields, progress);
}
