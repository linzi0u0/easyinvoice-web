import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "发票工作台 · EasyInvoice",
  description:
    "在本机批量识别 PDF 和图片发票，校对票面信息、记录查验结果并导出明细。",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
