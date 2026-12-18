// MMPlayerEx video plugin: 豆瓣榜单 (Douban discovery + cross-site playback).
// Discovery comes from Douban's unofficial JSON endpoints (movie.douban.com/j/search_subjects
// and /j/subject_suggest) -- the same ones TVBox-family apps use: title / poster / rating /
// episode info. Douban pages are DATA only; nothing from Douban is ever executed.
// Playback: clicking a Douban item searches a small embedded list of MacCMS (苹果CMS) resource
// sites by TITLE (the same protocol as mm.video.cms / mm.video.tvbox type-1) and plays the first
// direct m3u8/mp4 stream found; multi-episode titles expose their episodes via 「打开专辑」.
// Known limits (v1): the first matching episode plays directly (episode picker = the album);
// titles whose sites only answer with web pages (needing jx parsing) are reported, not parsed --
// use mm.video.tvbox with a config that carries parses for those; Douban's endpoints are
// unofficial (may rate-limit or change); the resource sites are mostly China-reachable.
var DB_BUDGET = 14000; // total per-call budget; the host aborts a call at 15 s wall clock
var DB_TIMEOUT = 9000; // per-request cap
var DB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var DB_PAGE = 20; // items per page handed to the host
var DB_LIST_TTL = 21600000; // 6 h, ranking lists change slowly
var DB_MATCH_TTL = 1800000; // 30 min, title -> matched vod (play urls are stable)
var DB_API = 'https://movie.douban.com/j/search_subjects';
var DB_SUG = 'https://movie.douban.com/j/subject_suggest';
// Verified-working Douban tags (2026-12): movie 热门/华语/欧美/动画/高分/经典, tv 热门/美剧/英剧/日剧/韩剧/综艺.
var DB_CATS = [
  {p: 'm', name: '电影', tags: ['华语', '欧美', '动画', '高分', '经典']},
  {p: 't', name: '剧集', tags: ['美剧', '英剧', '日剧', '韩剧', '综艺']}
];
// Embedded MacCMS resource sites (same built-ins as mm.video.cms): search-by-title targets.
var DB_SITES = [
  {key: 'lzi', name: '量子资源', base: 'https://cj.lziapi.com/api.php/provide/vod'},
  {key: 'ffzy', name: '非凡资源', base: 'https://api.ffzyapi.com/api.php/provide/vod'},
  {key: 'dytt', name: '电影天堂', base: 'https://caiji.dyttzyapi.com/api.php/provide/vod'},
  {key: 'gsu', name: '光速资源', base: 'https://api.guangsuapi.com/api.php/provide/vod'},
  {key: 'subo', name: '素博资源', base: 'https://subocaiji.com/api.php/provide/vod'},
  {key: 'bfzy', name: '暴风资源', base: 'https://bfzyapi.com/api.php/provide/vod'},
  {key: 'jszy', name: '极速资源', base: 'https://jszyapi.com/api.php/provide/vod'}
];
function dbErr(e) {return String((e && e.message) || e);}
function dbHost(u) {var m = String(u).match(/^https?:\/\/([^\/]+)/i); return m ? m[1] : String(u);}
function dbTrim(s) {return String(s == null ? '' : s).replace(/^\s+|\s+$/g,);}
function dbQuery(p) {
  var out = [], k;
  for (k in p) if (Object.prototype.hasOwnProperty.call(p, k) && p[k] != null && p[k] !== '') out.push(encodeURIComponent(k) + '=' + encodeURIComponent(p[k]));
  return out.join('&');
}
// ---- douban ------------------------------------------------------------------------------------
// One JSON call against movie.douban.com with browser-ish headers (the endpoints expect a UA and
// answer HTML when they rate-limit -- surfaced as a clear error, never retried in-call).
function dbGet(api, params, start) {
  var left = DB_BUDGET - (Date.now() - start) - 500, r, d;
  if (left < 1200) throw new Error('豆瓣接口超时');
  try {
    r = http.get(api + '?' + dbQuery(params), {'User-Agent': DB_UA, Accept: '*/*', Referer: 'https://movie.douban.com/'}, {timeoutMs: Math.min(DB_TIMEOUT, left)});
  } catch (e) {throw new Error('豆瓣接口不可用（' + dbHost(api) + '）：' + dbErr(e));}
  if (r.status !== 200) throw new Error('豆瓣接口 HTTP ' + r.status + '（可能限流）');
  try {d = JSON.parse(String(r.body).replace(/^\uFEFF/, ''));} catch (e) {throw new Error('豆瓣接口返回异常（可能被限流或接口变动）');}
  return d;
}
// douban subject / suggest row -> host item (+ albumRef for the episode picker).
function dbItem(s) {
  var sid = String(s.id || ''), title = dbTrim(s.title) || ('条目 ' + sid);
  var rate = s.rate == null ? '' : dbTrim(s.rate), eps = s.episodes_info ? dbTrim(s.episodes_info) : '', year = s.year ? dbTrim(s.year) : '';
  var artist = (rate ? '豆瓣 ' + rate : '') + (year ? (rate ? ' · ' : '') + year : '') + (eps ? ((rate || year) ? ' · ' : '') + eps : '');
  var n = 0, m = eps.match(/\d+/);
  if (m) n = Number(m[0]) || 0;
  var item = {id: 'db:' + sid, title: title, artist: artist, artwork: String(s.cover || ''), duration: 0,
    extra: {kind: 'db', sid: sid, title: title, rate: rate, eps: eps, url: String(s.url || '')}};
  item.albumRef = {id: 'dba:' + sid, title: title, artist: rate ? ('豆瓣 ' + rate) : '', artwork: String(s.cover || ''), count: n,
    description: eps, extra: {kind: 'dba', sid: sid, title: title, rate: rate}};
  return item;
}
// ---- maccms (same protocol as mm.video.cms / video-tvbox type-1) ------------------------------
function dbVod(params, start, base) {
  var left = DB_BUDGET - (Date.now() - start) - 500, r, d;
  if (left < 1500) throw new Error('MacCMS 接口超时：' + dbHost(base));
  try {
    r = http.get(base + (base.indexOf('?') < 0 ? '?' : '&') + dbQuery(params), {'User-Agent': DB_UA, Accept: '*/*'}, {timeoutMs: Math.min(DB_TIMEOUT, left)});
    if (r.status !== 200) throw new Error('HTTP ' + r.status);
    d = JSON.parse(String(r.body).replace(/^\uFEFF/, ''));
    if (d.code != null && String(d.code) !== '1') throw new Error(String(d.msg || ('code ' + d.code)));
    if (!d.list || !Array.isArray(d.list)) throw new Error('响应缺少 list');
    return d;
  } catch (e) {throw new Error('MacCMS 接口不可用（' + dbHost(base) + '）：' + dbErr(e));}
}
// "线路A$$$第1集$url#第2集$url" -> [{name, eps:[{name, url}]}] (same shape as video-tvbox).
function dbEps(v) {
  var chunks = String(v.vod_play_url || '').split('$$$');
  var names = String(v.vod_play_from || '').split('$$$');
  if (names.length === 1) names = names[0].split(',');
  var out = [], i, j, segs, seg, di, eps, clean;
  for (i = 0; i < chunks.length; i++) {
    segs = chunks[i].split('#');
    eps = [];
    for (j = 0; j < segs.length; j++) {
      seg = segs[j];
      if (!seg) continue;
      di = seg.indexOf('$');
      if (di >= 0) eps.push({name: dbTrim(seg.slice(0, di)), url: seg.slice(di + 1)});
      else if (seg.indexOf('://') > 0) eps.push({name: '', url: seg});
      else eps.push({name: dbTrim(seg), url: ''});
    }
    clean = [];
    for (j = 0; j < eps.length; j++) if (eps[j].url) clean.push(eps[j]);
    if (clean.length) out.push({name: dbTrim(names[i]) || ('线路' + (i + 1)), eps: clean});
  }
  return out;
}
function dbIsStream(u) {return /^https?:\/\//i.test(String(u)) && /\.(m3u8|ts|flv|mp4|mkv|webm|mov)([?#]|$)/i.test(String(u).split(/[?#]/)[0]);}
function dbMime(u) {
  var p = String(u).split(/[?#]/)[0].toLowerCase();
  if (/\.m3u8$/.test(p)) return 'application/vnd.apple.mpegurl';
  if (/\.mp4$/.test(p)) return 'video/mp4';
  if (/\.flv$/.test(p)) return 'video/x-flv';
  if (/\.ts$/.test(p)) return 'video/mp2t';
  if (/\.mkv$/.test(p)) return 'video/x-matroska';
  if (/\.webm$/.test(p)) return 'video/webm';
  return '';
}
// Preferred line: the first whose first episode is a direct stream; falls back to the first line.
function dbPrefSrc(eps) {
  var i;
  for (i = 0; i < eps.length; i++) if (dbIsStream(eps[i].eps[0].url)) return i;
  return 0;
}
// title -> {site, vod}: search the embedded sites in order; exact title match beats contains,
// contains beats "first result". Cached 30 min per title (play urls are stable).
function dbMatch(title, start) {
  var i, j, d, list, v, exact, part;
  for (i = 0; i < DB_SITES.length; i++) {
    if (DB_BUDGET - (Date.now() - start) < 3500) break;
    try {d = dbVod({ac: 'detail', wd: title, pg: 1, pagesize: 10}, start, DB_SITES[i].base);} catch (e) {continue;}
    list = Array.isArray(d.list) ? d.list : [];
    if (!list.length) continue;
    exact = part = null;
    for (j = 0; j < list.length; j++) {
      v = list[j];
      if (!v || !v.vod_id) continue;
      if (dbTrim(v.vod_name) === title) {exact = v; break;}
      if (!part && dbTrim(v.vod_name).indexOf(title) >= 0) part = v;
    }
    if (exact || part) return {site: DB_SITES[i], vod: exact || part};
  }
  return null;
}
function dbFind(title, start) {
  var key = 'db:m:' + title, c = storage.get(key);
  if (c && c.vod && c.site && Date.now() - (Number(c.ts) || 0) < DB_MATCH_TTL) return c;
  var m = dbMatch(title, start);
  if (!m) return null;
  var rec = {ts: Date.now(), site: m.site, vod: m.vod};
  storage.set(key, rec);
  return rec;
}
// The plugin ------------------------------------------------------------------------------------
var plugin = {
  id: 'mm.video.douban', name: '豆瓣榜单', version: '1.1.0', author: 'MMPlayerEx',
  description: '豆瓣榜单影视插件：分类=电影（热门/华语/欧美/动画/高分/经典）与剧集（热门/美剧/英剧/日剧/韩剧/综艺），条目带豆瓣评分与海报；点开影片自动在内置的 7 个 MacCMS 资源站（量子/非凡/电影天堂/光速/素博/暴风/极速）按片名搜索并播放第一个可直接播放的 m3u8/mp4 直链，多集影片可「打开专辑」选集；搜索框=豆瓣检索；「换源」按片名搜索，找不到时自动改试去掉季号 / 年份的片名变体。怪癖：豆瓣接口为非官方 JSON 接口，可能限流或变动；播放依赖资源站（多数仅限国内网络）；直接播放命中的第一集，换集用专辑；只播直链，只有网页播放地址的影片会提示（此类影片请用 TVBox 影视插件）；无播放记录 / 续播 / 清晰度选择；榜单缓存 6 小时，片名匹配缓存 30 分钟。',
  type: 'video',
  userVariables: [],
  // Two top categories; picking a top shows its 热门 list, children are the other verified tags.
  getRecommendCategories: function () {
    var cats = [], i, j, g, kids = [];
    for (i = 0; i < DB_CATS.length; i++) {
      g = DB_CATS[i];
      kids = [];
      for (j = 0; j < g.tags.length; j++) kids.push({id: g.p + ':' + g.tags[j], name: g.tags[j]});
      cats.push({id: g.p + ':热门', name: g.name, children: kids});
    }
    return cats;
  },
  recommend: function (page, category) {
    var start = Date.now(), p = Math.max(1, Number(page) || 1), c = String(category || 'm:热门');
    var parts = c.split(':'), type = parts[0] === 't' ? 'tv' : 'movie', tag = parts.slice(1).join(':') || '热门';
    var key = 'db:l:' + type + ':' + tag + ':' + p, ch = storage.get(key), d, items = [], i, s, list;
    if (ch && Array.isArray(ch.subjects) && Date.now() - (Number(ch.ts) || 0) < DB_LIST_TTL) d = ch;
    else {
      d = dbGet(DB_API, {type: type, tag: tag, sort: 'recommend', page_limit: DB_PAGE, page_start: (p - 1) * DB_PAGE}, start);
      d = {subjects: Array.isArray(d.subjects) ? d.subjects : []};
      storage.set(key, {ts: Date.now(), subjects: d.subjects});
    }
    list = d.subjects;
    for (i = 0; i < list.length; i++) {s = list[i]; if (s && s.id) items.push(dbItem(s));}
    return {items: items, hasMore: list.length >= DB_PAGE};
  },
  // Douban keyword search (suggest endpoint): results carry id / title / year / poster.
  search: function (keyword) {
    var start = Date.now(), wd = dbTrim(keyword), d, list, out = [], i, s;
    if (!wd) throw new Error('请输入搜索关键词');
    d = dbGet(DB_SUG, {q: wd}, start);
    list = Array.isArray(d) ? d : (Array.isArray(d.subjects) ? d.subjects : []);
    for (i = 0; i < list.length; i++) {
      s = list[i];
      if (!s || !s.id) continue;
      out.push(dbItem({id: s.id, title: s.title, rate: s.rating != null ? String(s.rating) : '', year: s.year, cover: s.img || '', url: s.url || ''}));
    }
    return {items: out, hasMore: false};
  },
  getMediaSource: function (item) {
    var ex = (item && item.extra) || {}, start = Date.now(), u, i;
    if (ex.kind === 'db-ep') { // album episode item: play the stream recorded when the album was built
      u = String(ex.url || '');
      if (!dbIsStream(u)) throw new Error('该地址不是可直接播放的流（m3u8 / mp4）：' + dbHost(u));
      return {url: u, kind: 'video', headers: {'User-Agent': DB_UA, Accept: '*/*'}, backupUrls: [], mime: dbMime(u),
        line: ex.line ? {id: '0', label: String(ex.line)} : undefined};
    }
    var title = dbTrim(ex.title || (item && item.title) || '');
    if (!title) throw new Error('缺少片名');
    var m = dbFind(title, start);
    if (!m) throw new Error('各资源站均未找到《' + title + '》——可用播放器「换源」在其他来源按片名搜索');
    var eps = dbEps(m.vod), s = dbPrefSrc(eps);
    if (!eps.length) throw new Error('《' + title + '》在' + m.site.name + '没有播放地址');
    u = eps[s].eps[0].url;
    var label = m.site.name + ' · ' + eps[s].name;
    if (!dbIsStream(u)) { // no direct stream on the preferred line: scan the other lines
      for (i = 0; i < eps.length; i++) if (dbIsStream(eps[i].eps[0].url)) {s = i; u = eps[i].eps[0].url; label = m.site.name + ' · ' + eps[i].name; break;}
    }
    if (!dbIsStream(u)) throw new Error('《' + title + '》（' + m.site.name + '）只有网页播放地址，需要解析——请换用 TVBox 影视插件或「换源」');
    var res = {url: u, kind: 'video', headers: {'User-Agent': DB_UA, Accept: '*/*'}, backupUrls: [], mime: dbMime(u), line: {id: String(s), label: label}};
    for (i = 0; i < DB_SITES.length && res.backupUrls.length < 2; i++) { // first episodes of the next sites as backups
      if (DB_SITES[i].key === m.site.key) continue;
      if (DB_BUDGET - (Date.now() - start) < 3000) break;
      var d2;
      try {d2 = dbVod({ac: 'detail', wd: title, pg: 1, pagesize: 5}, start, DB_SITES[i].base);} catch (e) {continue;}
      var l2 = Array.isArray(d2.list) ? d2.list : [], e2 = dbEps(l2[0] || {}), s2 = dbPrefSrc(e2);
      if (e2.length && dbIsStream(e2[s2].eps[0].url)) res.backupUrls.push(e2[s2].eps[0].url);
    }
    return res;
  },
  // Spec v3.1 search seeds: deterministic title variants the host's 换源 tries after the plain
  // title (douban "庆余年 第一季" -> "庆余年"; english "Show S02 (2024)" -> "Show S02" -> "Show").
  // Pure string transforms, no network.
  getSearchSeeds: function (item) {
    var ex = (item && item.extra) || {}, t = dbTrim(ex.title || (item && item.title) || ''), out = [], v = t, prev;
    if (!t) return [];
    do { // peel season / S02 / (year) / year suffixes until stable, keep the intermediates
      prev = v;
      v = v.replace(/\s*第[0-9一二三四五六七八九十百]+[季部]\s*$/, '');
      v = v.replace(/\s*[Ss]\d{1,2}\s*$/, '');
      v = v.replace(/\s*[（(]\s*\d{4}\s*[)）]\s*$/, '');
      v = v.replace(/\s*20\d{2}\s*$/, '');
      if (v && v !== t && out.indexOf(v) < 0) out.push(v);
    } while (v !== prev);
    return out.slice(0, 3);
  },
  // Episodes of the first site that matches the title (direct-stream line preferred).
  getAlbumInfo: function (album, page) {
    var ex = (album && album.extra) || {}, start = Date.now();
    if (ex.kind !== 'dba') throw new Error('专辑无效');
    var title = dbTrim(ex.title || (album && album.title) || '');
    if (!title) throw new Error('专辑无效');
    var m = dbFind(title, start);
    if (!m) throw new Error('各资源站均未找到《' + title + '》');
    var eps = dbEps(m.vod), s = dbPrefSrc(eps), i;
    if (!eps.length) throw new Error('《' + title + '》没有播放地址');
    for (i = 0; i < eps.length; i++) if (dbIsStream(eps[i].eps[0].url)) {s = i; break;}
    var label = m.site.name + ' · ' + eps[s].name;
    var p = Math.max(1, Number(page) || 1), items = [], j, lo = (p - 1) * 40, hi = Math.min(eps[s].eps.length, p * 40);
    for (j = lo; j < hi; j++) {
      items.push({id: 'dbe:' + (ex.sid || '') + ':' + j, title: dbTrim(eps[s].eps[j].name) || ('第' + (j + 1) + '集'), artist: label,
        artwork: String((album && album.artwork) || ''), duration: 0,
        extra: {kind: 'db-ep', url: eps[s].eps[j].url, line: label}});
    }
    return {album: {id: String((album && album.id) || ''), title: title + ' · ' + label,
      artist: dbTrim((m.vod && m.vod.vod_remarks) || '') || (ex.rate ? '豆瓣 ' + ex.rate : ''),
      artwork: String((album && album.artwork) || ''), count: eps[s].eps.length,
      description: dbTrim((m.vod && m.vod.vod_blurb) || ''), extra: ex}, items: items, hasMore: p * 40 < eps[s].eps.length};
  }
};
