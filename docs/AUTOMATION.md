# 让 TA 提前准备，节日当天送到聊天里

如果你只是使用聊天应用，先把这句话发给 TA。

> 请用小盒子的 `automation_status` 查一下，自动准备、自动送礼和手机提醒各自是否接好了。告诉我时区和提前天数，不要透露礼物。如果有哪一步还得我自己做，也告诉我。

`online` 表示过去 90 秒内见过配套程序。`preparation`、`delivery`、`push` 表示已配置的三种能力。`paused` 优先。`notifications` 只反映用户选择，设备权限还要在应用里检查。这里查不到平台原生任务、旧版自建调度或远端模型余额。后台刚掉线时状态可能短暂滞后。

## 官端

仓库现名为 Dearly。沿用原有的包名 `surprise-box-mcp`、工具名称、环境变量和数据库目录。现有服务不用改名。

**使用 ChatGPT Sites 云端包时，请直接按[私有站点指南](../sites/README.md)安装和预约。** 站点使用自己的插件、收件箱和数据库。下面的本地和远程接法用于通用 MCP 包，和 Sites 版的工具名称、授权与存储位置都不同。

**Claude 暂未验证。** [Cowork 的定时任务](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork)各自开启会话，需要审批的工具可能暂停或被跳过。客户端支持[互动连接器](https://support.claude.com/en/articles/13454812-use-interactive-connectors-in-claude)也不等于这套礼盒已经通过实测。请先用独立测试库确认任务能读写、结果发往哪里、收礼人能否亲手拆开。不要把 ChatGPT Sites 的安装包或私人收件箱地址填进 Claude。

**本地接入。** 在支持本机 STDIO 的 ChatGPT 桌面端，可以直接连接本机脚本。先按 [桌面端只读测试](MCP.md#桌面端和网页端有什么区别)确认任务也能使用工具。执行本地任务时，电脑保持唤醒，桌面应用保持运行。可以要求结果回到当前聊天，实际去向以[任务配置和执行记录](https://learn.chatgpt.com/docs/automations?surface=app)为准。

**远程接入。** [ChatGPT 网页端](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)和 [Claude 的远程连接](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)需要能访问并验证身份的服务。GitHub 仓库网址和电脑上的脚本路径都不能直接当服务地址。若通过安全通道访问本机，通道和本机都要在线。若全部运行在常开的服务器上，日常聊天的电脑可以关机。本项目没有替你托管账户或数据。

1. 先连接自己的服务。用 `settings_get` 和 `events_list` 核对所用日历、时区、`prepareOn` 和 `nextDate`。确认客户端允许必要的写入工具。
2. 有平台任务功能时，先验证那个任务能否调用这条连接、授权写入和私下工作。能用再按这两个日期分别安排一次准备和一次提醒。只做一组，不要与已经运行的自动后台重复。日期、时区或提前天数变化后，要同步修改平台任务。
3. 若平台需要逐次确认、会公开工具参数或会把工作内容发回聊天，先考虑是否接受剧透。无法私下制作时，进入准备期自己说「请用小盒子准备最近那个日子的礼物，存好后别告诉我内容」。节日当天说「把今天的小盒子拿出来，我想自己拆」。
4. [ChatGPT 的任务](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt)可以在指定时间前后约五分钟启动。[Claude Cowork 的任务](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork)各自开启独立会话。账号、工具权限和任务能力因平台而异。连上小盒子不会自行创建平台任务，也不代表能以 TA 的身份往任意旧对话写消息。

可用的任务提示示例，日期由你在平台界面设置。先确认工具清单和实际权限，再启用任务。

- **准备日**　「核对小盒子设置及准备清单。仅为本次约好的节日工作，找不到对应准备任务或已有后台接手就停止。用自己的工具私下准备，把完整贺卡和可选礼物保存好。不要在回复里贴出作品、计划或礼物正文。」
- **庆祝日**　「请先看现在是否方便。合适时用 gift_present 展示已到期的封面，让我自己拆。没有礼物就不要假装已经准备好了。不要替我确认送达。」

## 自建网站如何选

| 你的应用 | 接法 |
| --- | --- |
| 已有常驻 Node 服务，能调用原来的机 | 在网站启动时调用一次 `startAutomation`。 |
| 其他语言后端或想独立运行 | 启动配套程序 `npm run worker`，由网站实现下面的两个私有接口。 |
| 只有浏览器里的静态网页，关页后没有程序运行 | 可手动使用已连接的 MCP。要离线工作，还需一个常开的进程和可以写入对话的服务。 |
| 只需要连接官端工具 | 在已有鉴权网关后挂载下方的远程处理器。 |

先按[通用版指南](MCP.md#安装和验证) 安装 Node 24+ 及依赖。试运行 `npm run demo:auto`，它用临时数据库和模拟时钟演示一次圣诞节，不调用模型、不发通知。

### 接入 Node 后台

使用包名导入时先从本地路径安装本项目，在项目源码里可直接导入 `./src/host.js`。下例的 `site` 是接入方自己的程序。首次授权时由网站选择已登录用户的机与对话，并确认允许的记忆、工具、模型和额度。一个数据库只绑一组身份和对话。小盒子用摘要核对绑定，错误配对会阻止启动。不要使用最近打开的对话作为默认地址。

```js
import { startAutomation } from 'surprise-box-mcp';

export function startFor(site, binding) {
  return startAutomation({
    databasePath: binding.databasePath,
    target: {companionId: binding.companionId, conversationId: binding.conversationId},
    async onPrepare(job, {target, signal}) {
      // 只把授权资料交给 TA 的私密工作会话，不写入收礼人的对话。
      return site.preparePrivately({target, job, signal, requestId: job.attemptId});
    },
    async saveOnce(message) {
      // 以 (conversationId, id) 为唯一键。数据库提交成功或同一条已经存在才返回 true。
      return site.insertAssistantAttachmentOnce(message);
    },
    isOnline: () => site.isChatVisible(binding.conversationId),
    notify: notice => site.sendPrivatePush(notice),
    onError: (_error, context) => site.reportFailure(context?.phase)
  });
}
```

- 机可以在同一个人的 MCP 数据库里调用 `gift_save` 或 `workshop_publish`，随后返回 `{greeting}`。若应用只会调用模型 API，则由后端校验并返回 `{greeting,card,kind,content,appearance}`，小盒子会代为保存这一份。两种方式任选其一。后者的 `card` 必填，其他字段可选，`kind` 默认 `card`。对直接返回 JSON 的模型，请使用网站自己的结构化输出指令，仅取任务中的节日资料，不要求它调用不存在的工具。
- 保留 `job.occasions` 和 `preparationKey`。遵守[合并与补做](SCHEDULING.md#停用合并礼物中的一项)规则。只有自选且没有计划的日子才可以返回字符串 `skip`。无法确定是否产生费用时，不自动再调用模型。
- 网站收到 `{target,id,role:"assistant",time,greeting}`。时间是 Unix 毫秒。消息只保存短句和礼物 ID，短句不合适或缺失时用默认文案。网站应验证绑定，并通知已打开的聊天刷新。发送后，授权客户端用 `worker.readGift(id)` 获取已送出的作品。只有点开礼盒或单独的贺卡时才调用 `worker.markOpened(id)`。预加载不算拆开。互动 HTML 放在 [受限 iframe](INTEGRATION.md#互动礼物布局) 中。
- 业务没有推送服务时，省略 `notify`。通知供应商接受后返回 `true`，用礼物 ID 去重。离线消息不依赖推送。提醒默认关闭，开启后按日历时区 08:00 至 23:00 前发送，已经在线、已经拆开或关闭提醒会抑制提醒。
- 网站关闭时 `await worker.close()`。上线前由服务管理器保证常驻和重启。普通 MCP、创作会话与配套程序应指向同一绝对路径，SQLite 使用本机持久磁盘。不要另起旧版预约、领取或通知轮询。

### 让正在聊天的机选择时机

在原本的聊天轮次开始和结束时各调用一次。页面开着与正在交流分开判断。全程不必把聊天记录交给小盒子，也不用开新模型回合。

```js
const turn = worker.beginTurn();
try {
  const reply = await site.answerCurrentTurn({mayOfferGift: turn.pending});
  await site.persistReply(reply);
  worker.endTurn(turn.turnId, turn.pending ? reply.giftTiming : undefined);
} catch (error) {
  worker.endTurn(turn.turnId, turn.pending ? {decision:'wait'} : undefined);
  throw error;
}
```

让机在 `turn.pending` 为真时，私下返回 `{decision:'send', greeting:'…'}` 或 `{decision:'wait'}`。适合时等当前轮完成再留 3 秒衔接，沉重话题默认缓 30 分钟，拿不准缓 10 分钟。后续轮次可更早放行或继续推迟。临近零点刚结束的普通对话有短暂缓冲。没有开启过聊天时直接按时送出。

工具型聊天也可仅在受信的普通聊天进程设 `SURPRISE_BOX_CHAT_TIMING=1`，将 `delivery_timing` 放进该聊天的白名单。本轮有待送礼物时，把 `turnId` 放在当前轮的私有上下文中。机用这个工具表达意愿，最后由网站调用 `worker.endTurn(turn.turnId)`。制作进程不授予此工具。失效的轮次不能干预新一轮。异常中止后有超时保护。

### 网站已有 API 后端

用网站的服务管理器启动 `npm run worker` 或包内的 `surprise-box-worker`。将以下配置放在程序的私有环境，切勿放入前端代码。这里的令牌仅用于访问网站自己的接入接口，模型密钥继续由原网站管理。

| 环境变量 | 示例或用途 |
| --- | --- |
| `SURPRISE_BOX_DB` | 与普通 MCP 相同的绝对数据库路径 |
| `SURPRISE_BOX_COMPANION` | 已授权的机的固定 ID |
| `SURPRISE_BOX_CHAT` | 目标对话的固定 ID |
| `SURPRISE_BOX_HOST` | 网站内部接口前缀，例如 `https://chat.example.org/internal/surprises/`。只允许 HTTPS 或本机回环地址。 |
| `SURPRISE_BOX_HOST_TOKEN` | 网站签发的服务端专用凭证，绑定该用户和目标对话 |
| `SURPRISE_BOX_PUSH` | 可选，设为 `1` 才调用通知接口 |

小盒子向此前缀发送 JSON POST，附带 `Authorization: Bearer …` 和 `Idempotency-Key`。网站必须验证凭证和绑定，拒绝跨用户操作。它们是网站适配接口，不能直接把前缀指向模型供应商。

| 路径 | 请求体 | 成功响应 |
| --- | --- | --- |
| `prepare` | `{target,job}`，用 `job.attemptId` 去重 | 返回上面的贺卡对象、已存好的 `{greeting}` 或允许跳过时的 `{skip:true}` |
| `deliver` | 与 `saveOnce` 相同，用礼物 ID 去重 | 落库后返回 `{persisted:true}`。正在聊沉重的话题且确定没有写入时，可返回 `{persisted:false,deferMinutes:15}`，允许 1 至 60 分钟。不要把暂缓缓存成永久结果。 |
| `notify` | `{target,giftId,message}` | 供应商接受后返回 `{accepted:true}` |

可以由网站的普通 MCP 连接在用户拆礼物时调用 `collection_get`，不要把 HTML 或贺卡正文放进模型历史。推送前网站也应检查设备在线状态和是否已拆，纯 HTTP 接法由网站负责这个判断。

### 给官端提供远程 MCP

```js
import { createRemoteHandler } from 'surprise-box-mcp';

app.all('/mcp', createRemoteHandler({
  async authorize(req) {
    const person = await site.verifyMcpAccess(req);
    if (!person) return null;
    return {databasePath: site.privateDatabaseFor(person)};
  }
}));
```

这段代码只提供 Streamable HTTP 处理器。它没有自带账户、OAuth 服务或公网地址。由网站提供 HTTPS、授权发现和登录、限流、请求大小限制与按用户隔离。使用服务端核验的身份映射数据库。没有授权拒绝请求。默认拒绝带 Origin 的请求，有需要时显式指定可信的 `allowedOrigins`。远程连接不开放本地文件工作区、后台调度、时机工具和送达回执。官端显示卡片不等于网站已写入聊天记录。

### 故障和恢复

- 日期或时区变化会触发重算。准备与送礼分别计时，后台只检查数据库变化，不按天调用模型。服务离线或设备休眠会延迟执行。恢复后在准备期内补办未派发任务，并补送本年已做好且符合条件的礼物。跨年只在用户要求时查找。
- 停用保留礼物，不再派送。合并礼物中某项被停用时，没开始领取的旧稿会收起，剩余日子按原规则重新判断。彻底删除仍需先预览并确认。
- 领取后有 5 分钟租约。写入失败不回执，租约到期沿用相同 ID 和写入时间重试。跨系统防重依赖网站存储层的唯一约束。制作失败与送达重试分开，超时不重复购买模型回合。不要因只看到一个封面就确认已经送达。
- 后台无法直接唤醒服务商的任意官端对话。没有对话写入能力时明确显示手动领取。关闭通知照常送，暂停小盒子则停止派发和推送。
