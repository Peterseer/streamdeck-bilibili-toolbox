# B 站原版图标来源

提取日期：2026-11-28（Asia/Hong_Kong）。

官方页面：https://www.bilibili.com/

官方静态资源：https://s1.hdslb.com/bfs/static/shanks/laputa-home/assets/index-a5f8e5ab.js

资源 SHA-256：

`68a23daab465136455022cc911394a7ac06f27b78c72abf6cb6dbb2725205af6`

| 文件 | 官方组件 / 页面元素 | 原始 render 函数 |
| --- | --- | --- |
| logo.svg | 首页 bilibili 字标 | sG |
| dynamic.svg | DynamicIcon | iK |
| live.svg | AvatarLiveIcon | cW |
| profile.svg | AvatarCenterIcon | QK |
| favorites.svg | FavIcon | uK |
| history.svg | HistoryIcon | gK |
| creator.svg | AvatarUploadIcon | nY |
| message.svg | MessageIcon | kK |
| upload.svg | UploadIcon | oie |
| up.svg | UpIcon | SX |
| search.svg | SearchIcon | n$ |
| tv.svg | 网页小电视 | Kzt |

提取方式：用 Acorn 仅解析 AST，读取静态 SVG 元素；未执行下载的 JS。几何路径没有重绘，原始 CSS 颜色变量保存在 SVG 中。运行用 PNG 将 brand_blue 解析为 #00aeec、text2 为 #e3e5e7、currentColor 为 #f1f2f3（深色背景），并添加按键画布和中文标签。头像由用户绑定 UID 后从 B 站官方 i*.hdslb.com CDN 下载。

粉丝数量动作的列表图标复用官方个人中心图标；数字屏幕本身是本插件的文字排版，不宣称存在官方粉丝数图标。

原版 SVG 离开网页 CSS 后需要自行设置颜色变量；PNG 已解析这些变量，可以直接使用。商标及图形权利属于原权利人。本工具箱为个人使用的非官方插件，不代表 B 站授权或发布。

## 视频旋钮图标（1.1.0）

播放器图标直接取自 B 站实际视频页面的 SVG DOM，保留原有路径、颜色与当前动画帧；仅移除外层宽高属性以便在旋钮屏幕中缩放，没有重绘。

官方页面：https://www.bilibili.com/video/BV1hDWi67E7D/

官方播放器资源：https://s1.hdslb.com/bfs/static/player/main/core.d166dff4.js

播放器资源 SHA-256：`e7977aeb621a4760c970fa7ef388b5c7dfc317f38c1e477a3b1ce17d2a9dc7a2`

| 文件 | 官方页面元素 |
| --- | --- |
| play.svg | `.bpx-player-ctrl-play svg`，播放按钮 |
| volume.svg | `.bpx-player-ctrl-volume svg`，音量按钮 |
| danmaku.svg | `.bpx-player-dm-switch svg`，弹幕开关 |

1 倍速复用原版播放图标，并显示实时倍速数值。实际播放器验证脚本：`scripts/check-player-live.mjs`。

## 播放器状态图标（1.1.2）

从同一官方视频页面重新提取，等待播放按钮的官方 Lottie 动画结束再保存状态。复现脚本：`scripts/extract-media-states.mjs`。原始 DOM 快照保存在 `research/media-state-icons.json`；图形路径未重绘。

| 文件 | 官方页面元素 / 状态 |
| --- | --- |
| play.svg | `.bpx-player-ctrl-play svg`，暂停后的播放三角 |
| pause.svg | `.bpx-player-ctrl-play svg`，播放后的暂停双竖线 |
| volume.svg | `.bpx-player-ctrl-volume svg` 中的普通音量图标 |
| muted.svg | `.bpx-player-ctrl-volume svg` 中的带斜线静音图标 |
| danmaku.svg | `.bui-danmaku-switch-on svg` |
| danmaku-off.svg | `.bui-danmaku-switch-off svg` |
| fast-forward.svg | 长按右方向键后的 `.bpx-player-three-playrate-hint-icon svg`，原版三箭头动画的一帧 |

插件使用这些图形指示当前状态。`imgs/dials/slow.png` 是原版快进箭头的水平镜像，属于布局变换后的衍生文件，不是另一个官方减速图标。`imgs/idle/` 复用初版首页 `logo.svg` 字标，通过预渲染整体透明度实现呼吸效果；静态显示使用全亮度，图形本身没有改色或重绘。

## 直播观看模式（1.2.0）

`view-web.svg`、`view-fullscreen.svg` 和 `view-normal.svg` 分别取自直播播放器的“网页模式”“全屏模式”和退出网页模式按钮，保留原版 SVG 路径。[B 站直播间](https://live.bilibili.com/22747736)


## 首页入口和待机字标（1.1.3）

首页使用用户提供的 `bilibili-logo-png_seeklogo-554719.png`（600 × 600，SHA-256 `08d75889810f1cef6453bb8cebae0ddb94af14f77e77d8a11a365330b5d33f27`）。按键和动作图标按比例缩放原图。

四格待机字标来自 `assets/original/logo.svg`。为适配长条屏幕，保留各字母轮廓与比例，调整字距，再将同一幅 800 × 100 画面切为四片。扫光依次点亮原字标的笔画。
