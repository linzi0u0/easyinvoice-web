# Prompt：easyinvoice-web 后端 Next.js → Java 迁移

你要接管仓库 https://github.com/linzi0u0/easyinvoice-web（本地：C:\Users\10455\AppData\Local\Temp\easyinvoice-web，分支 main）。
把现有 Next.js 的 API 后端改写成 **Java（Spring Boot）**，并保留/对接新的浏览器扩展前端。

## 背景

现有项目：
- `app/page.tsx` + `app/api/{upload,recognize,verify,proxy,package}/route.ts`（Next.js 15/16 App Router，TypeScript）
- `python/invoice_ocr.py`（ddddocr，支持图片/PDF）
- `python/captcha_ocr.py`（HSV 选色掩码 + ddddocr probability 置信度）
- `python/verify.py` + `runner/verify.mjs`（ego-browser 驱动官网查验）
- `python/proxy_ctl.py`、`python/proxy_manager.py`（Clash 代理/健康检查）

新形态：**Chrome 扩展（MV3，不上架、开发者模式加载）** + **Java 后端**（替代 Next.js）。
官网自动化在扩展的 content script 里做（页面内 JS 会自己算 Zyz 签名、处理验证码 token），
扩展只调我们自己的 Java 后端。

## 需要 Java 后端提供的 API

1. 账号
   - `POST /api/auth/register` `{email, password}` → `{userId}`
   - `POST /api/auth/login` `{email, password}` → `{token}`（JWT，后续 Bearer）
   - `GET  /api/me` → `{email, plan, quota, used}`
2. 付费（先做占位）
   - `POST /api/billing/order` `{plan}` → `{orderId, payUrl}`
   - `POST /api/billing/callback` `{orderId, ...}` → 激活套餐（mock 支付，结构可扩展）
3. 验证码 OCR（扩展把验证码图片发服务器解析）
   - `POST /api/captcha/ocr` `{imageBase64, hint}` → `{text, conf, color}`
   - 实现：Java 用 ProcessBuilder 调 `python/captcha_ocr.py`（或复刻 HSV + onnx 模型；先二选一）
4. 发票任务（扩展一条条执行）
   - `POST /api/batches` `{items:[{invoiceCode, invoiceNumber, date, amount}]}` → `{batchId}`
   - `GET  /api/batches` → 列表（扩展处理列表页）
   - `GET  /api/tasks/next` → 当前用户下一条待处理任务（或空）
   - `POST /api/tasks/{id}/result` `{outcome, detail, hint, captchaOcr, conf, screenshotBase64?}`
   - `GET  /api/tasks/{id}`、`GET /api/batches/{id}`
5. 限流/代理事件
   - `POST /api/events/rate-limit` `{phase}` → 记录；返回 `{switchProxy:true}`
   - `GET  /api/proxy/state`（可选）
6. 发票识别（可选保留）
   - `POST /api/recognize` 上传图片/PDF → 调 `python/invoice_ocr.py` 返回字段
7. 打包下载
   - `GET /api/package/{batchId}` → zip（结果 JSON + 截图）

## 数据模型（建议）

- users(id, email, password_hash, plan, quota, used, created_at)
- orders(id, user_id, plan, status, created_at)
- batches(id, user_id, name, created_at)
- tasks(id, batch_id, invoice_code, invoice_number, date, amount, status(pending|running|done|failed), outcome, detail, attempts, created_at, updated_at)
- results(id, task_id, outcome, detail, hint, captcha_ocr, conf, screenshot_path, created_at)
- events(id, user_id, type, payload, created_at)

可用 H2（开发）或 PostgreSQL；用 Spring Data JPA。JWT 鉴权用 Spring Security 或轻量 filter。

## 浏览器扩展侧（可以另开一个扩展目录 `extension/`，PR 里说明）

- `manifest_version: 3`，名 easyinvoice，权限：`storage`、`cookies`、`proxy`、`tabs`、`scripting`；host_permissions：`https://inv-veri.chinatax.gov.cn/*`、`https://dppt.shandong.chinatax.gov.cn:8443/*`
- content script（match 查验页）：
  - 填 发票代码(nth=0)/发票号码(1)/开票日期(2)/金额(3)，注意触发 Vue 的 input 事件
  - 点验证码图片，读 `img.src`（data URL，注意要 decodeURIComponent 后 base64 解码）与提示文字（`请输入验证码图片中红色/蓝色/黄色文字` 或 `请输入验证码文字`）
  - 把图片 base64 + hint 发 `POST /api/captcha/ocr` → 得到 text/conf；conf<0.80 跳过重刷
  - 填验证码(nth=4)，点「查验」按钮，等结果；读 `document.body.innerText`：`查验结果：…` / `验证码错误` / `验证码失效` / `访问过于频繁`
  - 遇到「访问过于频繁」→ 通知 background 切代理 + 清 cookie（`chrome.proxy.settings` / `chrome.cookies`）
  - 上报结果 `POST /api/tasks/{id}/result`，向 background/下一任务 循环
- background service worker：调度 `tabs`、调 API（带 JWT）、调 `chrome.proxy.settings` 和 cookie 清理
- popup / options 页面：注册/登录/付费（跳 payUrl）、上传发票文件或粘贴字段、开始/停止、处理列表与状态展示
- 扩展里不放 OCR 模型（验证码走服务器 OCR）

## 验收标准

- `mvn -q -DskipTests package` 能过；`mvn test` 至少几个 controller/service 测试
- Next.js API 路由不再被扩展调用（可以留着兼容或删除）
- 用 curl / Postman 走通：register → login → create batch → tasks/next → result → package
- 扩展能加载（chrome://extensions 开发者模式），在查验页完成一条任务的填表→OCR→提交→读结果→上报

## 备注

- 沿用 `python/invoice_ocr.py`、`python/captcha_ocr.py`、`python/package_results.py`（Java 通过 ProcessBuilder 调用）
- 不要碰仓库里的 `runner/verify.mjs`（ego-browser 驱动方案留作备用）
- 完成后 commit + push 到 main（或开 PR），写 README 更新
