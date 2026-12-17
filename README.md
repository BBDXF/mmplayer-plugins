# mmplayer-plugins · `mmplayer-ex` 分支

> 本分支存放 **MMPlayerEx**（音乐 + 视频混合媒体播放器）的插件，包含 **音乐 / 视频 / 歌词** 三类。
> 插件代码只放在各应用对应的命名分支，`main` 分支不含插件。

## 插件

| 插件 | id | 类型 | 说明 |
|---|---|---|---|
| `music-*.js` | `mm.music.*` | music | 继承自 MMPlayer 的音乐插件（18 个，含 `music-bilibili.js`） |
| `lyrics-*.js` | `mm.lyrics.*` | lyrics | 歌词源（4 个） |
| `examples/demo-*.js` | `example.*` | music / video / lyrics | 三类插件的完整注释 demo（默认停用，不属于发布插件） |
| `video-bilibili.js` | `mm.video.bilibili` | video | 哔哩哔哩视频：热门 / 分区排行 / 搜索 / BV·合集·收藏夹链接；DASH 画面流 + 音频流 |

逐个插件的功能与第三方服务见 [`plugins/README.zh-CN.md`](plugins/README.zh-CN.md)。

## 使用

```bash
git clone --branch mmplayer-ex https://github.com/BBDXF/mmplayer-plugins.git
```

把需要的 `.js` 复制到 `<数据目录>/plugins`（或 `<程序目录>/plugins`），或在 MMPlayerEx 插件页点 **官方插件仓库** 一键安装。

---

# 插件规范（音频 / 视频）v2

> 规范正本维护在 `main` 分支：[PLUGIN-SPEC.md](https://github.com/BBDXF/mmplayer-plugins/blob/main/PLUGIN-SPEC.md)，示例见 [examples/](https://github.com/BBDXF/mmplayer-plugins/tree/main/examples)。本节是同一内容的副本。

MMPlayerEx 沿用 andyplayer 的单文件插件格式，并在其上加入 **视频类** 插件与 **外挂音轨**（`audioUrl`）字段。
**已有的 music / lyrics 插件无需任何修改**；v2 的所有新增字段都是可选的，宿主忽略不认识的字段。

## 1. 文件与沙箱

- 单个自包含的 ES5 脚本，定义全局 `var plugin = { ... }`；不能 `import`，不能依赖其他文件（公共辅助代码请直接合并进文件）。
- 所有函数**同步**（返回 Promise 视为错误）；返回值必须可 JSON 序列化，最大 3 MB；单次调用最长 15 秒。
- 可用对象：`http.get / http.post`、`storage`（按插件持久化）、`env`（用户配置，只读）、`crypto`（md5 / sha / hmac / aes / rsa）、`util`（hex / base64）、`console`。完整说明见 MMPlayerEx 的 `docs/plugins.md`。
- 出错一律 `throw new Error('可读的原因')`；宿主把 message 原样展示给用户。

## 2. 清单字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | `mm.<type>.<name>`，如 `mm.video.bilibili`；匹配 `^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$`；全局唯一 |
| `name` / `version` | 是 | 显示名（1–100）/ 版本（1–40） |
| `type` | 是 | `music` \| `video` \| `lyrics`，决定出现在宿主的哪个分类 |
| `author` / `description` | 否 | 描述 ≤ 1000 字符：来源是什么、怎么配置、已知怪癖 |
| `userVariables` | 否 | 设置表单：`[{key, name, hint?, secret?, multiline?}]`，用 `env.get(key)` 读取 |
| `searchTypes` | 否 | 搜索类型，默认 `['song']`；有 `getAlbumInfo` 时宿主补 `album` |
| `login` | 否 | `{type:'webview', url, cookieDomains:[...]}`：由宿主拉起网页登录并把 Cookie 写进 `userVariables.cookie`（宿主支持度见 §7） |

文件命名：`music-<name>.js`、`video-<name>.js`、`lyrics-<name>.js`；`id` 与文件名一致。`capabilities` 由宿主按 `plugin` 上实际存在的函数自动生成，插件不要手写。

## 3. 函数（`music` 与 `video` 相同）

| 函数 | 用途 |
|---|---|
| `getRecommendCategories()` | 推荐分类：`[{id, name, children?}]`，可两级 |
| `recommend(page, categoryId)` | 推荐内容，返回 §4 的结果对象。页码从 1 开始 |
| `search(keyword, page, type)` | 在**本插件**内搜索（宿主只搜当前来源）；`type` 取自 `searchTypes` |
| `resolveUrl(text)` | 识别粘贴的链接 / ID：`{kind:'song', song}` 或 `{kind:'album', album}` |
| `getAlbumInfo(album, page)` | 合集 / 歌单 / 收藏夹详情：`{album, items, albums?, hasMore}` |
| `getQualities(item)` | 可选清晰度 / 音质：`[{id, label}]`，按从高到低 |
| `getMediaSource(item, qualityId)` | **取播放地址**，见 §5；播放前才调用，地址不入库 |
| `getUserInfo()` | 账号信息 `{name, avatar?, vip?}` 或 `null` |
| `onConfigChanged(key)` | 用户保存配置后的回调（清缓存等） |

歌词插件（`type:'lyrics'`）实现 `searchLyrics({keyword,title,artist,durationMs})` → `[{id,title,artist,album?,durationMs?}]`、`getLyricById(id)` → LRC 文本；歌曲源也可直接提供 `getLyric(item)`。

## 4. 媒体条目与结果

**条目 `item`（音乐 = 歌曲，视频 = 一个可播放视频或其中一 P）**

| 字段 | 说明 |
|---|---|
| `id` | 插件内唯一；宿主据此生成 `online:<pluginId>:<id>` |
| `title` | 标题 |
| `artist` | 歌手 / UP 主 / 频道 |
| `album` | 专辑 / 所属视频 / 合集（可选） |
| `artwork` | 封面 URL（`http(s)`）；缺省时宿主显示默认图标 |
| `duration` | **毫秒**；直播填 0 |
| `live` | `true` = 直播，无时长、不可拖动 |
| `albumRef` | 所属合集 / 分 P 列表的 `album` 对象，宿主据此提供“打开专辑” |
| `extra` | 插件私有数据（bvid、cid 等），宿主原样保存并在 `getMediaSource` 时传回 |

**合集 `album`**：`{id, title, artist?, artwork?, count?, description?, extra}`。

**结果对象**（`recommend` / `search` / `getAlbumInfo`）：`{items:[item], albums?:[album], hasMore:boolean}`；`albums` 用于专辑 / 歌单 / 合集 / 收藏夹列表，宿主用封面列表展示。

## 5. `getMediaSource` 返回值（音频与视频统一）

```js
getMediaSource: function (item, qualityId) {
  return {
    url: 'https://...',            // 必填：主流，仅接受 http(s)
    kind: 'video',                 // 可选：'audio' | 'video'；缺省 = 按插件 type（music→audio，video→video）
    audioUrl: 'https://...',       // 可选：分离的音频流（DASH）；宿主作为外挂音轨与 url 同步播放
    headers: {'User-Agent': '...', Referer: '...'},  // 可选：对 url 与 audioUrl 都生效
    backupUrls: [],                // 可选：主流失败时依序尝试
    quality: {id: '80', label: '1080P'},  // 可选：实际返回的档位（音频 / 视频插件通用）
    mime: 'video/mp4'              // 可选：主流的 MIME（音频插件如 'audio/mp4'）
  };
}
```

`kind`、`quality`、`mime` 对音频与视频插件都保留；其中 `quality`、`mime` 目前宿主只读取、不影响播放，可以不写。字幕、分辨率等信息暂不纳入规范，等宿主支持后再加。

规则：

1. `qualityId` 为 `null` / 缺省 = 取最高可用档；传了但不存在 = 取**不高于**它的最近一档；仍没有 = 最高档。
2. 只有一条混合流（含音视频的 mp4 / hls）时只给 `url`，不要给 `audioUrl`。
3. 编码优先级建议：AVC (H.264) > HEVC > AV1（兼容性最好，任何 mpv 构建都能解码）。
4. 地址会过期：宿主**每次播放**都重新调用，不缓存；插件不要假设地址能存档。
5. `headers` 对 `url` 与 `audioUrl` 两路**共用同一套**；两路流需要不同请求头的源，目前规范不支持（拿不到的一路会 403）。
6. 不要返回受 DRM 保护或需要浏览器环境才能播放的流；取不到流请抛出带原因的 Error（如 `需要登录 / 大会员 / 地区受限`）。

## 6. 视频插件在宿主里的行为

- `type:'video'` 的插件列在“在线”页的 **视频** 分类；`music` 列在 **音乐**，`lyrics` 列在 **歌词**；每个分类只搜索当前选中的来源。
- 打开分类先显示 `getRecommendCategories()` + `recommend()` 的推荐内容。
- 视频条目在列表中的“类型”列标记为 视频；封面缺省时显示 video 图标（音乐为 music 图标）。
- 播放视频条目时，宿主把 `url` 交给 mpv，`audioUrl` 作为外挂音轨，`headers`、`backupUrls` 与音乐插件处理方式相同；播放界面与本地视频一致（全屏、拖动、音量）。

## 7. 宿主支持度（MMPlayerEx）

| 能力 | 状态 |
|---|---|
| `type:'video'` 插件加载、管理、在“在线”页的视频分类中推荐 / 搜索 / 合集 | 已支持 |
| `getMediaSource` 的 `kind:'video'` / `audioUrl` 播放 | 规划中（本规范先行，插件可按此编写） |
| `login` 网页登录取 Cookie | 暂不支持，请手动把 Cookie 粘贴到插件设置 |

## 8. 编写清单

- [ ] `id` / `type` / 文件名一致；`version` 每次改动递增
- [ ] 所有函数同步、无 Promise；返回值可 JSON 序列化
- [ ] `duration` 用毫秒；`artwork` 用绝对 `https` URL
- [ ] `getMediaSource` 带齐 `headers`（Referer / User-Agent 等），并按 §5 处理 `qualityId`
- [ ] 无必填配置时匿名也能搜索 / 推荐；需要登录的功能给出明确提示
- [ ] 错误信息可读，限流 / 风控时不要无限重试
- [ ] 文件头加免责声明：使用第三方非官方接口，可能随时失效

## 9. 本次同步（规范 v2 对现有插件的影响）

- **18 个 music 插件**：`getMediaSource` 统一补齐 `kind`（`'audio'`）、`quality`、`mime`——插件原本已返回的字段一律保留，缺的由文件末尾一小段包装代码补上（`mime` 缺省时按 URL 扩展名推断）；版本号各 +0.1.0。音频插件不使用 `audioUrl`。
- **4 个 lyrics 插件**：接口（`searchLyrics` / `getLyricById`）与 v2 一致，无需改动。
- **`video-bilibili.js`**：按 v2 新写，返回 `kind:'video'`、`url` + `audioUrl`、`quality`、`mime`。
- 对宿主：新增字段全部可选；缺省 `kind` 时按插件 `type` 推断，旧版宿主会忽略不认识的字段，不会因此出错。

## 10. 三类插件 demo（`examples/`）

三个文件都能直接运行，每一行都有注释，重点看结构和返回值：

| 文件 | `type` | 实现的函数 | 讲什么 |
|---|---|---|---|
| [`demo-music.js`](examples/demo-music.js) | `music` | 推荐、搜索、专辑详情、音质、取流 | 清单字段；条目 `item` / 合集 `album` / 结果 `{items, albums, hasMore}`；`getMediaSource` 各字段 |
| [`demo-video.js`](examples/demo-video.js) | `video` | 推荐、搜索、清晰度、取流 | 与音乐插件的唯一差别：`type` 与 `getMediaSource`——单条混合流只给 `url`，画面 / 音频分离给 `url` + `audioUrl` |
| [`demo-lyrics.js`](examples/demo-lyrics.js) | `lyrics` | `searchLyrics`、`getLyricById` | 候选结构 `[{id,title,artist,...}]` 与 LRC 文本；宿主的自动 / 手动匹配流程 |

**整体结构（三类通用）**：`var plugin = { 清单字段, 函数… }`，函数全部同步，`throw new Error('原因')` 报错。

**返回值速查**

| 函数 | 返回 |
|---|---|
| `getRecommendCategories()` | `[{id, name, children?}]` |
| `recommend(page, categoryId)` / `search(keyword, page, type)` | `{items:[item], albums?:[album], hasMore}` |
| `getAlbumInfo(album, page)` | `{album, items, albums?, hasMore}` |
| `getQualities(item)` | `[{id, label}]`，高→低 |
| `getMediaSource(item, qualityId)` | `{url, kind?, audioUrl?, headers?, backupUrls?, quality?, mime?}` |
| `searchLyrics({keyword,title,artist,durationMs})` | `[{id, title, artist, album?, durationMs?}]` |
| `getLyricById(id)` / `getLyric(item)` | LRC 文本（`getLyric` 可返回 `null`） |

## 参考实现

- 音乐：[`plugins/music-bilibili.js`](plugins/music-bilibili.js)（只取音频流）
- 视频：[`plugins/video-bilibili.js`](plugins/video-bilibili.js)（DASH 画面流 + 音频流、清晰度选择、分区排行）
