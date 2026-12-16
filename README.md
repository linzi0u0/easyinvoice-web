# easyinvoice-web

Next.js (App Router, TypeScript) web UI for batch invoice checking against the
National VAT invoice verification platform (`https://inv-veri.chinatax.gov.cn`).

## Structure

- `app/page.tsx` — batch UI: folder upload (`webkitdirectory`), recognize, verify, switch IP
- `app/api/upload/route.ts` — saves uploaded files to `.data/uploads/`
- `app/api/recognize/route.ts` — runs `python/invoice_ocr.py` (ddddocr) on the file, parses invoice fields
- `app/api/verify/route.ts` — runs `python/verify.py`
- `app/api/proxy/route.ts` — status / switch proxy via `python/proxy_ctl.py`
- `python/captcha_ocr.py` — captcha pipeline: HSV color masks (red/blue/yellow/dark) → ddddocr (probability) → confidence
- `python/invoice_ocr.py` — invoice field OCR
- `python/verify.py` — verify runner (not wired yet, see below)
- `python/proxy_ctl.py` — toggles Windows system proxy between two proxy ports

## Setup

```bash
npm install --ignore-scripts
python -m pip install ddddocr
npm run dev
```

Open http://localhost:3000, choose a folder of invoice images, then "Batch recognize" / "Batch verify".

## What works

- folder batch upload
- invoice OCR + field extraction (发票号码 / 开票日期 / 金额) via ddddocr
- captcha OCR with HSV color masks + probability confidence (tested pipeline:
  red H≤12|≥168 S>170; blue H100–135 S>170; yellow H15–45 S>120 V>120; dark V<95; threshold 0.85)
- proxy toggle between two local Clash ports

## Not wired yet (TODO)

- `python/verify.py`: the actual tax platform query driver (browser automation +
  encrypted submit) is not part of this commit.
- `proxy_ctl.py` only toggles `ProxyServer` between `127.0.0.1:7897` and `127.0.0.1:17890`
  (second instance: start `verge-mihomo.exe -f xsus.yaml -d <clash dir>` on 17890).
- rate-limit detection ("您的访问过于频繁") and automatic proxy switch + cookie clear.
