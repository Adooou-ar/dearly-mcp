import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Dearly · 节日惊喜",
  description: "Something lovely is in the making. 在你不知道的时候，一份惊喜正在悄悄诞生。",
  icons: {icon: "/dearly.svg"}
};
export default function Layout({children}: {children: React.ReactNode}) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
