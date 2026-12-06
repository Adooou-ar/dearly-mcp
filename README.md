# 惊喜小盒子 · Surprise Box MCP

让 AI 伴侣记住日子，提前保存秘密计划，送出贺卡和互动礼物。通过聊天设置，独立于任何前端。

**状态：0.1.0 可运行的 MCP 核心。不是安装后即可自动唤醒任意 AI 的完整托管服务。**
尚未接入小家生产聊天、通知供应商或后台模型。宿主需要按 [集成说明](docs/INTEGRATION.md) 接上主动准备和送达。

## 安装

需要 Node.js 24 或更新版本。克隆本仓库后在项目目录运行：

```sh
npm ci
npm test
```

在支持本地 stdio MCP 的客户端中添加（路径替换为自己的绝对路径）：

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

## 和伴侣说什么

- “圣诞节要过，万圣节不过，剩下你挑。”
- “我的生日是公历 8 月 12 日。”
- “不用通知我；我来的时候给我。我的时区是 Asia/Shanghai。”
- “最近先暂停惊喜。”
- “看看现在的设置和节日安排。”

工具会持久保存结果；自然语言解释由宿主模型完成。初始全部内置节日为 auto，通知关闭，准备窗口14天，自选节日每月最多2次；明确要过的节日不受这个自选上限影响。
农历闰月须明确指定，农历不存在的日期当年跳过；公历2月29日仅闰年匹配，不自行补到28日。

## 礼物

每次都有非空贺卡，可附 text 或 html。HTML 支持保存互动小圣诞树、回忆空间、小游戏等任意作品内容，**服务器不生成、执行或托管它**。
创作依赖接入的模型；图片、音频可由宿主能力制作，第一版尚无附件上传管理。
节日只影响倾向，不固定模板。作品由模型实际创作，不是服务器预置贺词。

## 开发与验证

```sh
npm run check
npm test
npm pack --dry-run
```

使用官方 [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk/tree/v1.x)、[lunar-javascript](https://github.com/6tail/lunar-javascript) 和 Node SQLite。
SQLite 在部分 Node 24 版本会输出实验性提示到 stderr，不影响 MCP stdout。
当前保留私有开发状态；开源许可证与公开发布另行确认。
