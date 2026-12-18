# 插件示例

四个都是**单文件、可直接运行**的 demo，逐行注释，重点讲整体结构和返回值。id 以 `example.` 开头的插件在 MMPlayerEx 里**默认停用**，需在插件页手动启用。

| 文件 | 类型 | 看什么 |
|---|---|---|
| [`demo-music.js`](demo-music.js) | 音频 `music` | 清单字段；条目 `item` / 合集 `album` / 结果 `{items, albums, hasMore}`；推荐、搜索、专辑详情、音质、`getMediaSource` 各字段 |
| [`demo-video.js`](demo-video.js) | 视频 `video` | 与音乐插件唯一的差别：`type` 与 `getMediaSource`——单条混合流只给 `url`，画面 / 音频分离给 `url` + `audioUrl`；`getLines` + `lineId` 线路切换（2 条假线路）与 `mirrors` 镜像约定 |
| [`demo-lyrics.js`](demo-lyrics.js) | 歌词 `lyrics` | `searchLyrics` 候选结构与 `getLyricById` 返回的 LRC；宿主的自动 / 手动匹配流程 |
| [`demo-hub.js`](demo-hub.js) | 首页 `hub` | 首页聚合插件（规范 §12）：`getHome` 分区 / `homeAction` 指令 / `search` 聚合搜索；`plugins.list` / `plugins.call` 桥接的用法与限制；依赖缺失时的优雅降级（先启用上面两个 demo 再看首页） |

规范全文：[`../PLUGIN-SPEC.md`](../PLUGIN-SPEC.md)（hub 见 §12）。

## 发布你的 Hub

Hub 是把已有插件聚合成首页的插件（`type:'hub'`，规范 §12）。发布前对照这份清单：

1. **命名**：`id` 用 `mm.<类别>.home`（如 `mm.video.home`），文件 `<类别>-home.js`；`example.hub.demo` 这种 `example.` 前缀仅用于示例。
2. **`getHome()`**：每个分区独立 try/catch——单个来源失败跳过该分区，全部失败才 throw 可读错误；
   section ≤ 12、每 section 条目 ≤ 30（超出会被宿主截断）；`action` 自描述（生成指令所需数据一次带全），
   `homeAction` 不重新联网。
3. **`homeAction(action)`**：只校验 + 转成指令（`{play|album|video|search|text}`，§12.3）；
   字段不全 / 不认识的指令返回 `{text: 原因}`，不要 throw。
4. **`search(keyword, page, type)`**：fan-out 到多个常规插件并合并；**每个条目必须带 `extra.plugin` = 源插件 id**（§12.4），
   否则宿主无法归属播放；跨来源去重由 hub 负责（如按 标题 + 歌手）。
5. **预算**：桥接子调用与 hub 自身 JS 共享 15 秒预算，fan-out 是串行的——先快后慢排序，
   每个子调用前用 `Date.now()` 检查剩余时间（参考 demo 的 `BUDGET_MS` 守卫），超时即跳过慢来源。
6. **依赖缺失降级**：用 `plugins.list()` 探测目标插件是否存在；缺失 / 未启用时跳过对应分区 / 来源，
   而不是让首页或搜索整体失败。
7. **隔离**：不要尝试传递 env / storage / Cookie（桥接本来也不允许）；hub 不能调另一个 hub，也不能调自己（1 跳封顶）。
8. **白名单**：只能调 `getSources` `getRecommendCategories` `recommend` `search` `getMediaSource` `getAlbumInfo` `getLines` `getQualities` `resolveUrl` `getSearchSeeds`。

参考实现（`mmplayer-ex` 分支 `plugins/`）：[`video-home.js`](https://github.com/BBDXF/mmplayer-plugins/blob/mmplayer-ex/plugins/video-home.js)（豆瓣 + TVBox + B 站）、
[`music-home.js`](https://github.com/BBDXF/mmplayer-plugins/blob/mmplayer-ex/plugins/music-home.js)（歌单 + B 站音乐 + 电台）。
