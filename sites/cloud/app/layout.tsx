import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "惊喜小盒子 · 云端纸条",
  description: "让 ChatGPT 寄来一张一分钟后才能拆开的纸条。",
  icons: {icon: "/favicon.svg"}
};
export default function Layout({children}: {children: React.ReactNode}) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
