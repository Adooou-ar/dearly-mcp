# 宿主接入契约

**希望聊天关着也能送达时，请先看[自动送礼后台](AUTOMATION.md)。** 一套后台同时处理准备和送达，使用独立的提醒记录。下文的预约订阅、进聊天领取和通知列表仍适用于旧接法。请为同一数据库选择一种接法，避免两个程序争抢同一份礼物。

## 聊天设置和按需接入

设置工具适用于所有通用版接法。下方第 2、3 项是独立接入准备和领取的方式。已接 `startAutomation` 或 `npm run worker` 时，直接看[如何显示已送达的礼物](#自建前端显示已送达的礼物)。

1. 聊天设置通过 `settings_get`、`settings_set`、`events_list`、`event_set`、`event_mode` 完成。删除用 `event_delete`，先预览范围再确认。仅按用户要求修改，有歧义先核对，保存后复述结果。自制外观和自主纪念日分别由 `allowCustomAppearance` 和 `allowAutonomousAnniversaries` 控制。二者都默认关闭。自主记录今天使用下方的专用工具。
2. **后台准备**。在常驻后台接入 [预约模块](SCHEDULING.md)，每次启动订阅一次，收到已领取的任务后把节日资料和用户授权的记忆交给机。celebrate 必须准备，auto 可跳过。用户暂停或禁用后会阻止继续制作和送出。保留普通 `preparation_list` 供主动查看或手动准备，避免同时用另一套扫描逻辑自动开工。
3. **聊天进入/在线送礼**：宿主调用 delivery_claim；结合当前语境呈现贺卡和礼物。将 gift.id 用作聊天消息的唯一键，先持久保存消息，再 delivery_ack。若保存失败不 ack，5分钟后可重领。租约过期需要重新领取。不能宣称跨系统 exactly-once；宿主的唯一键去重是必要部分。

不需要每天调用模型查日期。预约连接只负责按时提醒，制作由宿主启动。安装 MCP 不会自动创建系统定时任务。已准备的礼物错过当天仍能领取，跨年后只在用户主动问起时查询。尚未准备且已错过日期的节日不会自动补造。

较复杂的互动礼物可采用 [制作工作坊](WORKSHOP.md)。让机在自己的现有会话中选择并使用已有工具，制作、自检、修改后保存；不强制另开模型回合，也不等待外部助手供图或审批。它保留每步进度及独立贺卡，未发布的草稿不会进入领取队列。宿主仍负责调度、通知和展示；小盒子不提供生图或浏览器工具，也不会替机调用其他 MCP 的工具。

客户端的工具访问授权仍然适用。无交互准备任务应在实际会话中预先核对连接、数据库和必要写入权限；只看见工具列表不足以证明能够保存。在 Codex 中可按用户授权为指定 MCP 工具设置 `tools.<tool>.approval_mode`，限定到个人独立数据库和必要工具，参见 [官方 MCP 配置](https://learn.chatgpt.com/docs/extend/mcp)。保留真实的工具读写标记，不将写入工具伪装成只读。宿主应留存工具失败信息，并以数据库中的完整礼物作为成功条件，不能仅凭模型最后一句话报告准备完成。

## 自主添加纪念日

更新后重连普通 MCP。用户明确同意时，通过 `settings_set` 打开 `allowAutonomousAnniversaries`。在正常聊天中，机可根据今天真实发生的事调用 `anniversary_add_today`，仅传 `name`（1 到 100 字符）和 `reason`（1 到 200 字符的简短缘由）。不传聊天原文、隐私细节、日期、模式或 ID。需要时请用户确认。此开关不授予读取其他记忆的权限。

服务在一次写事务内检查授权和暂停状态，按当前时区记公历今天，生成 ID，置为 `auto`。返回 `{created,event}`。事件含 `origin: "autonomous"`、`recordedOn`、`reason` 及下一个周年的 `firstCelebrationDate`。名称按 NFKC 规范化、去空白、忽略大小写比较。同日同名的有效自主记录重试返回原记录，其他同名冲突（包括禁用记录）拒绝。不要换名重试。

复述新增的日子和首次可选日期，不承诺必过。用户可在 `events_list` 查看，用 `event_mode` 停用或改变庆祝方式，或通过 `event_set` 修改名称、缘由等。略去 `reason` 保留旧值，传 `null` 清除。关掉授权不会自动停用已存的纪念日。缘由只作资料处理，准备任务按需读取 `job.reason`，不在通知中展示。

普通 stdio 连接不能辨认用户和模型的身份。宿主应只在用户明确要求时放行 `settings_set`、`event_set`、`event_mode` 和 `event_delete`，防止模型自行开启权限或绕道写入。在获准的聊天中只放行专用工具做自主添加，后台制礼不授予任何节日、删除或设置写权限。不要把工具说明当作鉴权。

## 修改心愿和删除日子

新增 `event_set` 时传完整名称、日期、历法和模式。修改时只传 ID 和明确变更的字段。未传的 `tendency`、`reason`、闰月标记、日期和模式均保留。心愿是创作参考。读取列表时 `nextDate` 表示含今天在内的下一个有效公历日，停用时省略。它和首次日期都不表示一定有礼物。

删除限定为用户主动发起的操作。禁止后台制礼和无交互会话调用 `event_delete`。

1. 只传 `id` 预览。告诉用户日期名称、受影响的未领礼物或计划、已经收到的数量、已收起的原稿数量 `withdrawn`、合并日期，以及是否仍有任务在运行。需要时先停止相关制作。
2. 说明删除会移除整份未领合并礼物、相关草稿和预约，其他日期记录仍保留。询问已收礼物要保留还是一并删除。只想暂时不过时用 `event_mode`。
3. 获明确同意后才传相同 `id`、预览返回的 `confirmation` 和 `history`。选 `keep` 保留已收的原文和外观，选 `erase` 删除关联的整份收藏。数据有变动时重新预览。确认值校验范围是否变化，用户身份和批准动作由宿主核实。

删除操作覆盖本数据库里的事件、缘由、计划、草稿、关联外观、预约和选中的礼物。内置节日会记录一个不再初始化的标记。保留的原文仍可能包含日子相关的信息。外部会话、备份和导出文件由用户自行管理。不要声称可以从磁盘和所有历史备份中抹除内容。

## 进聊天主动送礼

`watchPreparations` 只管准备。主动送礼可以在聊天应用的打开会话、从后台恢复、恢复连接、在线跨过设置时区的零点时调用。若今天的礼物稍后才制作完成，保存成品后也可以在用户仍在线时触发。只在适合送礼的当前对话中触发，每次最多送一份。手机推送另接，查询礼物不必唤醒模型。

```js
import { deliverOnChat } from 'surprise-box-mcp';

// client 是这个机的普通 MCP 连接。messages 是应用自己的持久消息存储。
export async function onChatReady(client, messages, chatId) {
  return deliverOnChat({
    async call(name, args) {
      const result = await client.callTool({name, arguments: args});
      if (result.isError) throw new Error(result.content[0].text);
      return JSON.parse(result.content[0].text);
    },
    async saveOnce({id, cover, gift}) {
      // 该接口由应用实现。以 gift.id 为唯一键，已写入同一礼物时也返回成功。
      await messages.insertGiftIfAbsent({chatId, id, cover, privatePayload: gift});
      return true; // 仅在已经持久保存或核实同一条消息存在后返回 true
    }
  });
}
```

先确认当前用户、机、数据库和会话配对正确。密封消息只渲染 `cover` 中的 PNG。把 `privatePayload` 与模型可见的消息分开，点击后在本机读取。已收到的也可以直接用收藏 ID 重新展示。写入失败时不要确认，客户端可在五分钟后重试。若确认失败但消息已保存，按原 ID 去重。函数不会发起网络推送、调用模型或在未接入的应用里插入消息。

## 在对话中发礼盒

- 用户在线时，机可以调用 `gift_present({})`。它只取今年、已到期、未被领取占用的第一份，返回一句提示、一个 PNG 和 `structuredContent.giftId`，不会启动领取、写消息或确认送达。重看已收礼物时用 `gift_present({collectionId})`。
- 支持 [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview) 的客户端通过 `_meta.ui.resourceUri` 读取当前资源（本版为 `ui://surprise-box/gift-v7.html`），保留完整的 `content`、`structuredContent` 和 `_meta['surprise/packaging']`。组件会根据 `solo` 显示单张卡片或礼盒。封面不包含正文。缺少包装素材时可以在阅读界面切换作品。点击后按指定 ID 调用 `delivery_claim({giftId})` 或 `collection_get({giftId})`。停用、补做换 ID 或过期后，旧封面不会自动打开另一份。只有图片或文字时等用户明确要拆，再由机完成相同操作。
- 上述组件调用不会自行确认送达。应用需要保存聊天并处理回执才能自动收藏。直接接入应用的 `deliverOnChat` 与只展示未领封面的 `gift_present({})` 是两种路径，同一份礼物不要同时走两条。已经通过前者确认送达的，用 `collectionId`。
- 只有点开小纸包才加载 HTML 作品。需要客户端允许嵌套的隔离 iframe 运行内联脚本。若无法启动，保留贺卡和返回入口。同一组件在切换卡片时保留游戏进度，销毁或换礼物时移除作品。文字作品和贺卡始终按纯文字显示。

## 自建前端显示已送达的礼物

如果应用已经能直接渲染 MCP Apps，已送达的消息使用 `gift_present({collectionId: id})` 即可。没有这种能力时，可使用下面的浏览器组件。它只负责显示，不会调模型、发消息或主动领取未送达的礼物。

1. 后端从 `surprise-box-mcp` 导入 `viewerSource`，把 `viewerSource()` 作为可信静态模板提供给前端。不要传入模型生成的 HTML，也不要把个人礼物拼进模板。
2. 用当前登录用户和聊天绑定验证每次读请求。送达回执成功后，用 `worker.giftPreview(id)` 取封面。点开时才用 `worker.readGift(id)` 读正文，成功后再调用 `worker.markOpened(id)`。两次请求都只允许访问这段聊天已收到的礼物，禁用共享缓存。
3. 在消息下方预留容器，把接口接到下面的示例。`api` 代表你自己网站的已鉴权请求。页面卸载或消息换绑前调用 `unmount()`。

```js
import { mountGift } from 'surprise-box-mcp/src/mount.js'

const unmount = mountGift(container, {
  template: await api.viewerTemplate(),
  preview: await api.giftPreview(message.id),
  readGift: id => api.openGift(id)
})
```

自建后端通过本地或远程 MCP 读取时，从 `tools/list` 找到 `gift_present` 的 `_meta.ui.resourceUri`，用 `resources/read` 取可信服务返回的 `contents[0].text` 作为模板。封面使用 `gift_present({collectionId: id})` 的完整结果。点击时调用 `collection_get({giftId: id})`，确认成功后将 `content` 里第一段文字解析为 JSON，返回礼物对象给 `readGift`。不要把通用工具调用权限传给页面或互动作品。

## 往年礼物和收藏

`delivery_claim({})` 只领取本地公历今年已到期的礼物。跨年后不主动读取旧礼物。用户主动问起往年未领的礼物时，调用 `past_gifts_list({userRequested:true})` 获取日期和 ID，再按用户想看的那份调用 `delivery_claim({pastGiftId})`。同样遵循暂停、停用、五分钟租约和回执要求。已开始领取的礼物在重试时不可换内容或外观。

`collection_list` 和 `collection_get` 查询已确认送达的收藏，包括往年作品。普通 MCP 工具调用不代表客户端已经将礼物写入聊天。不要把已读工具返回值当成回执。合并后的礼物只有一份。停用时的处理见[补做规则](SCHEDULING.md#停用合并礼物中的一项)。

## 首次庆祝日期

新建 event_set 默认跳过用户时区的当天，保存下一次有效日期为 `firstCelebrationDate`（公历 YYYY-MM-DD）。例如 2026-12-06 新增公历 12 月 6 日纪念日，首次日期为 2027-12-06；当天新增 12 月 7 日，则为 2026-12-07。农历和 2 月 29 日按真实历法找下一次，不简单加一年。

只有用户明确要求当天庆祝或试玩，宿主模型才传 `celebrateToday: true`；事件必须匹配设置时区的今天。该参数是本次设置指令，不作为永久开关保存；普通修改不会撤销这次例外，也不会重新推迟首次日期。用户先保存后又明确要求今天庆祝，可对同一事件再调用 event_set 并传此参数。

设置完成需向用户复述返回的首次日期。mode 为 auto 时，只说从该日期起可由机选择，不能说一定会送礼；disabled 仍不准备或送出。临近日期没有硬性提前量，贺卡仍必备，额外作品按时间和心意决定。

preparation_list 不列出首次日期之前的发生日，plan_save / gift_save 会拒绝为其保存，领取与通知也受相同限制。可提前制作首次日期当天的礼物，无需等到该日才开始。旧数据库中没有此字段的事件保持旧安排；不迁移或取消已存礼物，普通改名、模式、偏好更新也保留旧安排。

## 主动通知

下面是旧版的未领提醒。完整后台通过 `notify` 回调在消息存好后处理提醒，不再依赖这张列表。

仅在用户打开通知开关、未暂停且礼物到期后，notification_list 才返回不剧透的通知候选。
宿主负责安静时段、在线状态、实际推送渠道及点击后打开聊天。用户已在线时应先走聊天领取，不另推送。
通知发送成功后 notification_ack；用 giftId 作为推送供应商幂等键。若供应商不支持幂等，网络失败重试可能重复通知，不应声称完全防重。
点击通知和用户自行进入聊天都走同一个 delivery_claim 流程，不依赖通知点击作为领取前提。

### 手机端离线模拟

运行 `npm run demo:mobile` 查看一次完整演示，或用 `node --test test/mobile.test.js` 复测。示例用内存里的模拟通知栏、推送服务和聊天收件箱，访问真实小盒子逻辑。单独的 stdio 测试会断开并重新连接测试数据库。测试不依赖小家、模型、手机或外部推送服务。

后台需要在合适的时机查询 `notification_list`。预约订阅只在准备阶段通知后台，不会在领取日替应用推送。应用应核对手机授权、安静时段、在线状态，点击时进入聊天并重新领取，不从通知正文恢复礼物。模拟服务以 `giftId` 去重，聊天中的消息也按同一 ID 去重。真实推送的去重能力由接入方验证。

接好手机端后，仍需在目标设备上检查系统授权、锁屏预览、应用在后台或退出时的送达、点击冷启动和跳转、断网恢复。回执只说明推送服务接受了请求，不能证明通知已经显示或被用户看见。

## HTML 礼物安全与展示

content 是不可信文档，而不是宿主页面代码。不得插入主页面 innerHTML、使用 eval 或开放 Node 权限。
宿主需要在独立受限来源/沙箱中展示：不开放同源权限、顶层导航、弹窗、下载或表单；默认阻断网络访问和外部资源；必要的脚本仅在隔离框架内运行。
内置组件已按上述要求隔离作品。希望使用自己的阅读界面时，可以单独使用下方的布局适配器。
原始 HTML 文件离线打开并不自动安全，不能当成沙箱替代品。

## 隐私及部署

- 每个用户独立数据库/进程；不要把模型能传入的 userId 当作租户鉴权。
- 私密数据库备份包含计划、贺卡和作品，需要主机文件权限保护；当前不提供数据库加密。
- 背景资料由宿主按授权最小化传入模型。小盒子不读取私有提示词或抓取聊天历史。
- 先在临时数据库跑模拟测试；接真实模型、发通知、改生产部署应分别授权。
- 本版本 stdio 适用于客户端本地进程或服务器内部。公开远程服务需要额外鉴权和用户隔离，不直接把它包装为裸 HTTP。
## 互动礼物布局

礼物的排版选择随 HTML 一起保存，直接保存和工作坊发布共用标记，无需改数据库。普通客户端可以继续使用受限的 iframe。不带标记的旧作品沿用原来的窗口尺寸。

支持动态排版的网页可以单独加载包内的 `src/layout.js`。该模块不依赖 Node。用 `giftDocument(html)` 生成 iframe 的 srcdoc，宿主先设置 `sandbox="allow-scripts"` 和 `referrerpolicy="no-referrer"`，不授予同源权限。不要直接在宿主文档执行礼物 HTML。

绑定 `const stop = observeGiftLayout(frame, ({mode,height}) => { /* 更新窗口 */ })`，再加载文档。自适应时 height 为建议的内容像素高度，宿主要加上工具栏和留白，限制到可见范围。其他情况 height 为 null，恢复正常可用高度。阅读模式的行宽由适配器限制。窗口可滚动，避免遮住关闭和返回操作。不要因尺寸变化重载 iframe。关闭或切换礼物时调用 `stop()`。所有尺寸只作建议，不能据此执行命令、联网或改变权限。

预约返回的 `senderName`、`recipientName` 与工作坊指导中的 `names` 来自该安装的设置。宿主只把名字当作数据使用，无需另存私人身份资料。
