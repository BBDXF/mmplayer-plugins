# 插件

26 个插件，每个都是**单文件、自包含的 `.js`**——部分从 [andyplayer](https://github.com/) 移植，部分为新写：歌词 4 个，音乐 18 个，视频 4 个。发布包不含这些插件；把需要的文件复制到 `<数据目录>/plugins`（或 `<程序目录>/plugins`）。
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
| `music-5sing.js` | `mm.music.5sing` | 音乐 | 5sing（中国原创音乐基地）原创 / 翻唱 / 伴奏；sq/hq/lq 三档；匿名可用 | 5sing（酷狗） |
| `music-audius.js` | `mm.music.audius` | 音乐 | Audius 去中心化音乐平台源（欧美独立 / 电子为主）：推荐（trending 热门曲目）+ 流派分类浏览、歌曲搜索；免费曲目即完整 MP3 320K；可选 apiKey 仅个别受限曲目需要；歌词先试 Audius lrc 接口，落空再查 LRCLIB | Audius（+ LRCLIB 兜底） |
| `music-bilibili.js` | `mm.music.bilibili` | 音乐 | 搜索 / 推荐 / 播放 B 站视频音频；可选登录 Cookie 解锁收藏夹与合集 | 哔哩哔哩 |
| `music-ccmixter.js` | `mm.music.ccmixter` | 音乐 | ccMixter CC 混音池：搜索 + FLAC/OGG/MP3 下载；匿名可用，无需登录 | ccMixter |
| `music-fma.js` | `mm.music.fma` | 音乐 | Free Music Archive CC 免费音乐，多为 320K MP3（部分 FLAC）；匿名可用，无需登录 | Free Music Archive |
| `music-fnos.js` | `mm.music.fnos` | 音乐 | 飞牛 fnOS 自建音乐库：搜索 / 浏览 NAS 本地曲库并直出服务器原始文件（不转码，多为无损 FLAC/DSF），歌词来自服务器；需填服务器地址 + 用户名 + 密码；无匿名模式 | fnOS 飞牛音乐（自建） |
| `music-internetarchive.js` | `mm.music.internetarchive` | 音乐 | 互联网档案馆音频：公有版权 / 独立厂牌 / 现场录音，常有 FLAC；条目检索并展开为单曲；匿名可用 | Internet Archive |
| `music-invidious.js` | `mm.music.invidious` | 音乐 | 经 Invidious 公共实例播放 YouTube 音频（4 个硬编码实例，失效自动换）；Piped 兜底；设置可配自定义实例（优先尝试）；无 Cookie、无歌词 | Invidious 实例（+ Piped 兜底） |
| `music-jamendo.js` | `mm.music.jamendo` | 音乐 | Jamendo CC 独立音乐：走带逐路径签名的公开接口，约 128–160kbps VBR 整首下载；匿名可用，无需 client_id | Jamendo |
| `music-kugou.js` | `mm.music.kugou` | 音乐 | 酷狗搜索 / 播放地址解析 / 歌词 / 榜单；可选 Cookie 解锁 VIP / 更高音质；匿名可播完整 128K | 酷狗（m.kugou.com） |
| `music-kuwo.js` | `mm.music.kuwo` | 音乐 | 酷我搜索 / 经车机接口按音质取链（FLAC / 320K / 192K OGG / 128K）；歌词内置；可选 Cookie | 酷我音乐 |
| `music-navidrome.js` | `mm.music.navidrome` | 音乐 | 自建 Navidrome / Subsonic 服务器：搜索、播放服务器原始文件不转码、歌词来自服务器；需填服务器地址 + 用户名 + 密码 | Navidrome（自建） |
| `music-netease-ex.js` | `mm.music.netease-ex` | 音乐 | 网易云 EX 版：与 `music-netease.js` 相同，另加 GD 音乐台公开镜像前置步骤，无损 / Hi-Res 时先匿名取 FLAC，失败自动回落到官方播放接口；spec v3 线路可在「GD 镜像」与「网易官方」间切换 | 网易云音乐 + music-api.gdstudio.xyz 镜像 |
| `music-netease.js` | `mm.music.netease` | 音乐 | 网易云音乐搜索 / 推荐 / 专辑 / 歌单 / 播放 / 歌词；可选 Cookie 解锁每日推荐与 VIP 音质 | 网易云音乐 |
| `music-qqmusic.js` | `mm.music.qqmusic` | 音乐 | QQ 音乐搜索 / 播放 / 歌词，五档音质；可选 Cookie 解锁 VIP 与更高音质 | QQ 音乐 |
| `music-radio-browser.js` | `mm.music.radio-browser` | 音乐 | Radio Browser 国际电台目录：推荐（按点击量热门台）+ 标签 / 国家分类浏览、按台名搜索；镜像自动故障转移，spec v3 线路可手动指定 de1/fi1/at1/nl1 镜像 | Radio Browser API |
| `music-radio-cn.js` | `mm.music.radio-cn` | 音乐 | 国内直播电台：蜻蜓 FM、喜马拉雅、云听 + Radio Browser 中国电台与央广静态流；按来源 / 省份 / 类别浏览；spec v3 线路同一电台在可用渠道间切换（蜻蜓主 / 备 CDN、喜马拉雅音质档位、云听直播 / 央广静态、Radio Browser 缓存 / 刷新地址） | 蜻蜓 FM、喜马拉雅、radio.cn |
| `music-wikimedia.js` | `mm.music.wikimedia` | 音乐 | 维基共享资源公有版权 / CC 音频，常有 FLAC/OGG 原文件；MediaWiki API；匿名可用 | Wikimedia Commons |
| `video-bilibili.js` | `mm.video.bilibili` | 视频 | 哔哩哔哩视频：热门 / 分区排行 / 搜索，解析 BV、UP 合集、收藏夹链接；DASH 画面流 + 音频流（外挂音轨），可选清晰度；可选登录 Cookie 解锁收藏夹与高清 | 哔哩哔哩 |
| `video-invidious.js` | `mm.video.invidious` | 视频 | YouTube 视频：经 Invidious 公共实例热门 / 流行 / 关键词搜索，解析视频与播放列表链接；DASH 画面流 + 音频流（外挂音轨）多档清晰度，混合流兜底，Piped 接口救底；实例故障切换 + 健康记忆，设置可配自定义实例（优先尝试），大响应缓存 45 分钟 | Invidious / Piped |
| `video-live.js` | `mm.video.live` | 视频 | IPTV 直播：内置四份 GitHub 持续更新的频道表（综合精选 / 央视卫视 / 精选目录 / 联通高清），按来源与分组浏览、频道名搜索；同名频道跨列表合并为同一频道的线路（播放器「线路」按钮切换）；粘贴 M3U 地址当频道表、m3u8 / ts 流地址直接播放、频道名直接定位；设置可配自定义 M3U 地址；频道表缓存 24 小时 + 旧缓存兜底 + jsdelivr 镜像 | fanmingming/live（GitHub） |
| `video-cms.js` | `mm.video.cms` | 视频 | MacCMS V10 影视站：内置量子 / 非凡 / 电影天堂 / 光速 / 素博 / 暴风 / 极速资源站，分类浏览 + 关键词搜索；影片点开即播（自动选 m3u8 线路），多集影片「打开专辑」选集，其他播放源经播放器「线路」按钮切换（跨线路自动备份）；粘贴流地址、详情页链接或影片 ID 直接打开；设置可配任意 MacCMS 站点或镜像接口；分类缓存 6 小时、详情缓存 30 分钟 | MacCMS provide/vod |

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
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-5sing.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-audius.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-bilibili.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-ccmixter.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-fma.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-fnos.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-internetarchive.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-invidious.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-jamendo.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-kugou.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-kuwo.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-navidrome.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-netease-ex.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-netease.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-qqmusic.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-radio-browser.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-radio-cn.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/music-wikimedia.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/video-bilibili.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/video-invidious.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/video-live.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/video-cms.js
```

- 禁用 / 移除：在应用的插件页关闭对应插件，或删除文件。
