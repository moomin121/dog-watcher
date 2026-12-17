# dog-watcher 接手说明

## 站点结构

- `write.html`：狗狗督查页面。
- `themes/meadow/`：风吹草低视频写作主题。
- `themes/coastal-road/`：通向海边，代码驱动的海岸动态写作主题；独立 URL，只加载当前页资源，复用 shared 目录。正文草稿独立存储于 `writing-skin:coastal-road-pages:v1`。
  动效运行时是 `motion-bundle.js`（esbuild 打包的经典脚本，纹理以 data URI 内联）：`file://` 协议会拦截 ES 模块和本地图片的 WebGL 纹理上传，页面因此不能用 `<script type="module">` 直接跑 motion.js。修改 `motion.js / motion-model.js / scene-model.js / coastal-scene.js` 后必须跑 `themes/coastal-road/build-motion.sh`（依赖 esbuild 与带 Pillow 的 Python）重建 bundle，并把 index.html 里 motion-bundle.js 版本号 +1。`coastal-scene.js` 静态 import 了压缩纹理变体（`assets/*.texture.jpg|.webp`），源码只能在打包后运行。
- `themes/mist-mountains/`：雾隐青山，由 `themes/bamboo-rain/` 当前工作区复制而来（天象逻辑、神兽、音效相同），换成浅蓝山水壁纸并整体改为浅色配色：墨蓝文字加白色光晕、磨砂顶栏与工具栏、半透明侧栏；雨丝、闪电改深蓝；云和水雾保持白色，靠很淡的偏蓝阴影（`scene.js` 的 `mistShadow` 用 `#a6c2e8`、`volume-cloud.js` 的阴影色 `vec3(0.76,0.84,0.93)` 且亮度下限 0.36）在浅色天空上显形，不要用低饱和的灰色，否则会显得脏；体积云渲染比例提高到 0.64，太低会被放大成模糊的灰色条纹；云体的噪声按「宽而浅」的天空带缩放（`flow.x * clamp(uShape.x * 0.58, 2.6, 6.4)`），否则会被拉成横向条纹；七彩祥云阶段只在受光的边缘染很淡的颜色（`pastel 0.84 + 0.16`，乘 `sunlit`），不要给阴影部分上色，否则会发灰发脏；不加载竹林前景。草稿与进度用独立的 `writing-skin:mist-mountains-*` 存储键。金龙是用户给的动图，经 `tools/build-dragon-sheet.py` 切成 22 帧的 `assets/dragon-sheet.webp`（6×4，每帧 800×526，150 ms 一帧，往返循环），`scene.js` 的 `creatureArt.dragon.sheet` 与 `drawImage` 的九参数形式负责逐帧播放；原图左上角有烧进去的「AI生成」角标，脚本裁掉左侧 140 px 并把龙身后段渐隐。复制后两边各自演进，改动不会自动同步；JS 全局名仍是 `Bamboo*`，仅 `window.MistWeatherProbe()` 例外。`file://` 下画布被本地图污染，不能读像素，测试只能靠探针。测试：`node tests/mist-mountains.cjs`、`tests/mist-mountains-browser.sh`。
- `themes/christmas/`：圣诞快乐。字数越多市集灯越亮（`app.js` 的四档壁纸渐变），同一轮月亮随字数变圆（`reward.js` 的月相路径裁切 `assets/golden-moon.webp`，5000 字圆满），不再切换「满月壁纸」。正文每次从不足 5000 字重新达到 5000 字，雪橇飞过月亮并落下一个礼盒，点击打开信纸。礼物目录在 `original-gifts.js`：每件用参考图经 ImageGen 抠成透明图，高清原图放 `outputs/christmas-original-gifts-hd/`（同目录 `refs/` 是参考图、`ImageGen提示词.md` 是逐张提示词），网页用 640×640 的 WebP 放 `assets/original-gifts/`，并配原创名称和 40–80 字手写介绍。**新礼物只要收录了一件就替换旧礼物池**（`prizePool`），不必等 30 件收齐；旧的 20 件小说宝物（`reward-catalog.js`、`assets/relics/`）只用于让旧存档里的礼物还能打开。新增礼物时在 `original-gifts.js` 的 `entries` 里按编号追加一行，编号就是存档里的礼物 ID，不要改动已有编号。`gift-gallery.html` 是全部礼物的图鉴预览。测试：`node tests/site-smoke.cjs`（目录、透明图文件、奖池规则）与 `node tests/christmas-gifts-browser.cjs`（月相、送礼、不连续重复、刷新恢复、图鉴透明角）。
- `shared/site-nav.js`：唯一目录配置与渲染器；新增页面优先只改这里。
- `shared/site-nav.css`：两个页面共用的目录样式。
- `shared/chapter-sidebar.js` / `.css`：四个页面的侧栏外框，保留全书搜索和章卷按钮，下面直接展示原有「码字主题／其他」站点链接；不显示草稿、已发布、筛选、更多菜单或示例章节。
- `tests/site-smoke.cjs`：发布前静态冒烟测试。

### 本地预览

预览面板打不开依赖上级目录的页面（`themes/*/index.html` 引用 `../../shared/`），要用本地服务器打开。用 `python3 -m http.server` 起的服务在对话结束后会对所有路径返回 404，不要再用。改用仓库自带的 `node tools/preview-server.cjs [端口]`（默认 8768）：启动时把 `themes/christmas` 和 `shared` 读进内存，读盘失败时回退到内存副本，所以对话结束后预览链接仍可用。地址：`http://127.0.0.1:8768/themes/christmas/index.html`，图鉴 `gift-gallery.html`。
该进程运行一段时间后会读不到磁盘改动，只能给出启动时缓存的版本。**每次改完文件都要重启它**（结束旧进程后重新运行），否则预览里看不到新改动；用户说预览没变化或「打不开」时先检查这一点。

## 目录约定

`SITE_NAV` 中的 `href` 以站点根 `/dog-watcher/` 为基准；页面设置 `data-page-id` 后会自动高亮当前项。不要在页面内复制目录配置。主题链接须写完整 `themes/<主题>/index.html`，不能只写目录路径，否则本地 `file://` 打开时不会进入页面。

页面挂载 `.chapter-sidebar`，并在 `site-nav.js` 之前加载 `chapter-sidebar.js`；它会先生成 `.site-nav` 和上方搜索框，`site-nav.js` 复用该搜索框筛选站点链接。章卷按钮是界面预览，点击会提示，不覆盖编辑器草稿；分组折叠、搜索和原有页面跳转可用。搜索图标复用 `assets/sidebar/` 中原 Figma 导出的 SVG。

## 验证与发布

```sh
/Users/moomin/.workbuddy/binaries/node/versions/22.22.2/bin/node tests/site-smoke.cjs
git diff --check
git add .
git commit -m "feat: add extensible shared site navigation"
git push origin main
```

修改狗狗督查页面时，保留摄像头检测和正文持久化逻辑；狗狗媒体已拆分到 `assets/dog/`，不要重新内嵌大段 base64。第三方统计必须 async，不得阻塞编辑器。两页仅以 DOMContentLoaded 判断当前页就绪，不等媒体、字体或另一页。`shared/writer-indent.js` 提供统一的两全角空格缩进；草地保留自身提交与撤销流程，只复用 normalize。背景状态只放设置面板，禁止插入底栏与计划重叠。

浏览器回归：打开各页后执行 `tests/editor-browser.js`，覆盖独立就绪、输入、粘贴、回车、IME、重复缩进和底栏。
