# 插件示例

三个都是**单文件、可直接运行**的 demo，逐行注释，重点讲整体结构和返回值。id 以 `example.` 开头的插件在 MMPlayerEx 里**默认停用**，需在插件页手动启用。

| 文件 | 类型 | 看什么 |
|---|---|---|
| [`demo-music.js`](demo-music.js) | 音频 `music` | 清单字段；条目 `item` / 合集 `album` / 结果 `{items, albums, hasMore}`；推荐、搜索、专辑详情、音质、`getMediaSource` 各字段 |
| [`demo-video.js`](demo-video.js) | 视频 `video` | 与音乐插件唯一的差别：`type` 与 `getMediaSource`——单条混合流只给 `url`，画面 / 音频分离给 `url` + `audioUrl`；`getLines` + `lineId` 线路切换（2 条假线路）与 `mirrors` 镜像约定 |
| [`demo-lyrics.js`](demo-lyrics.js) | 歌词 `lyrics` | `searchLyrics` 候选结构与 `getLyricById` 返回的 LRC；宿主的自动 / 手动匹配流程 |

规范全文：[`../PLUGIN-SPEC.md`](../PLUGIN-SPEC.md)。
