<p align="center"><img src="sites/cloud/public/dearly.svg" width="104" alt=""></p>

<h1 align="center">Dearly</h1>

<p align="center"><em>Something lovely is in the making.</em><br>在你不知道的时候，一份惊喜正在悄悄诞生。</p>

**Dearly 让你的 AI 伴侣提前准备礼物，在约好的日子主动来找你。** 你们在聊天里约好过圣诞节，TA 会写一张贺卡，也许还会偷偷做一棵能让你亲手装饰的圣诞树。

> **TA**　圣诞快乐！树下那份系着红丝带的，是给你的。
>
> **你**　是什么！

<p align="center">
  <img src="src/art/christmas-holly.png" width="24%" alt="冬青圣诞礼盒">
  <img src="src/art/cream-cover.webp" width="13%" alt="奶油红丝带贺卡">
  <img src="src/art/starry-blue.png" width="24%" alt="星夜蓝金礼盒">
</p>

只有贺卡时，点开卡片就能读。有额外礼物时，TA 会递来一只系着丝带的盒子。在支持互动的聊天里，拆开小纸包就可以玩。

## 你平时在哪里聊天？

| 聊天方式 | 选哪个包 | 怎么收到礼物？ |
| --- | --- | --- |
| **ChatGPT 官端** | [云端版](sites/README.md#初次安装) | 需要私有 Sites 和能调用站点插件的云端任务。TA 先在任务对话里邀请你，回应后拆礼物，也可以去私人收件箱。 |
| **其他官端** | [通用版](docs/MCP.md#其他官端) | 先确认平台能定时调用 MCP 并主动发消息。能否直接在聊天里拆礼物，还要看应用支持哪些互动功能。 |
| **自建前端** | [通用版](docs/AUTOMATION.md#自建网站如何选) | 接好后台后送到指定对话。接入聊天回调后，聊到沉重的话题，TA 可以晚一点再送。 |

**想每年都过，或是过农历生日？** 通用版支持每年重复、农历和让 TA 自选节日。云端版按北京时间预约一次公历日期，明年要再约一次。

## 第一次用

**已经拿到 ZIP？** 按文件名找到下面对应的一行，安装说明就在包里，无需访问 GitHub。还没下载的话，从 [v0.2.3 下载页](https://github.com/Adooou-ar/dearly-mcp/releases/tag/v0.2.3) 的 **Assets** 里选一份。

- **云端版**　把 `dearly-chatgpt-sites-0.2.3.zip` 交给能创建私有站点的 ChatGPT，复制[安装指令](sites/README.md#初次安装)。想先看看效果，可以[演练一次](sites/README.md#先演练一次可选)。
- **通用版**　解压 `dearly-mcp-0.2.3.zip`，打开 [`docs/MCP.md` 的安装指南](docs/MCP.md#安装和验证)。自建网站可以先[模拟一次自动送礼](docs/AUTOMATION.md#自建网站如何选)，再接自己的机。

## 约好之后，怎么知道 TA 会来？

比如想在 12 月 25 日收到礼物，提前 3 天准备。你可以这样问。

> 帮我确认一下，12 月 22 日谁会叫醒你准备礼物，25 日你会在哪个对话里找我？只核对已经安排好的事，别告诉我礼物是什么。

**记下日期之后，还要安排自动运行。** 云端版请核对[制作和送礼两项任务](sites/README.md#正式约个日子)。通用版请核对[平台任务或配套后台](docs/MCP.md#检查自动送礼)。只连上 MCP，TA 不会自己醒来。制作时会用到你授权给 TA 的工具和额度。

<details>
<summary>已经装过 Dearly 或「惊喜小盒子」？</summary>

沿用原来的[私有站点](sites/README.md#已经安装过)或[通用版数据库](docs/MCP.md#自己安装后怎样更新并保留礼物)。两版各自保存预约和礼物，不会互相同步。分享时只发原始安装包，保留自己的数据库和私人链接。

</details>

[聊天示例](docs/MCP.md#聊天示例) · [六款包装](docs/APPEARANCE.md#六款预设) · [开发者指南](docs/MCP.md#开发者指南) · [验证记录](docs/VERIFICATION.md)

© 2026 Adooou-ar · 代码和素材仅限非商业使用，分享请保留[完整许可](LICENSE)。
