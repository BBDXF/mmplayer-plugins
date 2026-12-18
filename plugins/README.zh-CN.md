# 插件

28 个插件，每个都是**单文件、自包含的 `.js`**——部分从 [andyplayer](https://github.com/) 移植，部分为新写：歌词 4 个，音乐 18 个，视频 6 个。发布包不含这些插件；把需要的文件复制到 `<数据目录>/plugins`（或 `<程序目录>/plugins`）。
插件规范与示例见 `main` 分支：[PLUGIN-SPEC.md](https://github.com/BBDXF/mmplayer-plugins/blob/main/PLUGIN-SPEC.md)。

## 歌词

| 文件 | 插件 id | 类型 | 功能 | 第三方服务 |
|---|---|---|---|---|
| `lyrics-kuwo.js` | `mm.lyrics.kuwo` | 歌词 | 酷我歌词搜索；按 musicId 取时间轴歌词 | 酷我音乐 |
| `lyrics-lrclib.js` | `mm.lyrics.lrclib` | 歌词 | LRCLIB 社区歌词库；时间轴 LRC 优先；无配置、无 Cookie | LRCLIB |
| `lyrics-netease.js` | `mm.lyrics.netease` | 歌词 | 网易云歌词搜索；按歌曲 id 取时间轴 LRC 并合并翻译行 | 网易云音乐 |
| `lyrics-qq.js` | `mm.lyrics.qq` | 歌词 | QQ 音乐歌词搜索；按歌曲 mid 取时间轴 LRC 并合并翻译行；可选 Cookie | QQ 音乐 |

## 音乐与视频

| 文件 | 插件 id | 类型 | 功能 | 第三方服务 |
|---|---|---|---|---|
| `music-bilibili.js` | `mm.music.bilibili` | 音乐 | 搜索 / 推荐 / 播放 B 站视频音频；可选登录 Cookie 解锁收藏夹与合集 | 哔哩哔哩 |
| `music-hub.js` | `mm.music.hub` | 音乐 | 音乐聚合（参考洛雪的音源列表）：网易云（含无损镜像）/ 酷我 / 酷狗 / QQ音乐 合并在一个插件里；在线页“站点 / 平台”下拉选平台，或选“聚合”同时搜索全部平台（交错合并、去重）；各平台可选 Cookie；播放器“换源”可在其他平台找同一首歌。线路（地球按钮）：网易云 / 酷我 / QQ 音乐多一条“第三方代理（VIP）”线路，走热门洛雪自定义源的公开接口，匿名播放 VIP / 无版权歌（官方线路失败也会自动回退），酷狗暂无代理；公开接口随时可能失效 | MMPlayerEx + 洛雪自定义源公开接口 |
| `music-fnos.js` | `mm.music.fnos` | 音乐 | 飞牛 fnOS 自建音乐库：搜索 / 浏览 NAS 本地曲库并直出服务器原始文件（不转码，多为无损 FLAC/DSF），歌词来自服务器；需填服务器地址 + 用户名 + 密码；无匿名模式 | fnOS 飞牛音乐（自建） |
| `music-invidious.js` | `mm.music.invidious` | 音乐 | 经 Invidious 公共实例播放 YouTube 音频（4 个硬编码实例，失效自动换）；Piped 兜底；设置可配自定义实例（优先尝试）；无 Cookie、无歌词 | Invidious 实例（+ Piped 兜底） |
| `music-navidrome.js` | `mm.music.navidrome` | 音乐 | 自建 Navidrome / Subsonic 服务器：搜索、播放服务器原始文件不转码、歌词来自服务器；需填服务器地址 + 用户名 + 密码 | Navidrome（自建） |
| `music-radio-browser.js` | `mm.music.radio-browser` | 音乐 | Radio Browser 国际电台目录：推荐（按点击量热门台）+ 标签 / 国家分类浏览、按台名搜索；镜像自动故障转移，spec v3 线路可手动指定 de1/fi1/at1/nl1 镜像 | Radio Browser API |
| `music-radio-cn.js` | `mm.music.radio-cn` | 音乐 | 国内直播电台：蜻蜓 FM、喜马拉雅、云听 + Radio Browser 中国电台与央广静态流；按来源 / 省份 / 类别浏览；spec v3 线路同一电台在可用渠道间切换（蜻蜓主 / 备 CDN、喜马拉雅音质档位、云听直播 / 央广静态、Radio Browser 缓存 / 刷新地址） | 蜻蜓 FM、喜马拉雅、radio.cn |
| `video-bilibili.js` | `mm.video.bilibili` | 视频 | 哔哩哔哩视频：热门 / 分区排行 / 搜索，解析 BV、UP 合集、收藏夹链接；DASH 画面流 + 音频流（外挂音轨），可选清晰度；可选登录 Cookie 解锁收藏夹与高清 | 哔哩哔哩 |
| `video-invidious.js` | `mm.video.invidious` | 视频 | YouTube 视频：经 Invidious 公共实例热门 / 流行 / 关键词搜索，解析视频与播放列表链接；DASH 画面流 + 音频流（外挂音轨）多档清晰度，混合流兜底，Piped 接口救底；实例故障切换 + 健康记忆，设置可配自定义实例（优先尝试），大响应缓存 45 分钟 | Invidious / Piped |
| `video-live.js` | `mm.video.live` | 视频 | IPTV 直播：内置四份 GitHub 持续更新的频道表（综合精选 / 央视卫视 / 精选目录 / 联通高清），按来源与分组浏览、频道名搜索；同名频道跨列表合并为同一频道的线路（播放器「线路」按钮切换）；粘贴 M3U 地址当频道表、m3u8 / ts 流地址直接播放、频道名直接定位；设置可配自定义 M3U 地址；频道表缓存 24 小时 + 旧缓存兜底 + jsdelivr 镜像 | fanmingming/live（GitHub） |
| `video-cms.js` | `mm.video.cms` | 视频 | MacCMS V10 影视站：内置 7 个站（量子 / 非凡 / 电影天堂 / 光速 / 素博 / 暴风 / 极速），每个站是独立资源，在线页的站点下拉切换站点，分类浏览 + 关键词搜索（当前站）；条目 id 带站点；「线路」菜单列出本站播放源和其他站（按片名搜索匹配）；粘贴流地址、详情页链接或影片 ID 直接打开；设置可加额外站点 |
| `video-tvbox.js` | `mm.video.tvbox` | 视频 | TVBox 盒子配置影视：读取 TVBox 配置 JSON（默认心魔 yw.json——20 个 type=1 MacCMS 站 + 94 个 csp_XBPQ 规则站，设置可换），使用其中两类站点：**type=1 的 MacCMS 站点**（纯 JSON 接口直接解析，协议同 video-cms）与 **csp_XBPQ 规则站**——声明式「左&&右」定界符规则在本地解释（规则文件相对配置地址解析；规则只是数据，**不运行任何第三方代码**）；其他 type=3 站点（spider jar / drpy）**一律忽略**（直播 / 豆瓣 / B 站等条目因此不可用）；播放地址非直链时依次尝试：XBPQ 嗅探词流提取 → 配置里的**解析器（parses）**——JSON 解析接口、网页正则提取、302 直连（JS 驱动的解析页可能失败）；站点下拉切换资源站、分类浏览 + 关键词搜索（当前站）、「线路」菜单列出本站播放源、「换源」按片名在其他站搜索；粘贴 m3u8 / mp4 直链或可解析的播放页直接播放；XBPQ 站点仅支持 UTF-8 页面 | 心魔 yw.json（yw88075/tvbox）及其站点（设置可换） |
| `video-douban.js` | `mm.video.douban` | 视频 | 豆瓣榜单（只做发现）：分类 电影（华语 / 欧美 / 动画 / 高分 / 经典）+ 剧集（美剧 / 英剧 / 日剧 / 韩剧 / 综艺），顶部即「热门」，条目带豆瓣评分 / 海报 / 集数；点开影片自动在内置的 7 个 MacCMS 资源站（与 video-cms 相同）按片名搜索并播放第一个可直接播放的 m3u8 / mp4 直链，多集影片可「打开专辑」选集；搜索框 = 豆瓣关键词检索。局限：豆瓣接口为非官方 JSON 接口，可能限流；直接播放命中的第一集（换集用专辑）；只有网页播放地址的影片会提示而不解析（此类影片请用 TVBox 影视插件并配置解析器） | movie.douban.com 非官方 JSON 接口 |
| `video-home.js` | `mm.video.home` | 首页 | 视频首页 Hub（规范 §12）：在线页显示它的首页——分区 豆瓣热播（`mm.video.douban`）/ TVBox 推荐（`mm.video.tvbox` 前 3 个站点）/ B站热门（`mm.video.bilibili`）；点条目打开选集页或直接播放；搜索框跨 B站 / 豆瓣 / TVBox（默认站点）聚合搜索，结果标注来源插件；目标插件缺失 / 未启用时自动跳过；只通过宿主 hub 桥接调用目标插件的公开 API（1 跳、env / storage 不跨桥） | 与它所聚合的插件相同的服务 |
| `music-home.js` | `mm.music.home` | 首页 | 音乐首页 Hub（规范 §12）：在线页显示它的首页——分区 歌单推荐（`mm.music.hub` 的网易云歌单）/ B站音乐（`mm.music.bilibili`）/ 电台（`mm.music.radio-cn`）；搜索框跨 四平台聚合 + B站音乐 + 电台 聚合搜索（按标题 + 歌手去重），结果标注来源插件；各平台的登录 Cookie 仍在各目标插件自己的设置里填写；目标插件缺失 / 未启用时自动跳过 | 与它所聚合的插件相同的服务 |

被聚合替代的单平台插件（netease / netease-ex / kuwo / kugou / qqmusic）和几个很少用的源（5sing、audius、ccmixter、fma、internetarchive、jamendo、wikimedia）已移到 `plugins/archive/`：不再出现在官方插件列表里，但用 URL 安装仍可使用。

## 免责声明

这些插件调用**第三方公开 / 非官方接口**，接口不稳定，可能随时变更或失效，并可能受到频率限制、账号 / VIP 限制和地区限制。插件按“现状”提供，不作任何担保；如何使用由你自行负责，并须遵守相关服务条款与当地法律。内容版权归各自权利人所有。

## 合并方式

andyplayer 中 `config_common.js`（歌词插件还有 `lyrics_common.js`）是独立的辅助脚本。这里把辅助脚本按顺序拼接到每个插件前面（music-bilibili / netease：config_common + 插件；歌词：config_common + lyrics_common + 插件；radio-cn 不变），使每个文件独立可用。仅增加了 3 行注释头，逻辑未改动。

音乐插件文件末尾另有一小段包装代码，补齐 `getMediaSource` 的 `kind` / `quality` / `mime`（规范 v2）；原有字段与逻辑不变。

## 安装 / 禁用

- 发布包不含插件。
- 手动安装：把 `.js` 文件放进 `<程序目录>/plugins` 或 `<数据目录>/plugins`，重启。
- 应用内安装：插件页的“官方插件仓库”按钮列出本分支的插件，点击即装。
- URL 安装：插件页的「安装插件」框每行接受一个地址，把下面的块粘贴进去即可一次装齐（`github.com/.../blob/...` 链接自动改写为 raw 直链，raw 链接原样通过）。

歌词：

```
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/lyrics-kuwo.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/lyrics-lrclib.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/lyrics-netease.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/lyrics-qq.js
```

音乐与视频：

```
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-bilibili.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-fnos.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-hub.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-home.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-invidious.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-navidrome.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-radio-browser.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-radio-cn.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/video-bilibili.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/video-invidious.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/video-live.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/video-cms.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/video-tvbox.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/video-douban.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/video-home.js
```

- 禁用 / 移除：在应用的插件页关闭对应插件，或删除文件。
