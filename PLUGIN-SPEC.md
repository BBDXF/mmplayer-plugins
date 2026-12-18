> 本文是 **MMPlayerEx**（音乐 + 视频播放器）的插件规范。三类插件的可运行示例见 [`examples/`](examples/)。
> MMPlayer（纯音乐版）使用其中 music / lyrics 的子集（不含 `video`、`kind`、`audioUrl`）。

# 插件规范（音频 / 视频）v3

MMPlayerEx 沿用 andyplayer 的单文件插件格式，并在其上加入 **视频类** 插件与 **外挂音轨**（`audioUrl`）字段。
**已有的 music / lyrics 插件无需任何修改**；v2 的所有新增字段都是可选的，宿主忽略不认识的字段。

> **v3 = v2 + 线路（lines）+ mirrors 约定**（§7）：新增可选函数 `getLines(item)` 与 `getMediaSource` 的第 3 参数 `lineId`，
> 以及 key 为 `mirrors` 的 `userVariables` 约定。纯增量、**无新清单字段**：宿主按函数存在性检测能力，
> 旧 v2 插件在新宿主照常工作，新插件在旧宿主上退化可用（线路按钮消失，默认线路照常播放）。

## 1. 文件与沙箱

- 单个自包含的 ES5 脚本，定义全局 `var plugin = { ... }`；不能 `import`，不能依赖其他文件（公共辅助代码请直接合并进文件）。
- 所有函数**同步**（返回 Promise 视为错误）；返回值必须可 JSON 序列化，最大 3 MB；单次调用最长 15 秒。
- 可用对象：`http.get / http.post`、`storage`（按插件持久化）、`env`（用户配置，只读）、`crypto`（md5 / sha / hmac / aes / rsa）、`util`（hex / base64）、`console`。
- `http.get(url, headers?, opts?)` / `http.post(url, body, headers?, opts?)`：`headers` 为键值对象；`opts` 可选 `followRedirects`（默认 true）、`timeoutMs`（上限 12000）、`encoding`（强制响应体字符集，如 `'gbk'`；缺省 / `'auto'` 为自动探测）。返回 `{status, headers, body, encoding}`：`body` 一律为 **UTF-8 字符串**——宿主自动把 GBK / GB18030 / BIG5 / UTF-16 等响应体转成 UTF-8（探测顺序：BOM → `Content-Type` 的 charset → 合法 UTF-8 直通 → 前 4 KB `<meta charset>` / `<?xml encoding>` 嗅探；探测不到或转换失败则原样返回），`encoding` 为实际使用的源字符集（空串 = 未转换）。老宿主不转换、`encoding` 字段缺失：需要时插件可显式传 `encoding` 自行兜底。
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
| `login` | 否 | `{type:'webview', url, cookieDomains:[...]}`：由宿主拉起网页登录并把 Cookie 写进 `userVariables.cookie`（宿主支持度见 §8） |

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
| `getLines(item)` | 可选：**线路**列表 `[{id, label}]`，首选在前；宿主据此显示“线路”按钮，见 §7 |
| `getMediaSource(item, qualityId, lineId?)` | **取播放地址**，见 §5 与 §7；播放前才调用，地址不入库 |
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
getMediaSource: function (item, qualityId, lineId) {
  return {
    url: 'https://...',            // 必填：主流，仅接受 http(s)
    kind: 'video',                 // 可选：'audio' | 'video'；缺省 = 按插件 type（music→audio，video→video）
    audioUrl: 'https://...',       // 可选：分离的音频流（DASH）；宿主作为外挂音轨与 url 同步播放
    headers: {'User-Agent': '...', Referer: '...'},  // 可选：对 url 与 audioUrl 都生效
    backupUrls: [],                // 可选：主流失败时依序尝试
    line: {id: '0', label: '量子线路'},  // 可选：实际使用的线路（仅展示，见 §7）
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

## 7. 线路（lines）与 mirrors（v3 新增）

**`getLines(item)`**（可选函数）：返回 `[{id, label}]`，首选线路在前。一条“线路”是取得**同一条目**的另一种方式：
同一影片的不同播放源（CMS 线路）、同一频道出现在不同频道表 / 列表（直播）、镜像 / CDN 路由。
宿主仅在插件实现该函数且返回 **≥ 2** 条时显示“线路”按钮；用户选线后，宿主带该线路 `id` 重新调用 `getMediaSource`。

**`getMediaSource(item, qualityId, lineId)`**：第 3 参数 `lineId`（string | undefined）。
`undefined` / 未知值 → 默认线路（第一条）。返回值可带信息性 `line: {id, label}`（实际使用的线路，仅展示）。
旧宿主从不传 `lineId`，**默认路径必须独立可用**——播放不得依赖线路信息。

**宿主失败顺序**：当前线路的 `backupUrls` → `getLines` 的下一条线路（宿主带该 `lineId` 再次调用 `getMediaSource`）
→ 用户手动“换源”（见下）。已把其他线路地址塞进 `backupUrls` 的插件可以保留（帮助旧宿主）。

**换源（音乐 / 视频 / 直播通用，宿主功能）**：“线路”是同一条目的取流路径；“换源”是用**名字**去别处找同名条目，不使用 id。
宿主用条目的标题（可由条目顶层可选字段 `query` 覆盖，如 CMS 的分集条目用影片名；音乐再加歌手）调用同类型插件的
`search(keyword, page, type, sourceId)`，按标题 / 歌手 / 时长打分，每个来源列出最匹配的一条，用户选定后仅替换这一次播放。

- `search` 的第 4 个参数 `sourceId`（可选）：只在该插件内的这个来源中搜索；不识别它的插件忽略即可。
- **`getSources()`**（可选函数）：返回 `[{id, label}]`，表示插件内部的多个来源（CMS 的各站点、直播的各列表、LX 的各平台）。
  宿主对每个来源分别搜索；没有该函数的插件视为单一来源，且只在“别的插件”中被搜索。
- 条目可带顶层可选字段 `query`（string）：换源时用来搜索的文本，缺省为 `title`。
- **`getSearchSeeds(item, sourceId?)`**（可选函数）：返回**字符串数组**——该条目的备选搜索关键词
  （片名变体：去季号 / 年份后缀、原名、译名等；建议 ≤ 2 个，必须是确定性的纯文本变换，不要联网）。
  宿主换源时在当前插件上调用它，把每个关键词与 `query` / `title` 依次拿去搜索（某个关键词有结果即停止，
  按标题打分）。未实现该函数的插件行为不变（只按 `query` / `title` 搜索）。
- **在线页选来源**：插件实现 `getSources()` 且返回 ≥ 2 个来源时，宿主在“插件”下拉旁显示“站点 / 平台”下拉；所选 `id` 作为
  **最后一个参数**传给 `getRecommendCategories(sourceId)`、`recommend(page, category, sourceId)`、`search(keyword, page, type, sourceId)`。
  `sourceId` 缺省 / 未知 → 第一个来源；旧宿主不传，插件须在无 `sourceId` 时仍可独立工作。
- 无新清单字段；旧宿主忽略这些函数 / 参数。

**`mirrors` 约定**：key 为 `mirrors` 的 `userVariables` 项（纯多行文本，每行一个 base URL / 实例地址，按顺序尝试；
在内置地址之前还是之后由插件自行说明）。纯文本，所以旧宿主把它当普通设置字段显示。
宿主不提供镜像 API；轮换由插件自己实现（未来的 `host.*` 辅助函数按存在性检测）。

**插件作者兼容性**：

- 新增参数 / 函数全部可选；不得要求线路信息才能播放。
- 新宿主 API 按函数存在性检测（宿主检查 `plugin` 上函数是否存在；**没有新的清单字段**）。
- `type:'video'` 在只认识 music / lyrics 的宿主（MMPlayer 纯音乐版）中被忽略。
- 旧 v2 插件在新宿主上无需修改照常工作；新插件在旧宿主上退化可用。

## 8. 宿主支持度（MMPlayerEx）

| 能力 | 状态 |
|---|---|
| `type:'video'` 插件加载、管理、在“在线”页的视频分类中推荐 / 搜索 / 合集 | 已支持 |
| `getLines` 线路按钮、`getMediaSource` 的 `lineId` | 已支持（按函数存在性检测，无新清单字段；不实现 `getLines` 的插件不显示线路按钮） |
| 来源下拉与换源（`getSources`、`sourceId`、条目 `query`） | 已支持（在线页“站点 / 平台”下拉；右键菜单 / 播放栏“换源”，只换本次播放） |
| 换源搜索种子（`getSearchSeeds`） | 已支持（按函数存在性检测，无新清单字段；未实现时只按 `query` / `title` 搜索） |
| `http` 响应体字符集自动转换（§1） | 已支持（BOM / Content-Type / meta 嗅探 → UTF-8；`opts.encoding` 可强制；响应带 `encoding` 字段。老宿主不转换——GBK 站点会乱码） |
| `getMediaSource` 的 `kind:'video'` / `audioUrl` 播放 | 规划中（本规范先行，插件可按此编写） |
| `login` 网页登录取 Cookie | 暂不支持，请手动把 Cookie 粘贴到插件设置 |

## 9. 实现要点

- [ ] `id` / `type` / 文件名一致；`version` 每次改动递增
- [ ] 所有函数同步、无 Promise；返回值可 JSON 序列化
- [ ] `duration` 用毫秒；`artwork` 用绝对 `https` URL
- [ ] `getMediaSource` 带齐 `headers`（Referer / User-Agent 等），并按 §5 处理 `qualityId`
- [ ] 实现了 `getLines` 时：`lineId` 缺省 / 未知回退默认线路；`backupUrls` 填当前线路的备用地址（帮助旧宿主）
- [ ] 无必填配置时匿名也能搜索 / 推荐；需要登录的功能给出明确提示
- [ ] 错误信息可读，限流 / 风控时不要无限重试
- [ ] 文件头加免责声明：使用第三方非官方接口，可能随时失效

## 10. 本次同步（规范 v2 对现有插件的影响）

- **18 个 music 插件**：`getMediaSource` 统一补齐 `kind`（`'audio'`）、`quality`、`mime`——插件原本已返回的字段一律保留，缺的由文件末尾一小段包装代码补上（`mime` 缺省时按 URL 扩展名推断）；版本号各 +0.1.0。音频插件不使用 `audioUrl`。
- **4 个 lyrics 插件**：接口（`searchLyrics` / `getLyricById`）与 v2 一致，无需改动。
- **`video-bilibili.js`**：按 v2 新写，返回 `kind:'video'`、`url` + `audioUrl`、`quality`、`mime`。
- 对宿主：新增字段全部可选；缺省 `kind` 时按插件 `type` 推断，旧版宿主会忽略不认识的字段，不会因此出错。

## 11. 三类插件 demo（`examples/`）

三个文件都能直接运行，每一行都有注释，重点看结构和返回值：

| 文件 | `type` | 实现的函数 | 讲什么 |
|---|---|---|---|
| [`demo-music.js`](examples/demo-music.js) | `music` | 推荐、搜索、专辑详情、音质、取流 | 清单字段；条目 `item` / 合集 `album` / 结果 `{items, albums, hasMore}`；`getMediaSource` 各字段 |
| [`demo-video.js`](examples/demo-video.js) | `video` | 推荐、搜索、清晰度、线路、取流 | 与音乐插件的唯一差别：`type` 与 `getMediaSource`——单条混合流只给 `url`，画面 / 音频分离给 `url` + `audioUrl`；`getLines` + `lineId` 线路切换（2 条假线路）与 `mirrors` 镜像约定 |
| [`demo-lyrics.js`](examples/demo-lyrics.js) | `lyrics` | `searchLyrics`、`getLyricById` | 候选结构 `[{id,title,artist,...}]` 与 LRC 文本；宿主的自动 / 手动匹配流程 |

**整体结构（三类通用）**：`var plugin = { 清单字段, 函数… }`，函数全部同步，`throw new Error('原因')` 报错。

**返回值速查**

| 函数 | 返回 |
|---|---|
| `getRecommendCategories()` | `[{id, name, children?}]` |
| `recommend(page, categoryId)` / `search(keyword, page, type)` | `{items:[item], albums?:[album], hasMore}` |
| `getAlbumInfo(album, page)` | `{album, items, albums?, hasMore}` |
| `getQualities(item)` | `[{id, label}]`，高→低 |
| `getLines(item)` | `[{id, label}]`，首选在前（≥ 2 条时宿主显示“线路”按钮，见 §7） |
| `getMediaSource(item, qualityId, lineId?)` | `{url, kind?, audioUrl?, headers?, backupUrls?, line?, quality?, mime?}` |
| `searchLyrics({keyword,title,artist,durationMs})` | `[{id, title, artist, album?, durationMs?}]` |
| `getLyricById(id)` / `getLyric(item)` | LRC 文本（`getLyric` 可返回 `null`） |
