# Dearly · 礼盒和贺卡

## 六款预设

选预设不用打开自制外观。你可以直接说「圣诞节我想用冬青圣诞，其他日子你来挑」。

| 礼盒和贺卡 | 名称 | `preset` |
| --- | --- | --- |
| <img src="../src/art/cream.png" width="88" alt="奶油红丝带礼盒"> <img src="../src/art/cream-cover.webp" width="48" alt="奶油红丝带贺卡"> | 奶油红丝带 | `cream` |
| <img src="../src/art/lily-green.png" width="88" alt="松绿铃兰礼盒"> <img src="../src/art/lily-green-cover.webp" width="48" alt="松绿铃兰贺卡"> | 松绿铃兰 | `lily-green` |
| <img src="../src/art/starry-blue.png" width="88" alt="星夜蓝金礼盒"> <img src="../src/art/starry-blue-cover.webp" width="48" alt="星夜蓝金贺卡"> | 星夜蓝金 | `starry-blue` |
| <img src="../src/art/berry-pink.png" width="88" alt="莓粉花笺礼盒"> <img src="../src/art/berry-pink-cover.webp" width="48" alt="莓粉花笺贺卡"> | 莓粉花笺 | `berry-pink` |
| <img src="../src/art/teal-coral.png" width="88" alt="孔雀蓝珊瑚礼盒"> <img src="../src/art/teal-coral-cover.webp" width="48" alt="孔雀蓝珊瑚贺卡"> | 孔雀蓝珊瑚 | `teal-coral` |
| <img src="../src/art/christmas-holly.png" width="88" alt="冬青圣诞礼盒"> <img src="../src/art/christmas-holly-cover.webp" width="48" alt="冬青圣诞贺卡"> | 冬青圣诞 | `christmas-holly` |

## 让 TA 自己设计

> 以后可以自己给礼盒配色、装饰贺卡，有适合的预设也可以直接用。

`allowCustomAppearance` 默认关闭。只按用户的明确要求调用 `settings_set` 切换。开启后，TA 可以用现有工具创作。开关本身不会触发生图、另开模型会话或重做已有礼物。

## 保存格式

先读 `settings_get` 和 `workshop_guide`。准备清单 `preparation_list` 也会标明是否允许自制。在 `gift_save` 或 `workshop_publish` **之前**调用 `gift_appearance_save` 保存外观。每次仍需要完整贺卡。

以下示例适用于已开启自制外观、支持本机文件导入的服务。只选预设时可省略整个 `custom` 字段。

```json
{
  "eventId": "christmas",
  "date": "2026-12-25",
  "appearance": {
    "preset": "cream",
    "custom": {
      "cover": {"filePath": "my-card-cover.png"},
      "paper": {"filePath": "my-reading-paper.png"},
      "paperInsets": {"top": 18, "right": 12, "bottom": 20, "left": 12}
    }
  }
}
```

`preset` 始终必填。客户端不支持自制外观、素材加载失败或领取前关闭开关时使用该预设。传 `appearance: null` 可清除尚未领取的外观配置。

`custom` 可按需提供 `cover`、`paper`、`boxClosed`、`boxOpen`。每张图传 `filePath` 或 `dataUrl`，二选一。文件必须在 `workshop_guide` 返回的 [`fileWorkspace`](WORKSHOP.md#文件与素材) 内，可用相对路径。没有文件目录时只能传 `dataUrl`。MCP 会把图片内联到礼物中，不依赖创作者电脑的路径。

每张为 PNG，最大 4 MiB，每边不超过 4096 px，总像素不超过 1200 万。整份外观 JSON 最大 12 MiB。不接收外链、SVG、CSS 或 HTML 外观代码。

## 创作约束

- 可以修改配色、丝带颜色、边饰、叶枝、花纹等细节，保持原有开盒/翻卡结构。
- cover、paper 是正面平视的单张竖版纸，建议 5:7，允许宽高比 0.6–0.85；不画文字、桌面、透视或打开的双页。纸张填满画布，圆角外透明。paper 中央必须浅色、留出可读区域。
- paperInsets 是正文四边距占纸面尺寸的百分比，默认上18、右12、下20、左12。按装饰实际位置留白，滚动中的任一行都不能压住装饰。范围6–28，上下和≤48、左右和≤40；仅在提供自制 paper 时设置。
- boxClosed 与 boxOpen 必须成对提供，均为透明正方形画布，沿用所选预设的视角、底座位置、大小及开盒后前沿轮廓，只调整外观细节。两个状态须对齐，空盒不绘入贺卡或额外礼物；这些物件由客户端叠加。若无法准确匹配，保留预设盒子，只制作贺卡。
- 若宿主提供预设素材，以它作为编辑参考；没有素材或工具时优先保留预设。自行检查颜色、留白和开合一致性，尊重用户预算，不为了开关开启而反复生成。

## 送达与客户端

有外观设置时，`delivery_claim` 返回的 `gift.appearance` 包含 `preset`，完整配置还带有 `version`、`revision` 与可选的 `custom`。图片形如 `{dataUrl,width,height}`。客户端按礼物 ID 一起保存正文、额外作品和外观。外观只能显示经过验证的内联 PNG。遇到陌生版本或图片解码失败时使用预设，没有对应预设时使用客户端默认样式。

`gift_present` 提供一张合盖礼盒 PNG，允许自制且有 `boxClosed` 时优先用自制图片。内置拆盒组件会区分单卡与礼盒。只有贺卡时，预览显示预设的合拢卡面。用户点开后，组件才能取到获准的自制卡面、信纸和开盖图。只显示工具图片的客户端可能始终看到礼盒封面。

六款预设共用约 0.82 秒的拆盒时间线。右侧绳圈先松开，右端抽出，左侧绳圈散开，丝带垂到两侧，最后盒盖绕后沿掀起。奶油红丝带读取原图集。其余五款在 `gift_present` 的包装中沿用 `motion: "hinge"` 标记，组件从原画取出蝴蝶结和吊牌，再按款式绘制松开的丝带。新增款式需要校准盒沿、丝带和吊牌。窗口卡顿时允许动作延长，避免跳帧。缺少画布时，支持图片分层动画的客户端仍能显示这五款的简化掀盖动作。

仅更换卡面或信纸会保留预设的动作。机自制的整只盒子沿用合盖图和开盖图之间的过渡，无需补画动画帧。组件遇到不认识的款式或缺少解结素材，也可直接在两张图之间过渡。有额外作品时叠加小纸包。开启减少动态效果时直接显示打开状态。

开关关闭会阻止新自制外观保存，未领取的定制外观回退到 preset。首次领取时冻结当次展示版本，回执和收藏沿用该快照；开关不会重新装饰已领取/已收到的历史礼物。一旦开始领取，外观不能再改；超时重领复用原快照，避免同一礼物因重试换包装。
