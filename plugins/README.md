# Plugins

Twenty-eight plugins, each a **single self-contained `.js` file** — some ported from [andyplayer](https://github.com/), some new: 4 lyrics, 18 music, 6 videos. Release packages do not include them; copy the files you want into `<dataDir>/plugins` (or `<exe dir>/plugins`).
The plugin spec and examples are on the `main` branch: [PLUGIN-SPEC.md](https://github.com/BBDXF/mmplayer-plugins/blob/main/PLUGIN-SPEC.md).

## Lyrics

| File | Plugin id | Type | What it does | Third-party service |
|---|---|---|---|---|
| `lyrics-kuwo.js` | `mm.lyrics.kuwo` | lyrics | Kuwo lyric search by keyword; timed lyrics by musicId | Kuwo |
| `lyrics-lrclib.js` | `mm.lyrics.lrclib` | lyrics | LRCLIB open community lyrics database; timed LRC preferred; no config, no cookie | LRCLIB |
| `lyrics-netease.js` | `mm.lyrics.netease` | lyrics | NetEase Cloud lyric search; timed LRC by song id with translated lines merged | NetEase Cloud Music |
| `lyrics-qq.js` | `mm.lyrics.qq` | lyrics | QQ Music lyric search; timed LRC by song mid with translated lines merged; optional cookie | QQ Music |

## Music and video

| File | Plugin id | Type | What it does | Third-party service |
|---|---|---|---|---|
| `music-bilibili.js` | `mm.music.bilibili` | music | search / recommend / play audio of Bilibili videos; optional login cookie unlocks favorites & collections | Bilibili |
| `music-hub.js` | `mm.music.hub` | music | Music hub (LXMusic-style source list): 网易云 (with the lossless mirror) / 酷我 / 酷狗 / QQ音乐 behind one plugin; pick a platform with the online page's source dropdown or search all ("聚合", merged and de-duplicated); per-platform optional cookies; the host's 换源 finds the same song on other platforms. Lines (globe button): 网易云 / 酷我 / QQ 音乐 get a "第三方代理（VIP）" line backed by public endpoints taken from popular LXMusic custom sources (anonymous VIP / no-copyright playback, also the automatic fallback when the official API fails); 酷狗 has no proxy yet; these public endpoints can disappear at any time | MMPlayerEx + public LXMusic source endpoints |
| `music-fnos.js` | `mm.music.fnos` | music | fnOS / 飞牛 NAS "飞牛音乐" private library: search / browse your NAS music and stream the server's original files (often lossless FLAC/DSF) without transcoding; lyrics from the server; serverUrl + username + password required; no anonymous mode | fnOS 飞牛音乐 (self-hosted) |
| `music-invidious.js` | `mm.music.invidious` | music | YouTube audio via public Invidious instances (4 hardcoded, auto-failover); Piped fallback; optional custom instances via settings (tried first); no cookie, no lyrics | Invidious instances (+ Piped fallback) |
| `music-navidrome.js` | `mm.music.navidrome` | music | self-hosted Navidrome / Subsonic server: search, play original files without transcoding, lyrics from the server; server URL + username + password required | Navidrome (self-hosted) |
| `music-radio-browser.js` | `mm.music.radio-browser` | music | Radio Browser international internet-radio directory; recommend (top-clicked stations) + browse by tag / country categories; search by station name; mirror auto-failover, spec v3 lines pick a specific de1/fi1/at1/nl1 mirror | Radio Browser API |
| `music-radio-cn.js` | `mm.music.radio-cn` | music | China live radio: Qingting FM, Ximalaya, Yunting + Radio Browser China stations and CNR static streams; browse by source / province / genre; spec v3 lines switch a station between its available routes (Qingting CDNs, Ximalaya bitrates, Yunting / CNR-static, Radio Browser cached / refreshed) | Qingting FM, Ximalaya, radio.cn |
| `video-bilibili.js` | `mm.video.bilibili` | video | Bilibili videos: popular / category rankings / search, BV / season / favorites links; DASH picture + audio streams (external audio track) with quality choice; optional login cookie unlocks favorites & HD | Bilibili |
| `video-invidious.js` | `mm.video.invidious` | video | YouTube via public Invidious instances: trending / popular / keyword search, watch / playlist link resolving; DASH picture + audio streams (external audio track) with quality tiers, muxed fallback, Piped last resort; instance failover with health memory, optional custom instances via settings (tried first), 45-min response cache | Invidious / Piped |
| `video-live.js` | `mm.video.live` | video | Live TV (IPTV): four built-in, regularly updated GitHub channel lists (综合精选 / 央视卫视 / 精选目录 / 联通高清) browsable by source & group, channel-name search; same-name channels across lists become lines (线路) of one channel, switchable in the player; paste an M3U URL to browse it, an m3u8 / ts stream URL to play it directly, or a channel name to jump to it; custom M3U URL via settings; 24-h list cache with stale fallback + jsdelivr mirror | fanmingming/live (GitHub) |
| `video-cms.js` | `mm.video.cms` | video | MacCMS V10 resource sites: 7 built-in sites (量子 / 非凡 / 电影天堂 / 光速 / 素博 / 暴风 / 极速), each a separate resource switched with the online page's site dropdown, category browsing + keyword search (current site); item ids carry the site; the 线路 menu lists the site's play sources, the host's 换源 searches the other sites by title; paste stream / detail links or vod ids; extra sites via settings |
| `video-tvbox.js` | `mm.video.tvbox` | video | TVBox box-config player: reads a TVBox config JSON (default 心魔 yw.json — 20 type-1 MacCMS sites + 94 csp_XBPQ rule sites, `configUrl` in settings) and uses two kinds of sites: **type 1 MacCMS sites** (plain JSON APIs, same protocol as `mm.video.cms`) and **csp_XBPQ rule sites** — declarative 左&&右 delimiter rules interpreted locally (rule files fetched relative to the config url; rules are data, no third-party code is ever run); other type 3 sites (spider jar / drpy) are **ignored** (live / douban / bili entries therefore unavailable); when a play url is not a direct stream, tried in order: XBPQ 嗅探词 stream sniffing → the config's **parses** (jx) array — JSON parse APIs, regex-extracted html streams, 302 redirects (WebView-sniffing jx pages may fail); per-site source dropdown, category browse + keyword search (current site), the 线路 menu lists the site's play sources, the host's 换源 searches the other sites by title; paste m3u8 / mp4 stream links or parseable player pages; XBPQ sites are utf-8 pages only | 心魔 yw.json (yw88075/tvbox) and its sites (`configUrl` in settings) |
| `video-douban.js` | `mm.video.douban` | video | Douban rankings (discovery only): categories 电影（华语 / 欧美 / 动画 / 高分 / 经典）+ 剧集（美剧 / 英剧 / 日剧 / 韩剧 / 综艺）with 热门 as the top pick, items show Douban rating / poster / episode count; clicking an item searches the 7 built-in MacCMS sites (same list as `video-cms`) by title and plays the first direct m3u8 / mp4 stream, multi-episode titles expose episodes via the album; the search box is Douban keyword search. Limitations: Douban endpoints are unofficial (may rate-limit); the first matching episode plays directly (episode picker = the album); titles whose sites only answer with web pages are reported instead of parsed (use `mm.video.tvbox` with a config carrying parses) | movie.douban.com unofficial JSON endpoints |
| `video-home.js` | `mm.video.home` | hub | Video homepage hub (spec §12): the online page shows its homepage — sections 豆瓣热播 (`mm.video.douban`) / TVBox 推荐 (first three sites of `mm.video.tvbox`) / B站热门 (`mm.video.bilibili`); clicking an item opens the episode page or plays directly; the search box fans out over B站 / 豆瓣 / TVBox (default site) and tags every result with its source plugin; a missing / disabled target plugin is skipped automatically; it only calls the target plugins' public APIs through the host's hub bridge (one hop, env / storage never cross) | same services as the plugins it aggregates |
| `music-home.js` | `mm.music.home` | hub | Music homepage hub (spec §12): the online page shows its homepage — sections 歌单推荐 (`mm.music.hub`'s 网易云 playlists) / B站音乐 (`mm.music.bilibili`) / 电台 (`mm.music.radio-cn`); the search box fans out over the four-platform 聚合 + B站音乐 + radio (de-duplicated by title + artist) and tags every result with its source plugin; cookies stay in each target plugin's own settings; a missing / disabled target plugin is skipped automatically | same services as the plugins it aggregates |

The single-platform plugins that the hub replaces (netease / netease-ex / kuwo / kugou / qqmusic) and a few rarely used ones (5sing, audius, ccmixter, fma, internetarchive, jamendo, wikimedia) were moved to `plugins/archive/`; they are no longer listed in the official repository but still work if installed by URL.

## Disclaimer

These plugins call **third-party public / unofficial APIs** that are unstable and can change or stop working at any time. They may be subject to rate limits, account / VIP restrictions and regional restrictions. They are provided as is, without warranty; you are responsible for how you use them and for complying with the services' terms and local law. Content belongs to its respective owners.

## How they were merged

In andyplayer, `config_common.js` (and `lyrics_common.js` for lyrics plugins) are separate helper scripts. Here the helpers are concatenated in front of each plugin (music-bilibili/netease: config_common + plugin; lyrics: config_common + lyrics_common + plugin; radio-cn: unchanged) so each file stands alone. A 3-line comment header was added; the logic is unchanged.

Music plugin files end with a small wrapper that fills in `kind` / `quality` / `mime` of the `getMediaSource` result (spec v2); the original fields and logic are unchanged.

## Install / disable

- Release packages do not include plugins.
- Manual: copy the `.js` files into `<exe dir>/plugins` or `<dataDir>/plugins`, then restart.
- In the app: the plugin page's "官方插件仓库" button lists this branch's plugins; click one to install it.
- URL install: the plugin page's **安装插件** field accepts one URL per line, so paste a block below to install them all at once (`github.com/.../blob/...` links are rewritten to their raw form; raw links pass through).

Lyrics:

```
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/lyrics-kuwo.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/lyrics-lrclib.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/lyrics-netease.js
https://raw.githubusercontent.com/BBDXF/mmplayer-plugins/mmplayer-ex/plugins/lyrics-qq.js
```

Music and video:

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

- Disable / remove: switch the plugin off in the app's plugin page, or delete the file.
