# EasyInvoice 发票工作台

## 扩展和 Java 后端

[在网站下载当前线上版](https://vizsell.com/)，也可从首页打开「安装教程」。`extension/` 是 Manifest V3 扩展。安装后直接使用网站用户名和密码登录，无需在用户电脑上运行 Java。网站和插件各自保持会话。网站文件库与插件处理批次分开保存。扩展导入的文件会发送至服务器识别，识别临时文件在处理后清理，创建批次后保存票面字段。

### 1.3.0 网站直接查验

安装或重新加载插件后，刷新 Vizsell，在网站登录一次。上传发票，点击「开始查验」即可。插件通过本站会话读取当前用户的任务，不需要另开面板或再登录。请保留网站标签页，逐张核对官网字段、手动完成验证码和提交。只有页面出现唯一明确的结论且票号匹配时才记录，八位号码还会核对代码。结果来自浏览器页面，供本人核对。

批次完成后网站会发起 ZIP 下载，包含 Excel 和 JSON。结果保存在账号的「查验记录」，可重新下载。用户关闭查验页或平台提示过频时暂停。网站刷新后可从「查验记录」继续。点击扩展图标可打开网站，旧版独立面板仍可从扩展选项进入。

### 本地联调

需要 Node.js 24、JDK 21、Python 和项目依赖。在仓库根目录运行以下命令。

```powershell
npm ci
npm run build
python -m pip install -r python/requirements-invoice.txt
.\mvnw.cmd -q -DskipTests package
npm run preview:linked
```

- 打开 [本地测试网站](http://127.0.0.1:45106)，使用独立的测试账号注册。应用与 Java 服务仅监听本机，分别在 45106 和 45107 端口。按 Ctrl+C 停止，两端的内存数据随进程结束清空。
- 在开发者模式下加载 `.data/java/extension-local`。也可从本地测试网站下载并解压本地版。核对扩展名为「EasyInvoice 本地测试」。此版的账号、上传、任务与报表连接本机服务，正常发票查验仍会打开税务官网。仅用模拟数据测试队列时，使用 [本机工作台网页预览](http://127.0.0.1:45107/extension/index.html)，预览不会打开官网。
- 在本地网站登录后导入发票，点击「开始查验」。本地测试版仅在 http://127.0.0.1:45106 上启用网站联动。「查验记录」在前台每 5 秒刷新。
- 发行包 `out/downloads/easyinvoice-1.3.0.zip` 和仓库的 `extension/` 始终使用线上接口。不要将本地测试版发布到线上。

### 线上运行

升级时先在运行环境安装新版 `python/requirements-invoice.txt` 中的 openpyxl，更新 Java 及 `python/package_results.py`，再发布前端和插件。保留现有数据库。反向代理必须转发 Cookie、X-Owner 和 X-EasyInvoice 请求头。网站使用 `/plugin/api/workspace/` 下的批次和导出路由，Java 每次向账号服务查询当前会话并核对用户 ID。

`npm run build` 将扩展打包到 `out/downloads`。发布 `out/`，保留网站 `/api/` 服务。反代 `/plugin/api/` 至 `http://127.0.0.1:45102/api/`，覆盖 `X-Real-IP`，允许 21 MB 请求体，读取超时 80 秒。使用 `deploy/Dockerfile.java` 构建运行环境，挂载 JAR 到 `/service/api.jar`、发票识别与打包脚本到 `/service/python`、可持久化目录到 `/data`（UID 10001）。设置 `PORT=45102`、`BIND=0.0.0.0` 并仅映射主机回环端口，设置 `DB_URL=jdbc:h2:file:/data/invoices`、`JWT_SECRET` 和指向受信任内网网站账号服务的 `WEBSITE_API`。Java 调用网站账号服务验证身份，注销临时网站会话，按网站用户 ID 关联批次并签发令牌。线上关闭模拟支付。

### 本地运行

在仓库根目录执行以下命令。需要 JDK 21、Python 3 和 Maven 3.9。没有全局 Maven 时，可用随仓库提供的 Wrapper。首次构建需要下载依赖。

```powershell
python -m pip install -r python/requirements-invoice.txt
.\mvnw.cmd -q -DskipTests package
.\mvnw.cmd test
java -jar target/easyinvoice-1.0.0.jar
```

Java 默认仅监听 `127.0.0.1:45101`。启动前请关闭占用同一端口的旧 `npm run api` 实例。默认数据库在 `.data/java/`。可通过 `PYTHON_BIN` 指定 Python 可执行文件，通过 `DB_URL` 指定 H2 URL。未提供 `JWT_SECRET` 时，服务每次启动生成新密钥，重启后需要重新登录。持久密钥应使用至少 32 个随机字节的 Base64 编码，通过环境变量注入。令牌有效期为 8 小时。

### 可选的独立工作台

1. 进入 `chrome://extensions`，启用开发者模式，选择“加载未打包的扩展程序”，选中仓库下的 `extension` 目录。
2. 从扩展详情选择「扩展程序选项」进入工作台。使用网站账号登录。仅在未设置 WEBSITE_API 的本地预览中使用独立邮箱账号，注册密码至少 10 位、最多 72 字节。扩展的会话令牌仅保存在浏览器会话中。
3. 每行输入一张发票。可以粘贴制表符或逗号分隔的代码、号码、YYYYMMDD 日期、金额。20 位数电票允许省略代码。也可以导入 PDF、PNG、JPEG，单文件不超过 20 MB。PDF 只识别第一页。核对字段后创建批次，每批最多 100 张。
4. 点击“开始处理”。助手只填写能识别的空白票面字段。请核对票面、手动完成验证码并提交。见到明确结论后，点击“回传本票结果”，在工作台确认后保存并继续。若不能匹配当前票号和明确结论，请人工核对并录入。保存的是用户上报记录，不是服务端独立认证的凭证。
5. 可以选择「开始此批」单独领取。保存后仅在当前批次内继续。关闭工作台后，重新打开可继续未完成任务。主动暂停会把当前票放回排队列表，此时可展开「查看明细」校对本票，未保存的输入和预览图会清空。遇到访问频繁会记录事件，至少暂停五分钟，待平台允许后手动继续。扩展不自动识别验证码、不切换代理、不清理 Cookie。
6. 需要截图时，在查验结果页点击扩展图标并选择「截取当前查验结果」。仅处理本任务的当前可见查验页，使用 activeTab 权限。也可以在工作台附加 PNG 文件。核对预览后点击保存。处理列表可单独下载 Excel，ZIP 中包含 `results.xlsx`、`results.json` 和已保存的 PNG。每份截图最多 2 MB，每批合计最多 32 MB。

[本地工作台预览](http://127.0.0.1:45101/extension/index.html) 可测试导入和任务流程，不会打开官网。另开 PowerShell 7 执行 `./scripts/smoke-java.ps1`，使用 curl 创建测试账户和批次并核对 ZIP。建议验收时启动前设置 `$env:DB_URL='jdbc:h2:mem:localqa'`，避免把测试数据留在常用数据库。执行 `node --test tests/extension.mjs` 可检查清单、填表与结果识别逻辑。

### Java API

除网站专用的 `/api/workspace/`、注册和登录外均要求 `Authorization: Bearer <token>`。线上路径需在下表路径前加 `/plugin`。

| 方法和路径 | 约定 |
| --- | --- |
| POST /api/auth/register、/api/auth/login | 传 username 和 password（本地独立模式可传 email），分别返回 userId、token |
| GET /api/me | 返回 username、email、plan、quota、used。免费模式 quota 为 -1 |
| POST /api/billing/order | 传 plan，模拟下单返回 orderId 和空 payUrl，不发起真实付款 |
| POST /api/billing/callback | 仅测试用。需设置 BILLING_MOCK_SECRET，使用本人 JWT 及 X-Mock-Secret，传 orderId。每笔仅增加一次 10 次模拟额度 |
| POST /api/recognize | multipart 字段 file，返回 text 和 fields |
| POST /api/batches | items 数组，字段 invoiceCode、invoiceNumber、date、amount，允许指定批次 name |
| GET /api/batches、/api/batches/{id} | 最近 100 批的摘要或本批任务 |
| GET /api/tasks/next、/api/tasks/{id} | 按顺序领取或查询。可传 `?batchId=...` 限定批次。队列为空返回 204，同一用户只保留一个 running |
| POST /api/tasks/{id}/release | 暂停当前任务并放回队列 |
| POST /api/tasks/{id}/correct | 传 invoiceCode、invoiceNumber、date、amount，仅允许校对排队中的任务 |
| POST /api/tasks/{id}/result | outcome 必填，可传 detail、failed、screenshotBase64。相同结果重放不重复计次，冲突返回 409 |
| POST /api/events/rate-limit、GET /api/proxy/state | 传 phase 记录暂停事件或读取暂停状态。switchProxy 固定为 false |
| GET /api/excel/{batchId}、/api/package/{batchId} | 仅本人可下载，每次使用独立临时目录 |

## 保留的网站与 Node 服务

浏览器使用 PDF.js、jsQR 和 Tesseract.js 读取票面。每批最多 100 份，单个文件不超过 20 MB。每个 PDF 仅读取第一页。金额汇总含所有已填金额，重复票号也计入。

### 运行和发布

使用 Node.js 24。完整的本地测试环境使用构建产物和同源 API。

```sh
npm ci --ignore-scripts
npm test
npm run build
npm start
```

预览地址为 http://127.0.0.1:45100 。npm run dev 仅用于开发静态前端。不要在公网启动开发服务器。发布时用 Nginx 托管 out/，为 .mjs 指定 JavaScript 类型。/api/ 反代至单实例 npm run api（默认 127.0.0.1:45101），转发真实客户端地址并允许 20 MB 请求体，禁用缓存。API 运行时需要 server/、app/fields.ts 和 fflate。私有数据目录 DATA_DIR 默认是 .data/private，使用持久化 SQLite 数据库。备份时用 SQLite 在线备份或先停服。

- NODE_ENV=production 时启用 Secure 会话 cookie，SITE_URL 填写站点 HTTPS 根地址（无尾斜杠）。密码使用 scrypt 哈希，登录有效期 7 天。
- 游客本地处理。已登录用户新导入的原件、导出的 CSV 和 JSON 压缩包存入个人空间。清空本批只影响当前页面，云端文件需要在个人空间删除。单账户上限 500 份、500 MB。仅导出包可主动分享。分享密钥在网址片段中，服务器只存摘要，24 小时过期，可撤销。
- BILLING=free 为默认值，免费时禁止创建订单和扣次。支付使用 XORPAY_AID 和 XORPAY_APP_SECRET。只有核验服务已配置且显式设置 BILLING=paid 才开放充值。每笔微信扫码订单固定 1.00 元，签名回调 /api/xorpay/notify 校验订单和金额后原子增加 10 次。服务核验同账户同字段 24 小时内复用，服务异常退回预扣。手动记录不计费。
- 默认未开通外部核验。未配置时 /api/verify 返回 503，前端不提交。此版本没有直连税务官网或调用其验证码接口。可选适配器使用腾讯云 VatInvoiceVerifyNew，需显式设置 VERIFY_PROVIDER=tencent、TENCENT_SECRET_ID、TENCENT_SECRET_KEY 才会发出请求。只有 OPERATOR_UID 对应的登录用户可以通过 /api/proxy 切换该适配器的预设 VERIFY_PROXY_URL 线路。默认关闭，不改系统代理。
- app/api、python、runner 下的旧版 Windows 工具不包含在发布包中，不能将共享目录或桌面代理控制暴露为公共 API。

接口参考见 [XorPay 下单](https://xorpay.com/doc/native.html)、[回调通知](https://xorpay.com/doc/notify.html) 和 [腾讯云核验参数](https://cloud.tencent.com/document/product/866/73674)。
