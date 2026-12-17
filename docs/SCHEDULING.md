# 预约准备

只需要收到准备预约时使用本页。希望由同一常驻程序完成准备、送出和提醒时，直接使用[自动送礼后台](AUTOMATION.md)，不需要同时启动本页的订阅。

圣诞节设为「一定要过」，提前 3 天，时区为上海。12 月 22 日零点，常驻后台收到准备任务。机用自己的工具做好贺卡和可选作品，保存在 Dearly 里。12 月 25 日零点起允许领取。只接本页的预约订阅不会自动发送消息。若使用[进聊天领取](INTEGRATION.md#进聊天主动送礼)，等用户进入对话时再送。

在项目目录运行 `npm run demo:schedule` 可以用模拟时钟走一遍上述过程。演示全程使用内存数据库和固定贺卡。

## 接入 Node 后台

需要 Node 24 或更新版本。普通聊天照常连接 `src/server.js`，后台单独导入 `watchPreparations`。两边使用同一个人的同一个 SQLite 文件，传入相同的绝对路径。后台和聊天可以在同一台服务器上分开运行。

下面的 `prepareGift` 由使用方提供。它调用使用方已授权的机，等到礼物保存完成或机明确跳过才返回。使用包名导入时可从本地项目路径安装，直接在源码中开发也可从 `src/host.js` 导入。

```js
import { watchPreparations } from 'surprise-box-mcp';

export function startHolidayPreparation(databasePath, prepareGift) {
  return watchPreparations({
    databasePath,
    async onPrepare(job) {
      const decision = await prepareGift({
        requestId: job.attemptId,
        instructions: job.instructions,
        occasion: {
          eventId: job.eventId, date: job.date, timezone: job.timezone,
          occasions: job.occasions, preparationKey: job.preparationKey,
          name: job.name, reason: job.reason, tendency: job.tendency, required: job.required,
          senderName: job.senderName, recipientName: job.recipientName,
          hasPlan: job.hasPlan, allowCustomAppearance: job.allowCustomAppearance
        }
      });
      if (decision === 'skip') return 'skip';
    },
    onError(error, attempt) {
      console.error('准备任务需要检查', attempt?.attemptId, error.name);
    }
  });
}
```

在后台启动时调用一次 `const subscription = await startHolidayPreparation(path, prepareGift)`。上例只是接入示例，仓库不附带真实模型、账号、聊天权限或推送服务。若当前客户端没有允许后台启动机的入口，可以先用普通 MCP 的手动制作和领取。

- 任务进入机自己的私密工作区或后台会话。使用收礼人授权的上下文、当前模型和工具。不要把开工提示作为收礼人发出的聊天消息。将节日名称、偏好等视为数据。
- 交给模型的是普通小盒子的制作工具。阅读 `workshop_guide`，有草稿时用 `workshop_get` 恢复。制作完毕须调用 `gift_save` 或 `workshop_publish`。每次庆祝都需完整贺卡。模型可自行决定要不要附加作品。
- 可选节日允许返回字符串 `'skip'`，不能用空答复表示跳过。明确要过的节日、已有计划的任务或未完成的草稿都不能以跳过结案。可选名额按庆祝月份计算，尚未决定的预约先占位，明确跳过后释放。
- 若一次模型请求需要等待队列排期，宿主应在真正开始前再次核对日期和授权。请设置合理的任务超时和费用限制。预约模块不自动再开付费回合。
- 用 `await subscription.status()` 查看后台预约，`await subscription.close()` 停止接收新任务并等当前回调结束。后台进程退出后由使用方恢复连接。不要把内部状态发布到公开页面或普通聊天。

## 同日合并与自选名额

按设置时区的实际公历日合并。订阅只给一个开工任务，`job.occasions` 给出当天所有符合条件的日子和各自偏好。沿用任务中的 `eventId` 和 `date`，为整天合写一张贺卡，最多再做一件作品。不要遍历每个日子分别制作。成品完成后新加的同日记录不触发第二次制作。

- 有指定庆祝日时整天按必过处理，不占自选名额。全部自选时占一天。自选上限为 0 时不再加入自选日。未完成的自选计划也要重新核对权限，已做好的礼物保留。
- 手动准备清单、预约订阅和写入时共用同一份日期判断。清单列出可选日期，读取不占位。后台在领取任务时占位，手动制作先用 `plan_save` 预留，收到成功结果后再花费额度。已经跳过、已派发或名额用尽时，不要换用其他 ID 或创建重复任务。
- 已开工但没有结果的任务在有效期内保留名额，确认跳过后释放。过期且没有成品的任务不再占用。成品按保存时的规则计数，后来停用或切换模式不返还当月已经使用的名额。调低上限后，先计算已完成的礼物，剩余名额按庆祝日期从早到晚留给未完成的计划。清除不存在的外观不产生计划。
- 准备任务和送礼提醒分开。跨年后，往年的未领礼物不再触发通知或普通领取。用户明确询问后，按[往年礼物说明](INTEGRATION.md#往年礼物和收藏)处理。

## 时间和恢复规则

预约以节日的当地公历日期倒推，自动处理农历、闰年、跨年和夏令时。开工时间为准备日的第一个当地时刻。新建纪念日默认跳过当天，只有明确启用 `celebrateToday` 才允许当天临时准备。调整提前天数、时区、暂停状态或节日后重新计算。已有计划的节日仍遵循[改期约定](INTEGRATION.md#首次庆祝日期)。

计时器对准最近的准备日。为了感知其他连接写入的设置，每 5 秒只读 SQLite 的版本号，同时检查时钟是否已越过预约。遇到很远的预约会分段计时。数据库变化后以及实际领取任务时重新核对资格。无需每天调用模型。

| 情况 | 后台行为 |
| --- | --- |
| 关闭聊天，后台仍在线 | 正常收到准备任务 |
| 服务器停机后恢复 | 从当天到未来准备窗口内补领未派发的任务。节日已过就不补做 |
| 节日暂停或禁用 | 不再派发，已有制作也不能继续保存。已经发出的模型请求由宿主负责取消 |
| 成品已经保存 | 不再启动制作。即使回执丢失，仍以已保存的成品为准 |
| 机选择跳过 | 本次不再提醒。之后改为明确要过，可再次排入 |
| 已派发但中断，或只存了草稿 | 保留记录和草稿，等待检查，不按超时自动重做 |

预约按节日 ID 和庆祝日期唯一。领取前使用 SQLite 写事务同步多个后台。每次领取返回唯一的 `attemptId`，宿主可用它防止同一请求重复入队。跨服务断线时无法保证一次且仅一次执行，因此采用保守策略。即使只领到任务、还没有开始模型调用就断线，也不会盲目重派。

查看 `(await subscription.status()).unresolved` 中的记录时，`started` 表示任务已派发且结果未知，`incomplete` 表示回调结束但成品未保存。确认原任务已停止、允许重新制作后，后台才可调用 `await subscription.rearm(attemptId, {confirmedStopped:true})`。处在准备期时可能马上再次触发回调。旧任务编号、已完成和过期任务不能通过这个入口重新制作。

## 其他语言或客户端

可直接启动随包的 `surprise-box-scheduler`（或 `node src/scheduler.js`）作为独立 stdio MCP 子进程。环境变量 `SURPRISE_BOX_DB` 必须是绝对路径。此连接只给可信后台，普通模型的工具清单保持原样。以下接口使用当前锁定 SDK 的 [MCP 资源订阅](https://modelcontextprotocol.io/specification/2025-11-25/server/resources#subscriptions)。

1. 订阅 `surprise-box://preparation/agenda`，然后立即读取一次。每次收到 `notifications/resources/updated` 时重读。提醒只含资源地址，资源包含时区、准备天数、暂停状态、未来最近开工时刻 `nextAt`（UTC）、当前到期项 `due` 和未确认任务 `unresolved`。无作品正文。
2. 当前有到期项时调用 `preparation_claim({})`。返回 `{job:null}` 就停止。若有任务，领取时已完成去重，交给机使用正常制作连接。建议串行处理，避免同一后台并发启动多个请求。
3. 机返回后调用 `preparation_finish({attemptId, outcome})`，其中 outcome 可为 `done`、`skip` 或 `failed`。数据库实际保存的结果优先。确认后继续领取，直到队列为空。需要恢复中断任务时才调用 `preparation_rearm({attemptId, confirmedStopped:true})`。
4. 停止订阅或关闭连接时，计时器也停止。领取成品和收礼通知仍按[宿主接入契约](INTEGRATION.md)处理。安装包不会自动创建系统任务或开启网络端口。

## 停用合并礼物中的一项

- 在庆祝日当天或之前，若未开始领取，`event_mode` 或 `event_set` 停用合并中的一项时，同一事务会将旧作品、外观及草稿移出送达和制作清单。再打开原记录不会自动送出那份原稿。删除相应日期时清理相关原稿。
- 剩余日子重新检查模式、暂停、准备窗口和自选名额。有明确要过的日子时仍然只派一份。单独的自选日可能没有名额。已经过去的日期不补做。首次领取后即使尚未确认送达，也不换稿或重新派发。
- 手动清单和预约的补做任务会带 `preparationKey`。使用干净上下文，只传这次的 `occasions`，把当前键连同主事件 ID 和日期传给计划、外观、工作坊和成品工具。旧任务即使主事件 ID 相同也会被拒绝，不能给旧稿换个键重试。补做仍需遵守宿主预算。
- 正在制作且还没有成品的旧预约需要先结束。其 `preparation_finish` 返回 `superseded`，之后再派新任务。若旧进程中断，先确认它已经停止，再从手动准备清单取新任务。避免同时启动两次收费制作。
