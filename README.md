# EasyInvoice 发票工作台

浏览器使用 PDF.js、jsQR 和 Tesseract.js 读取票面。每批最多 100 份，单个文件不超过 20 MB。每个 PDF 仅读取第一页。金额汇总含所有已填金额，重复票号也计入。

## 运行和发布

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
