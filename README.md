# 惊喜小盒子 · Surprise Box MCP

让 AI 伴侣记住日子，提前保存秘密计划，送出贺卡和互动礼物。通过聊天设置，独立于任何前端。

可以直接告诉伴侣「收礼人叫阿宁，你的贺卡请署名小满」。`settings_set` 的 `recipientName` 和 `senderName` 都可选，传 `null` 清除。设置了落款后，贺卡末行必须单独写这个名字。新设置不改旧礼物。

互动礼物支持自适应、沉浸式和阅读式布局。同一件作品从编辑到完成，优先保持窗口大小稳定。见[制作说明](docs/CRAFT_GUIDE.md#互动与设备)和[客户端接入](docs/INTEGRATION.md#互动礼物布局)。

**可选的预约准备功能已随包提供。** 默认提前 3 天，到准备日才提醒后台把任务交给伴侣。聊天和制作使用普通 MCP 连接，常驻后台通过单独的 MCP 连接订阅预约。宿主负责启动自己的伴侣、送达和推送。

## 安装

需要 Node.js 24 或更新版本、npm 和仓库读取权限。首次安装时在终端运行以下命令。

```sh
git clone https://github.com/Adooou-ar/surprise-box-mcp.git
cd surprise-box-mcp
npm ci
npm run demo:schedule
```

将下方配置加入支持本地 stdio MCP 的客户端。把两个示例路径换成自己的绝对路径，数据库放在仓库外的私人目录。

```json
{
  "mcpServers": {
    "surprise-box": {
      "command": "node",
      "args": ["/absolute/path/surprise-box-mcp/src/server.js"],
      "env": { "SURPRISE_BOX_DB": "/absolute/private/path/surprise-box.sqlite" }
    }
  }
}
```

Windows JSON 路径可使用 `C:/...`。客户端配置格式可能不同，请按其说明填写 command/args/env。
默认数据库为用户目录下 `.surprise-box/box.sqlite`。一人一个数据库；同一个人的准备进程和聊天进程使用同一路径。
数据库保存私人内容，不提交 Git。stdio 不开放网络端口；尚不提供远程 HTTP/OAuth 或 npm 注册表发布。

连接后可以说「用小盒子读取设置和节日列表」。能看到时区、提前天数和节日安排，就说明普通连接已生效。更新时保留原来的数据库路径，在仓库目录运行 `git pull --ff-only` 和 `npm ci`，再重连 MCP。已接入预约的宿主也要重启订阅。

## 预约准备

安装步骤中的 `npm run demo:schedule` 用内存数据库模拟 12 月 22 日开工、25 日领取。演示不调用模型、不发通知，也不改个人设置。

需要在聊天关闭时提前制作，请在运行中的宿主后台接入 [预约准备](docs/SCHEDULING.md)。包内的 `watchPreparations` 会启动专用 MCP 连接，收到到期提醒后调用宿主提供的 `onPrepare`。只装普通聊天连接时，可以使用设置、手动制作和领取。后台停止期间不会制作，重连时可补办仍在准备期内的任务。

## 和伴侣说什么

- “圣诞节要过，万圣节不过，剩下你挑。”
- “以后提前三天准备礼物。”
- “我的生日是公历 8 月 12 日。”
- “把今天记作我们的纪念日。”（默认从下一次开始；如果想当天体验，明确说“今天也想过一次”。）
- “不用通知我；我来的时候给我。我的时区是 Asia/Shanghai。”
- “最近先暂停惊喜。”
- “允许你自己调整礼盒配色和贺卡装饰。” / “礼盒外观只用预设，不用自己制作。”
- “看看现在的设置和节日安排。”

工具会持久保存结果；自然语言解释由宿主模型完成。初始全部内置节日为 auto，通知关闭，准备窗口3天，自选节日每月最多2次；明确要过的节日不受这个自选上限影响。提前天数仍可通过聊天设置；更新程序不会覆盖已有安装保存的个人设置。
`allowCustomAppearance` 默认关闭，开启仅允许后续礼物使用伴侣自制外观，不立即发起创作。使用已有工具完成后，在发布礼物前调用 `gift_appearance_save`；不支持自制图片的客户端可使用预设。外观与每份礼物一同保存，已领取/收到的礼物不受后续开关影响。见 [外观约定](docs/APPEARANCE.md)。更新已有安装后需重连 MCP 加载新字段和工具。
农历闰月须明确指定，农历不存在的日期当年跳过；公历2月29日仅闰年匹配，不自行补到28日。
新建纪念日默认跳过当天，按设置时区保存并复述首次庆祝日期；未来日期从最近一次开始。普通改名或调整偏好不会把日期往后推，已有纪念日和礼物保留原安排。时间紧时优先准备贺卡，额外礼物由伴侣决定，不强制赶制复杂作品。

## 礼物

每次都有非空贺卡，可附 text 或 html。HTML 支持保存互动小圣诞树、回忆空间、小游戏等任意作品内容，**服务器不生成、执行或托管它**。
创作由伴侣使用当前客户端已有的工具完成；图片可通过下述工作坊导入并打包，音频及其他附件暂不提供管理。
节日只影响倾向，不固定模板。作品由模型实际创作，不是服务器预置贺词。

较复杂的互动礼物可以使用 **制作工作坊**：保存构思与完整贺卡 → 自己用已有工具制作 → 保存素材和 HTML 草稿 → 自检、修改 → 发布。中间步骤保存在 SQLite，未发布草稿不会被领取；修改作品时默认保留完整贺卡。伴侣自行决定是否用生图、预览等能力，不需要另一个助手供图或审核。没有这些工具时，也可以用已有能力完成礼物。

项目附带 [surprise-gift-maker skill](skills/surprise-gift-maker/SKILL.md) 和 [制作指导](docs/CRAFT_GUIDE.md)。支持 skills 的客户端可以加载该文件，其他客户端可让模型先调用 `workshop_guide`。安装不会自动启用后台订阅、安装生图或浏览器工具，也不会自行发起付费模型请求。普通贺卡仍可直接通过 `gift_save` 保存。

`workshop_asset_add` 可导入图片文件，`workshop_draft_save` 可导入 HTML 文件。默认文件目录为数据库所在目录下的 `files/`，可用 `SURPRISE_BOX_FILES_DIR` 指定伴侣工具和 MCP 都能访问的专用目录。文件不在同一台机器时，路径不会自动共享。详见 [工作坊接入](docs/WORKSHOP.md)。更新后需重连 MCP，让客户端加载新增工具。

## 开发与验证

```sh
npm run check
npm test
npm pack --dry-run
```

使用官方 [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk/tree/v1.x)、[lunar-javascript](https://github.com/6tail/lunar-javascript) 和 Node SQLite。
SQLite 在部分 Node 24 版本会输出实验性提示到 stderr，不影响 MCP stdout。
当前保留私有开发状态；开源许可证与公开发布另行确认。
