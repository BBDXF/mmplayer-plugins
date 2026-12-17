// MMPlayerEx video plugin: MacCMS V10 (苹果CMS) resource sites via the provide/vod API.
// No HTML parsing: ac=list carries the class tree, ac=detail serves list / search / single-vod
// (detail without ids == full-field list on every maccms10 generation). play urls come as
// "线路名$$$第1集$url#第2集$url" and are split here; direct m3u8 links, mpv plays them natively.
// userVariables.url: site root or the full provide/vod endpoint; empty = built-in resource sites.
// userVariables.mirrors: extra provide/vod endpoints, one per line, tried before the built-ins.
// Spec v3 lines: getLines lists the play sources carrying the current episode; the player's
// 线路 button switches them via the lineId parameter of getMediaSource. The album (and the
// albumRef of an item) lists the preferred line's episodes only; other lines stay reachable
// as lines and as backupUrls (helps old hosts).
// Simple version: no cookie / 播放记录, no quality tiers, no site auth (charge/pwd).
var CM_BUDGET = 14000; // total per-call budget; the host aborts a call at 15 s wall clock
var CM_TIMEOUT = 9000; // per-request cap (resource sites answer in ~1 s)
var CM_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var CM_PAGE = 20; // items per page handed to the host
var CM_CLASS_TTL = 21600000; // 6 h, categories change rarely
var CM_DET_TTL = 1800000; // 30 min, vod detail (play urls are stable)
var CM_SITES = [
  {name: '量子资源', url: 'https://cj.lziapi.com/api.php/provide/vod/'},
  {name: '非凡资源', url: 'https://api.ffzyapi.com/api.php/provide/vod/'},
  {name: '电影天堂', url: 'https://caiji.dyttzyapi.com/api.php/provide/vod/'},
  {name: '光速资源', url: 'https://api.guangsuapi.com/api.php/provide/vod/'},
  {name: '素博资源', url: 'https://subocaiji.com/api.php/provide/vod/'},
  {name: '暴风资源', url: 'https://bfzyapi.com/api.php/provide/vod/'},
  {name: '极速资源', url: 'https://jszyapi.com/api.php/provide/vod/'}
];
var cmUsed = ''; // base url of the last successful request (for cache keys)
function cmErr(e) {return String((e && e.message) || e);}
function cmHost(u) {var m = String(u).match(/^https?:\/\/([^\/]+)/i); return m ? m[1] : String(u);}
function cmScheme(u) {var m = String(u).match(/^(https?:)/i); return m ? m[1] : 'https:';}
function cmOriginOf(u) {var m = String(u).match(/^(https?:\/\/[^\/]+)/i); return m ? m[1] : '';}
function cmTrim(s) {return String(s == null ? '' : s).replace(/^\s+|\s+$/g, '');}
// Site root or full endpoint -> endpoint. Anything that looks like a php path is kept as-is.
function cmNorm(u) {
  u = cmTrim(u).replace(/\/+$/, '');
  if (!u) return '';
  if (/api\.php|provide\/vod/i.test(u)) return u;
  return u + '/api.php/provide/vod';
}
// userVariables.mirrors: extra endpoints (one per line), tried before the built-in sites.
function cmMirrors() {
  var parts = String(env.get('mirrors') || '').split(/\r?\n/), out = [], i, u;
  for (i = 0; i < parts.length; i++) {
    u = cmNorm(parts[i]);
    if (u && out.indexOf(u) < 0) out.push(u);
  }
  return out;
}
// Active endpoint list: custom url wins; otherwise mirrors first, then the saved built-in,
// then the rest as fallback.
function cmBases() {
  var custom = cmNorm(env.get('url') || '');
  if (custom) return [custom];
  var saved = Number(storage.get('cm.site')), out = cmMirrors(), i;
  if (saved >= 0 && saved < CM_SITES.length) out.push(CM_SITES[saved].url);
  for (i = 0; i < CM_SITES.length; i++) if (out.indexOf(CM_SITES[i].url) < 0) out.push(CM_SITES[i].url);
  return out;
}
function cmQuery(p) {
  var out = [], k;
  for (k in p) if (Object.prototype.hasOwnProperty.call(p, k) && p[k] != null && p[k] !== '') out.push(encodeURIComponent(k) + '=' + encodeURIComponent(p[k]));
  return out.join('&');
}
// One provide/vod call across the active endpoints; the first working one is remembered.
function cmGet(params, start) {
  var bases = cmBases(), errors = [], i, b, left, r, d, txt, idx;
  for (i = 0; i < bases.length; i++) {
    left = CM_BUDGET - (Date.now() - start) - 400;
    if (left < 2000) break;
    b = bases[i];
    try {
      r = http.get(b + (b.indexOf('?') < 0 ? '?' : '&') + cmQuery(params), {'User-Agent': CM_UA, Accept: '*/*'}, {timeoutMs: Math.min(CM_TIMEOUT, left)});
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      txt = String(r.body).replace(/^\uFEFF/, '');
      d = JSON.parse(txt);
      if (d.code != null && String(d.code) !== '1') throw new Error(String(d.msg || ('code ' + d.code)));
      if (!d.list || !Array.isArray(d.list)) throw new Error('响应缺少 list');
      cmUsed = b;
      idx = -1;
      for (var j = 0; j < CM_SITES.length; j++) if (CM_SITES[j].url === b) {idx = j; break;}
      if (idx >= 0) storage.set('cm.site', idx);
      return d;
    } catch (e) {errors.push(cmHost(b) + '：' + cmErr(e));}
  }
  throw new Error('MacCMS 接口不可用：' + errors.join('；'));
}
// ---- vod field helpers ----------------------------------------------------------------------------
// "线路A$$$第1集$url#第2集$url" -> [{name, eps:[{name, url}]}]
function cmEps(v) {
  var chunks = String(v.vod_play_url || '').split('$$$');
  var names = String(v.vod_play_from || '').split('$$$');
  if (names.length === 1) names = names[0].split(','); // slim list joins names with commas
  var out = [], i, j, segs, seg, di, eps, clean;
  for (i = 0; i < chunks.length; i++) {
    segs = chunks[i].split('#');
    eps = [];
    for (j = 0; j < segs.length; j++) {
      seg = segs[j];
      if (!seg) continue;
      di = seg.indexOf('$');
      if (di >= 0) eps.push({name: cmTrim(seg.slice(0, di)), url: seg.slice(di + 1)});
      else if (seg.indexOf('://') > 0) eps.push({name: '', url: seg}); // url-only segment
      else eps.push({name: cmTrim(seg), url: ''});
    }
    clean = [];
    for (j = 0; j < eps.length; j++) if (eps[j].url) clean.push(eps[j]);
    if (clean.length) out.push({name: cmTrim(names[i]) || ('线路' + (i + 1)), eps: clean});
  }
  return out;
}
function cmPic(p, base) {
  p = cmTrim(p);
  if (!p) return '';
  if (p.indexOf('//') === 0) return cmScheme(base) + p;
  if (/^https?:\/\//i.test(p)) return p;
  if (p.charAt(0) === '/') return cmOriginOf(base) + p;
  return cmOriginOf(base) + '/' + p;
}
function cmEpCount(eps) {var n = 0, i; for (i = 0; i < eps.length; i++) n += eps[i].eps.length; return n;}
// Preferred line: the first whose episodes are direct m3u8 (multi-line sites list web-share
// lines first, e.g. lzi "liangzi$$$lzm3u8"); falls back to the first line.
function cmPrefSrc(eps) {
  var i;
  for (i = 0; i < eps.length; i++) if (/\.m3u8([?#]|$)/i.test(eps[i].eps[0].url)) return i;
  return 0;
}
// vod -> host item (+ albumRef when the preferred line has more than one episode). s/e locate
// the first playable stream. The album lists the preferred line's episodes only; the other
// lines surface as getLines entries and as backupUrls (spec v3).
function cmVodItem(v, base) {
  var eps = cmEps(v), s = cmPrefSrc(eps);
  var item = {id: 'cmv:' + v.vod_id, title: cmTrim(v.vod_name) || ('影片 ' + v.vod_id),
    artist: cmTrim(v.vod_remarks) || cmTrim(v.type_name) || '', artwork: cmPic(v.vod_pic, base), duration: 0,
    extra: {kind: 'cms', vid: String(v.vod_id), s: s, e: 0, url: eps.length ? eps[s].eps[0].url : ''}};
  if (eps.length && eps[s].eps.length > 1) item.albumRef = {id: 'cma:' + v.vod_id, title: item.title, artist: item.artist, artwork: item.artwork, count: eps[s].eps.length,
    description: cmTrim(v.vod_blurb) || '', extra: {kind: 'cms', vid: String(v.vod_id)}};
  return item;
}
function cmEpItem(vid, base, pic, s, e, ep, srcName) {
  return {id: 'cme:' + vid + ':' + s + ':' + e, title: cmTrim(ep.name) || ('第' + (e + 1) + '集'), artist: srcName,
    artwork: pic, duration: 0, extra: {kind: 'cms-ep', vid: vid, s: s, e: e, url: ep.url}};
}
// ---- site data ---------------------------------------------------------------------------------------
// Class tree from ac=list (cached 6 h per endpoint).
function cmClasses(start) {
  var b0 = cmBases()[0], c = storage.get('cm:class'), d, cls, i;
  if (c && c.base === b0 && Array.isArray(c.cls) && Date.now() - (Number(c.ts) || 0) < CM_CLASS_TTL) return c.cls;
  d = cmGet({ac: 'list', pg: 1, pagesize: 1}, start);
  cls = Array.isArray(d.class) ? d.class : [];
  if (cls.length) storage.set('cm:class', {base: cmUsed, ts: Date.now(), cls: cls});
  return cls;
}
// Single vod detail (cached 30 min).
function cmDetail(vid, start) {
  var key = 'cm:det:' + cmBases()[0] + ':' + vid, c = storage.get(key), d;
  if (c && c.vod && Date.now() - (Number(c.ts) || 0) < CM_DET_TTL) return c.vod;
  d = cmGet({ac: 'detail', ids: vid}, start);
  if (!d.list.length) throw new Error('影片不存在：' + vid);
  storage.set(key, {ts: Date.now(), vod: d.list[0]});
  return d.list[0];
}
function cmMime(u) {
  u = String(u).split(/[?#]/)[0];
  if (/\.m3u8$/i.test(u)) return 'application/x-mpegURL';
  if (/\.mp4$/i.test(u)) return 'video/mp4';
  if (/\.flv$/i.test(u)) return 'video/x-flv';
  if (/\.ts$/i.test(u)) return 'video/mp2t';
  return '';
}
// ---- plugin ------------------------------------------------------------------------------------------
var plugin = {
  id: 'mm.video.cms', name: 'MacCMS 影视', version: '1.2.0', author: 'MMPlayerEx',
  description: 'MacCMS V10（苹果CMS）影视站：内置量子 / 非凡 / 电影天堂 / 光速 / 素博 / 暴风 / 极速资源站，分类浏览 + 关键词搜索；影片条目点开即播（自动选 m3u8 线路），多集影片可从条目菜单「打开专辑」选集（专辑只列首选线路的分集），同一影片的其他播放源通过播放器「线路」按钮切换，跨线路地址同时作为备份；粘贴 m3u8 / mp4 / flv 流地址直接播放，粘贴影片详情页链接或影片 ID 直接打开。userVariables.url 可指向任意 MacCMS 站点（根地址或完整 provide/vod 接口地址，需在后台开启视频 API）；userVariables.mirrors 每行一个额外接口地址，按顺序在内置资源站之前尝试。怪癖：资源站的播放地址是采集来的 m3u8 直链，部分 CDN 仅限国内网络（最大资源的线路海外也可达，但其接口不支持关键词搜索）；无播放记录 / 续播；无清晰度选择（跟随流本身）；分类与详情有缓存（6 小时 / 30 分钟）。',
  type: 'video',
  userVariables: [
    {key: 'url', name: '站点地址', hint: 'MacCMS 站点根地址（如 http://192.168.1.8:8090）或完整接口地址（…/api.php/provide/vod/）；留空使用内置资源站'},
    {key: 'mirrors', name: '镜像接口', hint: '每行一个额外的 MacCMS 接口地址（站点根或 provide/vod），按顺序在内置资源站之前尝试；留空只用内置', multiline: true}
  ],
  getRecommendCategories: function () {
    var start = Date.now(), cls = cmClasses(start), cats = [], i, j, c, kids;
    var tops = [];
    for (i = 0; i < cls.length; i++) {
      c = cls[i];
      if (!c || c.type_id == null) continue;
      if (!c.type_pid || String(c.type_pid) === '0' || String(c.type_pid) === String(c.type_id)) tops.push(c);
    }
    if (!tops.length) tops = cls; // flat list without usable pids
    for (i = 0; i < tops.length; i++) {
      kids = [];
      for (j = 0; j < cls.length; j++) {
        c = cls[j];
        if (c && c.type_pid != null && String(c.type_pid) === String(tops[i].type_id) && String(c.type_id) !== String(tops[i].type_id)) kids.push(c);
      }
      cats.push({id: 't:' + tops[i].type_id, name: String(tops[i].type_name || tops[i].type_id),
        children: kids.length ? kids.map(function (k) {return {id: 't:' + k.type_id, name: String(k.type_name || k.type_id)};}) : undefined});
    }
    if (cats.length) cats.unshift({id: 't:0', name: '最新收录'});
    return cats;
  },
  recommend: function (page, category) {
    var start = Date.now(), p = Math.max(1, Number(page) || 1), c = String(category || ''), d, items = [], i;
    var params = {ac: 'detail', pg: p, pagesize: CM_PAGE};
    if (c.indexOf('t:') === 0 && c.slice(2) !== '0') params.t = c.slice(2);
    d = cmGet(params, start);
    for (i = 0; i < d.list.length; i++) items.push(cmVodItem(d.list[i], cmUsed));
    return {items: items, hasMore: p < Number(d.pagecount || 1)};
  },
  search: function (keyword, page) {
    var start = Date.now(), p = Math.max(1, Number(page) || 1), wd = cmTrim(keyword);
    if (!wd) throw new Error('请输入搜索关键词');
    var d = cmGet({ac: 'detail', wd: wd, pg: p, pagesize: CM_PAGE}, start), items = [], i;
    for (i = 0; i < d.list.length; i++) items.push(cmVodItem(d.list[i], cmUsed));
    return {items: items, hasMore: p < Number(d.pagecount || 1)};
  },
  resolveUrl: function (text) {
    var value = cmTrim(text), m, vid, start = Date.now(), vod, eps, n, base;
    if (!value) throw new Error('请粘贴链接或影片 ID');
    if (/^https?:\/\//i.test(value)) {
      if (/\.(m3u8|ts|flv|mp4)([?#]|$)/i.test(value.split(/[?#]/)[0])) {
        var seg = value.split(/[?#]/)[0].split('/').pop() || '';
        var title = seg;
        try {title = decodeURIComponent(seg);} catch (e) { /* keep raw */ }
        title = title.replace(/\.[A-Za-z0-9]+$/, '') || '播放地址';
        return {kind: 'song', song: {id: value, title: title, artist: '直连流', artwork: '', duration: 0, extra: {kind: 'cms-url', url: value}}};
      }
      m = value.match(/(?:detail|show|play|vodplay|vid|id)[\/\-=_](\d{2,})/i) || value.match(/[?&](?:vid|id)=(\d+)/i) || value.match(/\/(\d{3,})\.html?/i);
      if (m) {
        vid = m[1];
        base = cmBases()[0];
        vod = cmDetail(vid, start);
        eps = cmEps(vod);
        n = cmEpCount(eps);
        if (!n) throw new Error('影片没有播放地址：' + cmTrim(vod.vod_name));
        n = eps[cmPrefSrc(eps)].eps.length; // album = episodes of the preferred line (spec v3)
        if (n === 1) return {kind: 'song', song: cmVodItem(vod, base)};
        return {kind: 'album', album: {id: 'cma:' + vid, title: cmTrim(vod.vod_name) || ('影片 ' + vid), artist: cmTrim(vod.vod_remarks) || '', artwork: cmPic(vod.vod_pic, base), count: n, description: cmTrim(vod.vod_blurb) || '', extra: {kind: 'cms', vid: vid}}};
      }
      throw new Error('无法识别的链接：' + value);
    }
    // bare number -> vod id
    if (/^\d{2,}$/.test(value)) {
      vod = cmDetail(value, Date.now());
      eps = cmEps(vod);
      n = cmEpCount(eps);
      if (!n) throw new Error('影片没有播放地址：' + cmTrim(vod.vod_name));
      n = eps[cmPrefSrc(eps)].eps.length; // album = episodes of the preferred line (spec v3)
      if (n === 1) return {kind: 'song', song: cmVodItem(vod, cmBases()[0])};
      return {kind: 'album', album: {id: 'cma:' + value, title: cmTrim(vod.vod_name) || ('影片 ' + value), artist: cmTrim(vod.vod_remarks) || '', artwork: cmPic(vod.vod_pic, cmBases()[0]), count: n, description: cmTrim(vod.vod_blurb) || '', extra: {kind: 'cms', vid: value}}};
    }
    throw new Error('无法识别的链接：' + value); // host falls back to search
  },
  getAlbumInfo: function (album, page) {
    var start = Date.now(), p = Math.max(1, Number(page) || 1);
    var id = String((album && album.id) || ''), parts = id.split(':');
    if (parts[0] !== 'cma' || !parts[1]) throw new Error('专辑无效');
    var vid = parts[1], s = parts[2] != null ? Number(parts[2]) : -1;
    var vod = cmDetail(vid, start), eps = cmEps(vod), base = cmBases()[0];
    var pic = cmPic(vod.vod_pic, base), title = cmTrim(vod.vod_name) || ('影片 ' + vid);
    if (!eps.length) throw new Error('影片没有播放地址');
    // The album lists the preferred line's episodes only; other lines are getLines entries
    // (spec v3). parts[2] still resolves an explicit line for ids saved by older versions.
    if (s < 0 || s >= eps.length) s = cmPrefSrc(eps);
    var src = eps[s], items = [], j, lo = (p - 1) * 40, hi = Math.min(src.eps.length, p * 40);
    for (j = lo; j < hi; j++) items.push(cmEpItem(vid, base, pic, s, j, src.eps[j], src.name));
    var meta = {id: id, title: parts[2] == null ? title : (title + ' · ' + src.name), artist: cmTrim(vod.vod_remarks) || '', artwork: pic, count: src.eps.length, description: cmTrim(vod.vod_blurb) || '', extra: {kind: 'cms', vid: vid, s: s}};
    return {album: meta, items: items, hasMore: p * 40 < src.eps.length};
  },
  // Spec v3 lines: the play sources carrying the current episode (extra.e), preferred first.
  // id = source index in cmEps(vod); the host re-calls getMediaSource with it as lineId.
  getLines: function (item) {
    var ex = (item && item.extra) || {}, e = Number(ex.e) || 0;
    if (!ex.vid) return [];
    var eps = cmEps(cmDetail(String(ex.vid), Date.now())), out = [], i, pref = cmPrefSrc(eps);
    for (i = 0; i < eps.length; i++) if (eps[i].eps.length > e && i === pref) out.push({id: String(i), label: eps[i].name});
    for (i = 0; i < eps.length; i++) if (eps[i].eps.length > e && i !== pref) out.push({id: String(i), label: eps[i].name});
    return out;
  },
  getMediaSource: function (item, qualityId, lineId) {
    var ex = (item && item.extra) || {}, url = cmTrim(ex.url), eps = null, i, s = ex.s || 0, e = ex.e || 0, src = null;
    if (ex.vid) { // vod / episode item: detail is cached, so backups from other lines are free
      eps = cmEps(cmDetail(ex.vid, Date.now()));
      if (!eps.length) throw new Error('影片没有播放地址');
      if (lineId != null && lineId !== '') { // host line switch: that source, same episode
        var li = Number(lineId);
        if (li >= 0 && li < eps.length) {s = li; ex.s = li;}
      }
      if (s >= eps.length) {s = 0; ex.s = 0;}
      src = eps[s];
      if (e >= src.eps.length) {e = 0; ex.e = 0;}
      if (lineId != null && lineId !== '' || !url) url = src.eps[e].url;
    }
    if (!url) throw new Error('播放地址无效');
    var res = {url: url, kind: 'video', headers: {'User-Agent': CM_UA, Accept: '*/*'}, backupUrls: []};
    if (src) res.line = {id: String(s), label: src.name};
    if (eps && eps.length > 1) { // other lines at the same episode: help old hosts without lines
      for (i = 0; i < eps.length; i++) {
        if (i === s) continue;
        if (eps[i].eps.length > e) res.backupUrls.push(eps[i].eps[e].url);
      }
    }
    res.mime = cmMime(url);
    return res;
  }
};