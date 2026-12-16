import { cpSync, mkdirSync } from "node:fs";

const dest = "public/engines";
mkdirSync(dest, { recursive: true });
function copy(source, name) {
  cpSync("node_modules/" + source, dest + "/" + name, { recursive: true });
}
copy("pdfjs-dist/build/pdf.worker.min.mjs", "pdf.worker.min.mjs");
for (const name of ["cmaps", "wasm", "standard_fonts"])
  copy("pdfjs-dist/" + name, name);
copy("tesseract.js/dist/worker.min.js", "worker.min.js");
for (const variant of ["", "-simd", "-relaxedsimd"]) {
  const name = "tesseract-core" + variant + "-lstm.wasm.js";
  copy("tesseract.js-core/" + name, name);
}
for (const lang of ["eng", "chi_sim"]) {
  const name = lang + ".traineddata.gz";
  copy("@tesseract.js-data/" + lang + "/4.0.0_best_int/" + name, name);
}
import "./extension.mjs";
