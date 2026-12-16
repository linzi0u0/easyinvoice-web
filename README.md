# EasyInvoice 发票工作台

默认构建为 Next.js 静态站点。浏览器按顺序处理文件，使用 PDF.js、jsQR 和 Tesseract.js 读取票面，识别资源均由本站提供。首次识别图片时需下载模型。发票原件和结果只保留在当前页面，刷新前请导出 ZIP（CSV 和 JSON）。生成的预览图仅供校对。

- 每批最多 100 份，单份最多 20 MB。支持 PDF 第一页、JPG、PNG、WebP。
- 识别结果需要人工复核，尤其是金额的含税口径。汇总包括重复票号及未查验的已填金额。
- 校对时可逐项复制，打开全国增值税发票查验平台完成查验后，在工作台手动记录结果。未接入税务查验 API。

## 本地开发和构建

使用 Node.js 24 和 npm。

```sh
npm ci --ignore-scripts
npm test
npm run dev -- --hostname 127.0.0.1 --port 45100
```

```sh
npm run build
npm start -- -l tcp://127.0.0.1:45100
```

开发和构建前的脚本会从锁定的依赖复制模型、PDF 字体映射和 Worker 到 public/engines。仅发布 out/ 目录。静态服务器需要为 .mjs 提供 JavaScript MIME，为 .wasm 提供 application/wasm。请保持 .traineddata.gz 为原始压缩文件，交给识别库解压。

## 旧版本地集成

保留 app/api、python 和 runner 中的原有 Windows 桌面集成。默认页面不调用这些接口，静态构建不含接口。仅在受信任的隔离本机环境中设置 EASYINVOICE_DESKTOP=1 才会启用旧路由。它们依赖本机 Python、桌面浏览器和代理配置，读写共享的 .data/，不能作为多用户服务公开。发布时不要设置此变量。
