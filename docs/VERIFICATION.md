# 验证记录 · 2026-12-06

- Windows / Node 24.15.0
- npm install：成功，97个包审计，0个已知漏洞（执行当时结果）。
- npm test：9/9 通过，包含真实 stdio MCP 握手及工具调用。模型未参与测试。
- npm run check：通过。
- npm pack --dry-run：仅包含 src、文档及 package.json，不包含数据库、测试数据或 node_modules。

覆盖：时区边界、准备窗口、空贺卡拒绝、无效日期拒绝、禁用事件、领取租约及过期恢复、回执幂等、未来礼物不提前送、错过日期保留、暂停、通知开关与不剧透文案、可选节日上限、公历闰年生日、农历春节、跨连接持久保存。

未验证/未实施：真实伴侣模型创作、定时唤醒、真实推送、HTML 沙箱展示、小家接入、远程 HTTP、多用户服务、公开发布。这些不能由上述测试结果推断为完成。

GitHub：用户已创建 [Adooou-ar/surprise-box-mcp](https://github.com/Adooou-ar/surprise-box-mcp)，接口确认 visibility 为 private。源码、安装说明、集成契约和测试作为独立项目维护；未包含小家私有聊天、提示词或数据库。
