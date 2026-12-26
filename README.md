# B50 模板工坊

在浏览器里把 Arcaea 分表、谱面片段和逐曲点评排成视频。文件留在本机，无需账号、后台服务或 API 密钥。

**想做视频**　打开离线版里的 `B50模板工坊.html`，也可以在本仓库双击 [src/index.html](src/index.html)。用桌面版 Chrome 或 Edge 打开，点击「看示例」就能看布局。[使用说明](使用说明.txt) 介绍了选段、保存和导出。

**想改模板**　直接修改 `src/`，刷新开发页就能预览。导出的用户包是单文件 HTML 加使用说明和可选合成器。打包时会把 CSS、脚本、媒体库和许可正文内嵌到页面中。

## 从源码构建

Windows 下双击 `构建.cmd`，或在项目根目录运行以下命令。构建只需要 Python 3.9 及以上的标准库，可断网运行。

```powershell
python -B build.py
```

- `dist/B50模板工坊.html` 是可单独打开的编辑器。
- `dist/B50模板工坊-离线版-v版本号.zip` 是给玩家的离线包。每次只打包明确指定的四个文件。
- 版本号取自 [VERSION](VERSION)。修改源码后请重新构建。请勿直接编辑生成的 HTML。

## 选段与预览

在播放条下方拖出选段，拖两端微调。靠近相邻页的时间点会自动对齐，按住 Alt 可忽略对齐，Esc 取消拖动。点「在此分页」会在播放位置拆成两页，原点评留在前页。

空格播放或暂停，I / O 标记起点和终点，方向键 ← / → 每次微调 1/60 秒，按住 Shift 每次移动 1 秒。

加页自动接上页终点，起点可以改。上一页终点与下一页起点相等时，只翻点评，音画连续。时间不同则谱面和点评同步翻页。动效占用下一页开头最多 0.4 秒，不增加时长。PNG 仍为静态图片。

配好多首后，点「从本曲连播」按排名从当前曲第一段播到 B1，跳过未选段和缺视频的页。导出时可展开漏选段的点评列表，点击跳到对应页。

同一浏览器、同一路径保留最近一份草稿。首页点「继续上次编辑」恢复，音视频需重选。清理浏览器数据会丢失草稿，重要工程请另存 JSON。

## 外观

右侧切换到「外观」，配色、背景、署名和 PTT 徽章对全片生效。配色选「自动」时按章节变化，允许单曲覆盖。背景和头像居中裁切，徽章图片完整显示。换表保留外观。

- **片头** 时长 4 秒，标题可改。使用分表里的 50 张曲绘，按已填信息显示署名、徽章、B1 和 B10 平均单曲 PTT。缺少前十曲的完整 PTT 时隐藏均值。
- **章节转场** 每章 2.4 秒。按 B50–41、B40–31、B30–21、B20–11、B10–1 分章，每章第一首实际入片的曲目出场前出现一次。空章跳过。
- **曲绘** 可用方图替换缩略图，也可导入 2360 × 1640 或等比例的标准结算截图。只保留裁出的方图，跟随工程保存。换表或套用外观时不会把曲绘带到其他分表。
- **片尾** 可填素材来源、鸣谢和寄语。空栏跳过，全空时显示「感谢观看」。按字数定时，长文自动分页。可选本地音乐或 MP4 音轨，从头播放并淡出。文案和音乐文件名随工程保存，重开后需重选音乐。
- **预览** 在「外观」里静音查看当前章的效果。点「从本曲连播」听选段前的原声淡入，前面时长不足的部分留静音。片头、章节和片尾默认关闭，只加入浏览器整片 MP4。当前页、PNG 和备用合成器均不添加。

「保存外观」导出独立的 JSON，含署名、PTT、片头设置、背景、头像和徽章，不含分表、曲绘、视频或点评。可在其他工程「套用外观」。分享前请检查个人信息和图片授权。

## 素材库

导入 Yurisaki 五列十行的完整 B50 原图，打开「素材库」并选择视频文件夹。文件名如 `Testify [BYD 12] 谱面确认.mp4`、`B11-Testify.mp4` 或 `B11.mp4`。按曲名匹配时可跨排名复用。没有难度标签的文件请核对版本。重名、难度冲突或缺视频时，可筛选「未匹配」手选，也可以导出清单。

- 离线识别按固定位置比较文字和色条特征，当前有 70 个完整曲名模板，适合 1920 × 1750 原图。分辨率、字体、压缩和排版都会影响结果。单曲 PTT 按 7.0 分数及定数估算，末位可能有差异。请对照原卡校对。校对信息用于匹配和工程保存，视频中的成绩卡保留原图。
- 「AI 补全曲名」提供去页眉的成绩图和提示词。自行发给 AI，粘贴 JSON，核对差异后确认。图片仍含成绩，分享前请自行检查。工坊不会自动把数据发送到 AI 或视频站点。
- 「找缺的视频」按曲名和难度生成 B 站搜索链接，支持填写优先查找的 UP 主。点击单曲链接才打开搜索页。也可以复制找谱提示词给能联网的 AI。重复视频、曲名或难度缺失等需核对的项目会单独列出。TXT 清单仍包含所有未配项和候选文件名。
- 同一页面换表会按曲名重配，纯编号文件需要重新选择。选文件夹会替换本次列表，「添加视频」可追加。手选记录按曲名、难度及文件标识存在当前浏览器，清空列表时会一并清除。重开页面需重新选文件夹。工程 JSON 保存成绩卡、曲目信息、点评和时间，不保存本地路径或视频。备用 Python 合成器仍需按 B 编号命名。

## 去哪里改

| 改动 | 入口 |
| --- | --- |
| 按钮、对话框与界面样式 | [index.html](src/index.html) 和 [style.css](src/style.css) |
| 新分表格式和裁切 | [core/boards.js](src/core/boards.js) |
| 文字特征、识别与校对 | [patterns.js](src/core/patterns.js)、[recognition.js](src/core/recognition.js)、[metadata.js](src/core/metadata.js) |
| 找谱、搜索链接和提示词 | [core/search.js](src/core/search.js)、[search.js](src/search.js) |
| 素材库、手选记录、AI 补全 | [library.js](src/library.js) |
| 视频文件名识别与重号处理 | [core/matching.js](src/core/matching.js) |
| 片头、章节、片尾与曲绘 | [ending.js](src/ending.js)、[titles.js](src/titles.js)、[jackets.js](src/jackets.js) |
| 翻页预览与导出 | [turn.js](src/turn.js) |
| 曲目排序、页码、时间与连续片段 | [core/timeline.js](src/core/timeline.js) |
| 全片外观、图片与外观文件 | [appearance.js](src/appearance.js) |
| 视频排版、配色、文字和透明窗口 | [stage.js](src/stage.js) |
| 工程状态、读写与旧版导入 | [state.js](src/state.js)、[project.js](src/project.js)、[draft.js](src/draft.js) |
| 逐曲编辑、播放与选段 | [editor.js](src/editor.js)、[media.js](src/media.js)、[trim.js](src/trim.js) |
| 导出选项、叠图、MP4 | [dialog.js](src/export/dialog.js)、[images.js](src/export/images.js)、[movie.js](src/export/movie.js) |
| 备用合成器 | [视频合成器.py](视频合成器.py)，需要 Tk 和 FFmpeg |

### 新增一个分表格式

在 [boardFormats](src/core/boards.js) 里添加一项。用 `accepts(width, height)` 判断图片尺寸，`sourceRect(index, width, height)` 返回原图上的左边、顶边、宽和高。索引 0 对应 B1，49 对应 B50。工坊把成绩卡统一排到 1700 × 1000 的图集上。不同布局如果尺寸相同，要先增加手动选择或额外识别条件，避免误选。更新导入提示和首尾卡片测试。

### 修改画面与工程

- [index.html](src/index.html) 决定经典脚本加载顺序。开发页和离线版使用同一个顺序。新脚本放在 `src/` 下并在 `main.js` 前引用，避免依赖网络资源。
- `core/` 的匹配和时间计算独立于界面。当前 UI 脚本共享状态，`main.js` 最后启动。新功能优先把可独立测试的逻辑放在 `core/` 中。
- `stage.js` 同时绘制预览、透明 PNG 和视频底图。改窗口位置时，同步核对 MP4 绘制、CSV、备用合成器及帮助里的窗口坐标。
- 工程格式目前是 `b50-overlay-v1`。页的起止时间以原视频秒数保存，曲目在 JSON 中按 B1 到 B50 存储，播放按 B50 到 B1 排列。新增字段请给旧工程提供默认值，避免直接改变已有字段含义。

## 验证

```powershell
python -B build.py
python -B -m unittest discover -s tests -v
node tests/core.cjs
python -B tests/browser.py
```

第一组测试验证离线包、依赖校验和备用合成器。第二组用 Node.js 内置模块检查裁切、匹配和时间轴。最后一项可选，需要 Python Playwright 和带 WebCodecs 的 Chrome，使用临时生成的无声视频测试开发页与发行页，包括工程保存、ZIP 和 MP4。所有测试都不需要私人素材。发布前可再用自己的有声素材验证切歌和翻页。

## 分发与依赖

- 源码包可用 `git archive --format=zip --prefix=b50-workshop/ -o dist/b50-workshop-source.zip HEAD` 生成。先确认 `git status` 和 `git ls-files`，只分享需要的内容。源码包不含 Git 历史。
- [Mediabunny 1.66.8](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz) 是未修改的浏览器版依赖，来自 npm 包的 `dist/bundles/mediabunny.min.cjs`，仓库中以 `.js` 后缀保存。原始源码在同一包内。随附 [MPL 2.0](vendor/MPL-2.0.txt)。升级时同步更新构建脚本中的来源与校验值。
- 项目自身尚未指定开放源代码许可证。请自备有权使用的谱面、分表和音频。个人工程、预览、谱面、成片与本地工具链均不随仓库分发。
