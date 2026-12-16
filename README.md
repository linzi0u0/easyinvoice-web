# easyinvoice-web

Next.js (App Router, TypeScript) web UI for batch invoice checking against the
National VAT invoice verification platform (`https://inv-veri.chinatax.gov.cn`).

## Structure

- `app/page.tsx` — batch UI: folder upload (`webkitdirectory`), recognize, verify, switch IP
- `app/api/upload/route.ts` — saves uploaded files to `.data/uploads/`
- `app/api/recognize/route.ts` — runs `python/invoice_ocr.py` (ddddocr) on the file, parses invoice fields
- `app/api/verify/route.ts` — runs `python/verify.py`
- `app/api/proxy/route.ts` — status / switch proxy via `python/proxy_ctl.py`
- `python/captcha_ocr.py` — HSV color masks (red/blue/yellow/dark) → ddddocr (probability) → confidence
- `python/invoice_ocr.py` — invoice field OCR
- `python/verify.py` — verify flow orchestrator: runs `runner/verify.mjs` (ego-browser), handles rate-limit retry
- `python/proxy_ctl.py` — toggles Windows system proxy between `127.0.0.1:7897` and `127.0.0.1:17890`
- `python/proxy_manager.py` — starts XSUS mihomo instance on 17890 (controller 19090), low-latency node pick, health check
- `runner/verify.mjs` — ego-browser script: open page, fill the invoice, captcha OCR, submit, classify outcome

## Setup

```bash
npm install --ignore-scripts
python -m pip install ddddocr
npm run dev
```

Open http://localhost:3000, choose a folder of invoice images, then "Batch recognize" / "Batch verify".

## Verify flow

1. `verify.py` writes `.data/verify_input.json` and calls `ego-browser nodejs -e "await import('file:///…/runner/verify.mjs')"`
2. `runner/verify.mjs` opens the platform, fills invoice number / date / amount, requests the captcha,
   runs `captcha_ocr.py`, fills the answer (confidence must be ≥ 0.80), submits, and returns
   `VERIFY_RESULT {...}` with outcome (`查验结果：…` / `验证码错误` / `验证码失效` / `rate-limited`)
3. If outcome is `rate-limited`, `verify.py` switches the system proxy (`proxy_ctl.py switch`) and retries
   with cookies cleared (up to 3 attempts)

## Proxy manager

- `proxy_manager.py ensure` → start `verge-mihomo.exe` with the XSUS profile on `mixed-port 17890`, `external-controller 127.0.0.1:19090`
- `proxy_manager.py pick` → measure node delay via `/proxies/{node}/delay`, select the lowest-latency node
- `proxy_manager.py health` → exit IP / latency via `https://api.ipify.org` through proxy 17890

使用示例：

```bash
python python/proxy_manager.py ensure
python python/proxy_manager.py pick
python python/proxy_manager.py health
```

## Results & packaging

- `python/invoice_ocr.py` accepts images and PDFs (PDF 第一页用 PyMuPDF 渲染成图片再 ddddocr)，
  解析 发票号码 / 发票代码 / 开票日期 / 金额
- 每次 verify 的结果存到 `.data/results/`（JSON + 结果页截图）
- `GET /api/package` → `python/package_results.py` 打包 `.data/results/` → 返回 `results.zip` 下载
- 前端有「下载结果包 (zip)」链接
