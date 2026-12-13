# 允许伴侣自制外观

`allowCustomAppearance` 默认关闭；只按用户明确要求调用 settings_set 开关。开启只是创作权限，不会触发生图、另开模型回合或立刻重做已有礼物。可以继续使用预设，不必每次定制。使用当前客户端已有工具；没有合适制图能力时使用预设，不让用户或施工助手代做。

先读 settings_get / workshop_guide；preparation_list 也标明是否允许。准备新礼物时，在 gift_save / workshop_publish **之前**调用 gift_appearance_save 保存外观，避免领取与改外观同时发生。每次仍需要完整贺卡，外观不是额外礼物。

## 保存格式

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

预设 ID：cream、lily-green、starry-blue、berry-pink、teal-coral、christmas-holly。preset 始终必填，用于客户端不支持、素材加载失败或领取前关闭开关时回退。只传 preset 可在关闭状态保存；appearance:null 清除尚未领取的外观配置。

custom 可按需提供 cover、paper、boxClosed、boxOpen。每张图传 filePath 或 dataUrl，二选一；文件必须在 workshop_guide 返回的 fileWorkspace 内，可用相对路径。MCP 会把图片内联到礼物中，不依赖创作者电脑的路径。每张为 PNG、≤4 MiB、每边≤4096px、≤1200万像素；整份外观 JSON ≤12 MiB。不接收外链、SVG、CSS 或 HTML 外观代码。

## 创作约束

- 可以修改配色、丝带颜色、边饰、叶枝、花纹等细节，保持原有开盒/翻卡结构。
- cover、paper 是正面平视的单张竖版纸，建议 5:7，允许宽高比 0.6–0.85；不画文字、桌面、透视或打开的双页。纸张填满画布，圆角外透明。paper 中央必须浅色、留出可读区域。
- paperInsets 是正文四边距占纸面尺寸的百分比，默认上18、右12、下20、左12。按装饰实际位置留白，滚动中的任一行都不能压住装饰。范围6–28，上下和≤48、左右和≤40；仅在提供自制 paper 时设置。
- boxClosed 与 boxOpen 必须成对提供，均为透明正方形画布，沿用所选预设的视角、底座位置、大小及开盒后前沿轮廓，只调整外观细节。两个状态须对齐，空盒不绘入贺卡或额外礼物；这些物件由客户端叠加。若无法准确匹配，保留预设盒子，只制作贺卡。
- 若宿主提供预设素材，以它作为编辑参考；没有素材或工具时优先保留预设。自行检查颜色、留白和开合一致性，尊重用户预算，不为了开关开启而反复生成。

## 送达与客户端

delivery_claim.gift.appearance 带 version:1、preset、revision 与可选 custom；图片形如 `{dataUrl,width,height}`。正文、额外 HTML 和外观分开保存。客户端按礼物 ID 一起持久化外观；不可执行外观内容，只把验证过的内联 PNG 作为图片显示。不能识别版本或图片解码失败时使用 preset；没有对应预设时使用客户端自己的默认样式。本文不要求其他客户端实现特定前端。

开关关闭会阻止新自制外观保存，未领取的定制外观回退到 preset。首次领取时冻结当次展示版本，回执和收藏沿用该快照；开关不会重新装饰已领取/已收到的历史礼物。一旦开始领取，外观不能再改；超时重领复用原快照，避免同一礼物因重试换包装。
