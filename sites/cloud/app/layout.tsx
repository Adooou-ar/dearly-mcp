import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "惊喜小盒子 · 云端纸条",
  description: "收藏收到的节日贺卡与礼物。",
  icons: {icon: "/favicon.svg"}
};
export default function Layout({children}: {children: React.ReactNode}) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
