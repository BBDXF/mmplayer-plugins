// MMPlayerEx video plugin: live TV (IPTV) channels from public M3U lists.
// Built-in sources: vbskycn/iptv, best-fan/iptv-sources, Hawaiine/Oasisic-IPTV, fanmingming/live; optional custom M3U URL via userVariables.
// Lists change slowly: cached 24 h per source, stale cache used when a refetch fails;
// raw.githubusercontent has a jsdelivr mirror fallback (GitHub raw is unreliable in mainland China).
// Channel playback is whatever the stream serves (m3u8 / ts); reachability depends on the viewer's
// network — 移动 / 联通 / IPv6 sources win on different networks.
// Spec v3 lines: the same channel appearing in several lists is one channel with several 线路 —
// getLines matches by normalized name (tvgName too), one line per distinct stream URL; list
// browsing is unchanged, duplicates still show under each source.
var LV_BUDGET = 14000; // total per-call budget; the host aborts a call at 15 s wall clock
var LV_TIMEOUT = 9000; // per-request cap (lists are 25-50 KB, they arrive in ~1 s when reachable)
var LV_CACHE_TTL = 86400000; // 24 h
var LV_RETRY_TTL = 1800000; // refetch a failed source at most every 30 min (stale cache meanwhile)
var LV_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var LV_SRCS = [
  {id: 'zbds', name: '综合精选', urls: ['https://live.zbds.top/tv/iptv4.m3u', 'https://cdn.jsdelivr.net/gh/vbskycn/iptv@master/tv/iptv4.m3u']},
  {id: 'bestfan', name: '央视卫视', urls: ['https://raw.githubusercontent.com/best-fan/iptv-sources/master/cn_all.m3u8', 'https://cdn.jsdelivr.net/gh/best-fan/iptv-sources@master/cn_all.m3u8']},
  {id: 'oasis', name: '精选目录', urls: ['https://raw.githubusercontent.com/Hawaiine/Oasisic-IPTV/main/output/live.m3u', 'https://cdn.jsdelivr.net/gh/Hawaiine/Oasisic-IPTV@main/output/live.m3u']},
  {id: 'index', name: '联通高清', urls: ['https://raw.githubusercontent.com/fanmingming/live/main/tv/m3u/index.m3u', 'https://cdn.jsdelivr.net/gh/fanmingming/live@main/tv/m3u/index.m3u']}
];
function lvHeaders() {return {'User-Agent': LV_UA, Accept: '*/*'};}
function lvErr(e) {return String((e && e.message) || e);}
function lvSources() {
  var custom = String(env.get('url') || '').trim();
  if (custom && /^https?:\/\//i.test(custom)) return [{id: 'custom', name: '自定义源', urls: [custom]}];
  return LV_SRCS;
}
// ---- M3U parsing ----------------------------------------------------------------------------------
// #EXTINF:-1 tvg-name=".." tvg-logo=".." group-title="..",NAME  followed by the stream URL line.
// Handles CRLF lists and #EXTGRP: groups; unknown attributes are ignored.
function lvParse(text) {
  var lines = String(text).split(/\r?\n/), out = [], i, j, line, t, m, name, url, grp, logo, tvg;
  for (i = 0; i < lines.length; i++) {
    line = lines[i];
    if (line.indexOf('#EXTINF') !== 0) continue;
    m = line.match(/group-title="([^"]*)"/); grp = m ? m[1] : '';
    m = line.match(/tvg-logo="([^"]*)"/); logo = m ? m[1] : '';
    m = line.match(/tvg-name="([^"]*)"/); tvg = m ? m[1] : '';
    name = line.slice(line.lastIndexOf(',') + 1).replace(/^\s+|\s+$/g, '');
    url = '';
    for (j = i + 1; j < lines.length; j++) {
      t = lines[j].replace(/^\s+|\s+$/g, '');
      if (!t) continue;
      if (t.charAt(0) === '#') {
        if (t.indexOf('#EXTGRP:') === 0) grp = t.slice(8).replace(/^\s+|\s+$/g, '');
        continue;
      }
      url = t;
      break;
    }
    if (name && url) out.push({name: name, group: grp, logo: logo, tvgName: tvg, url: url});
    i = j; // the URL line (or the end) is consumed
  }
  return out;
}
// ---- source loading ------------------------------------------------------------------------------
function lvStoreGet(key) {
  var c = storage.get(key);
  return (c && Array.isArray(c.channels) && c.channels.length) ? c : null;
}
// Load one source: fresh cache first; then mirrors in order, budget-aware; stale cache on total
// failure (with a 30 min retry cooldown so one dead source cannot eat the budget every call).
function lvLoad(src, start) {
  var key = 'lv:' + src.id, failKey = key + '.fail', cached = lvStoreGet(key), i, left, r;
  if (cached && Date.now() - (Number(cached.ts) || 0) < LV_CACHE_TTL) return cached.channels;
  if (cached && Date.now() - (Number(storage.get(failKey)) || 0) < LV_RETRY_TTL) return cached.channels;
  for (i = 0; i < src.urls.length; i++) {
    left = LV_BUDGET - (Date.now() - start) - 400;
    if (left < 2500) break;
    try {
      r = http.get(src.urls[i], lvHeaders(), {timeoutMs: Math.min(LV_TIMEOUT, left)});
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      if (String(r.body).indexOf('#EXTM3U') < 0) throw new Error('不是 M3U 播放列表');
      var channels = lvParse(r.body);
      if (!channels.length) throw new Error('未解析到频道');
      storage.set(key, {ts: Date.now(), channels: channels});
      storage.remove(failKey);
      return channels;
    } catch (e) { /* try the next mirror */ }
  }
  if (cached) {storage.set(failKey, Date.now()); return cached.channels;} // stale beats nothing
  throw new Error(src.name + ' 频道列表获取失败');
}
// Load any M3U URL (resolveUrl pastes), cached under one key keyed by the URL itself.
function lvLoadUrl(url, start) {
  var key = 'lv:customurl', cached = lvStoreGet(key);
  if (cached && cached.url === url) return cached.channels;
  var left = LV_BUDGET - (Date.now() - start) - 400;
  if (left < 2500) {
    if (cached && cached.url === url) return cached.channels;
    throw new Error('预算不足');
  }
  var r = http.get(url, lvHeaders(), {timeoutMs: Math.min(LV_TIMEOUT, left)});
  if (r.status !== 200) throw new Error('HTTP ' + r.status);
  if (String(r.body).indexOf('#EXTM3U') < 0) throw new Error('不是 M3U 播放列表');
  var channels = lvParse(r.body);
  if (!channels.length) throw new Error('未解析到频道');
  storage.set(key, {ts: Date.now(), url: url, channels: channels});
  return channels;
}
// All active sources; individually failing ones carry channels:null + error (partial results beat an error).
function lvAll(start) {
  var srcs = lvSources(), out = [], i;
  for (i = 0; i < srcs.length; i++) {
    try {out.push({src: srcs[i], channels: lvLoad(srcs[i], start), error: ''});}
    catch (e) {out.push({src: srcs[i], channels: null, error: lvErr(e)});}
  }
  return out;
}
function lvItem(srcId, idx, ch) {
  return {id: srcId + ':' + idx, title: ch.name, artist: ch.group || '其他', artwork: ch.logo || '', duration: 0, live: true,
    extra: {kind: 'live', url: ch.url, tvgName: ch.tvgName || '', group: ch.group || '其他'}};
}
function lvNorm(s) {return String(s == null ? '' : s).trim().toLowerCase();}
// Spec v3 lines: channels with the same normalized name (tvgName too) across all sources are
// lines of one channel; one line per distinct stream URL, the item's own channel stays first.
function lvLines(item, all) {
  var name = lvNorm(item && item.title), tvg = lvNorm(item && item.extra && item.extra.tvgName);
  var out = [], seen = {}, perSrc = {}, i, j, sid, ch;
  for (i = 0; i < all.length; i++) {
    sid = all[i].src.id;
    if (!all[i].channels) continue;
    for (j = 0; j < all[i].channels.length; j++) {
      ch = all[i].channels[j];
      if (lvNorm(ch.name) !== name && !(tvg && lvNorm(ch.tvgName) === tvg)) continue;
      if (seen[ch.url]) continue;
      seen[ch.url] = 1;
      perSrc[sid] = (perSrc[sid] || 0) + 1;
      out.push({id: sid + ':' + j, label: all[i].src.name + (perSrc[sid] > 1 ? ' #' + perSrc[sid] : '')});
    }
  }
  for (i = 0; i < out.length; i++) {
    if (out[i].id === String((item && item.id) || '')) {out.unshift(out.splice(i, 1)[0]); break;}
  }
  return out;
}
var plugin = {
  id: 'mm.video.live', name: 'IPTV 直播', version: '1.2.0', author: 'MMPlayerEx',
  description: '直播电视（IPTV）：内置四份 GitHub 持续更新的频道表（综合精选 / 央视卫视 / 精选目录 / 联通高清），按来源与分组浏览、频道名搜索；同名频道在多个来源 / 列表下重复出现时，它们是同一频道的不同线路——用播放器「线路」按钮切换（按流地址去重，当前频道排首位）；粘贴 M3U 地址可当频道表浏览，粘贴 m3u8 / ts 流地址直接播放，粘贴频道名直接定位；userVariables.url 可配置任意自定义 M3U 地址（设置后只用它）。频道表缓存 24 小时，拉取失败自动用旧缓存，raw.githubusercontent 不通时走 jsdelivr 镜像。怪癖：频道能否播放取决于网络——移动 / 联通 / IPv6 源在不同网络下互有胜负（部分频道需国内网络或 IPv6）；无 EPG / 回看；清晰度跟随流本身。',
  type: 'video',
  userVariables: [{key: 'url', name: '自定义 M3U 地址', hint: '留空使用内置源；填任意 M3U 直播列表地址（如 iptv-org 的国家列表），设置后只使用该源'}],
  getRecommendCategories: function () {
    var all = lvAll(Date.now()), cats = [], i, j, g, seen = {}, groups;
    for (i = 0; i < all.length; i++) {
      if (!all[i].channels) {cats.push({id: all[i].src.id, name: all[i].src.name}); continue;}
      groups = [];
      for (j = 0; j < all[i].channels.length; j++) {
        g = all[i].channels[j].group || '其他';
        if (!seen[g]) {seen[g] = 1; groups.push({id: all[i].src.id + ':' + g, name: g});}
      }
      cats.push({id: all[i].src.id, name: all[i].src.name + '（' + all[i].channels.length + '）', children: groups});
    }
    return cats;
  },
  recommend: function (page, category) {
    var start = Date.now(), p = Math.max(1, Number(page) || 1);
    var all = lvAll(start), c = String(category || ''), i, j, sid = c, grp = '', items, list;
    if (c.indexOf(':') >= 0) {sid = c.slice(0, c.indexOf(':')); grp = c.slice(c.indexOf(':') + 1);}
    for (i = 0; i < all.length; i++) {
      if (all[i].src.id !== sid) continue;
      if (!all[i].channels) throw new Error(all[i].error || '频道列表获取失败');
      list = all[i].channels;
      items = [];
      for (j = 0; j < list.length; j++) {
        if (grp && (list[j].group || '其他') !== grp) continue;
        items.push(lvItem(sid, j, list[j]));
      }
      return {items: items.slice((p - 1) * 20, p * 20), hasMore: items.length > p * 20};
    }
    throw new Error('未知分类：' + c);
  },
  search: function (keyword, page) {
    var start = Date.now(), p = Math.max(1, Number(page) || 1), k = String(keyword || '').toLowerCase();
    var all = lvAll(start), items = [], i, j, list, ch;
    for (i = 0; i < all.length; i++) {
      if (!all[i].channels) continue; // partial results beat an error
      list = all[i].channels;
      for (j = 0; j < list.length; j++) {
        ch = list[j];
        if ((ch.name + ' ' + (ch.tvgName || '') + ' ' + (ch.group || '')).toLowerCase().indexOf(k) < 0) continue;
        items.push(lvItem(all[i].src.id, j, ch));
      }
    }
    return {items: items.slice((p - 1) * 20, p * 20), hasMore: items.length > p * 20};
  },
  resolveUrl: function (text) {
    var value = String(text || '').trim(), i, j, all, list, ch, k = value.toLowerCase();
    if (/^https?:\/\//i.test(value)) {
      if (/\.m3u(\?|#|$)/i.test(value)) {
        var channels = lvLoadUrl(value, Date.now());
        var fname = value.split(/[?#]/)[0].split('/').pop() || 'M3U';
        try {fname = decodeURIComponent(fname);} catch (e) { /* keep raw */ }
        return {kind: 'album', album: {id: 'src:url', title: fname.replace(/\.[A-Za-z0-9]+$/, '') || 'M3U 列表',
          artist: '', artwork: '', count: channels.length, extra: {kind: 'live-list', url: value}}};
      }
      // any other URL: treat as a direct stream and pass it through
      var seg = value.split(/[?#]/)[0].split('/').pop() || '';
      var title = seg;
      try {title = decodeURIComponent(seg);} catch (e) { /* keep raw */ }
      title = title.replace(/\.[A-Za-z0-9]+$/, '') || '直播流';
      return {kind: 'song', song: {id: value, title: title, artist: '直播流', artwork: '', duration: 0, live: true,
        extra: {kind: 'live', url: value}}};
    }
    // bare text: locate a channel by name across all sources
    if (!value) throw new Error('请粘贴链接或输入频道名');
    all = lvAll(Date.now());
    for (i = 0; i < all.length; i++) {
      if (!all[i].channels) continue;
      list = all[i].channels;
      for (j = 0; j < list.length; j++) {
        ch = list[j];
        if (ch.name.toLowerCase().indexOf(k) < 0 && (ch.tvgName || '').toLowerCase().indexOf(k) < 0) continue;
        return {kind: 'song', song: lvItem(all[i].src.id, j, ch)};
      }
    }
    throw new Error('未找到频道：' + value);
  },
  getAlbumInfo: function (album, page) {
    var p = Math.max(1, Number(page) || 1);
    var url = String((album && album.extra && album.extra.url) || '');
    if (!/^https?:\/\//i.test(url)) throw new Error('播放列表地址无效');
    var channels = lvLoadUrl(url, Date.now());
    var srcId = String((album && album.id) || 'src:url'), items = [], j;
    for (j = (p - 1) * 30; j < channels.length && j < p * 30; j++) items.push(lvItem(srcId, j, channels[j]));
    var meta = {id: srcId, title: String((album && album.title) || 'M3U 列表'), artist: '', artwork: '',
      count: channels.length, extra: {kind: 'live-list', url: url}};
    return {album: meta, items: items, hasMore: p * 30 < channels.length};
  },
  // Spec v3 lines: the same channel in other sources / lists (one line per distinct stream URL).
  getLines: function (item) {
    if (!item || !item.extra || !item.extra.url) return [];
    return lvLines(item, lvAll(Date.now()));
  },
  getMediaSource: function (item, qualityId, lineId) {
    var url = String((item && item.extra && item.extra.url) || ''), line = null;
    var all, i, pos, sid, idx, ch;
    if (lineId != null && lineId !== '' && String(lineId) !== String((item && item.id) || '')) {
      all = lvAll(Date.now()); // cached; unknown lineId simply keeps the default url
      pos = String(lineId).lastIndexOf(':');
      if (pos > 0) {
        sid = String(lineId).slice(0, pos);
        idx = Number(String(lineId).slice(pos + 1));
        for (i = 0; i < all.length; i++) {
          if (all[i].src.id === sid && all[i].channels && all[i].channels[idx]) {
            ch = all[i].channels[idx];
            url = ch.url;
            line = {id: String(lineId), label: all[i].src.name};
            break;
          }
        }
      }
    }
    if (!url && item && /^https?:\/\//i.test(String(item.id || ''))) url = String(item.id);
    if (!/^https?:\/\//i.test(url)) throw new Error('频道地址无效');
    var res = {url: url, kind: 'video', headers: lvHeaders(), backupUrls: []};
    if (line) res.line = line;
    if (/\.m3u8(\?|#|$)/i.test(url)) res.mime = 'application/x-mpegURL';
    else if (/\.ts(\?|#|$)/i.test(url)) res.mime = 'video/mp2t';
    return res;
  }
};