// MMPlayerEx video plugin: MacCMS V10 (苹果CMS) resource sites via the provide/vod API.
// No HTML parsing: ac=list carries the class tree, ac=detail serves list / search / single-vod
// (detail without ids == full-field list on every maccms10 generation). play urls come as
// "线路名$$$第1集$url#第2集$url" and are split here; direct m3u8 links, mpv plays them natively.
// Each site (built-ins, userVariables.mirrors lines, or the single userVariables.url) is an independent
// RESOURCE: the first row of the online page's categories picks the site; item ids carry the site key
// (cmv:<key>:<vid>) so a vod_id is never resolved against another site. Switching an item to another site is a
// getLines entry (x:<key>) that searches the other site by TITLE, never by id. Legacy ids without a key resolve
// against the first site.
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
  {key: 'lzi', name: '量子资源', url: 'https://cj.lziapi.com/api.php/provide/vod/'},
  {key: 'ffzy', name: '非凡资源', url: 'https://api.ffzyapi.com/api.php/provide/vod/'},
  {key: 'dytt', name: '电影天堂', url: 'https://caiji.dyttzyapi.com/api.php/provide/vod/'},
  {key: 'gsu', name: '光速资源', url: 'https://api.guangsuapi.com/api.php/provide/vod/'},
  {key: 'subo', name: '素博资源', url: 'https://subocaiji.com/api.php/provide/vod/'},
  {key: 'bfzy', name: '暴风资源', url: 'https://bfzyapi.com/api.php/provide/vod/'},
  {key: 'jszy', name: '极速资源', url: 'https://jszyapi.com/api.php/provide/vod/'}
];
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
function cmHash(s) {var h = 5381, i; s = String(s).replace(/\/+$/, ''); for (i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return ('000000' + h.toString(16)).slice(-6);}
// userVariables.mirrors: extra endpoints (one per line).
function cmMirrors() {
  var parts = String(env.get('mirrors') || '').split(/\r?\n/), out = [], i, u;
  for (i = 0; i < parts.length; i++) {
    u = cmNorm(parts[i]);
    if (u && out.indexOf(u) < 0) out.push(u);
  }
  return out;
}
// The resource list: a custom url alone, else mirrors first, then the built-ins. key = stable id of the site.
function cmSites() {
  var custom = cmNorm(env.get('url') || ''), out = [], mir, i, seen = {};
  if (custom) return [{key: 'c' + cmHash(custom), name: cmHost(custom), base: custom}];
  mir = cmMirrors();
  for (i = 0; i < mir.length; i++) {out.push({key: 'm' + cmHash(mir[i]), name: cmHost(mir[i]), base: mir[i]}); seen[mir[i]] = 1;}
  for (i = 0; i < CM_SITES.length; i++) if (!seen[CM_SITES[i].url]) out.push({key: CM_SITES[i].key, name: CM_SITES[i].name, base: CM_SITES[i].url});
  return out;
}
// key -> site; unknown keys fall back to a base registered by resolveUrl (pasted link of another site), else the first site.
function cmSiteOf(key, base) {
  var ss = cmSites(), i, b;
  for (i = 0; i < ss.length; i++) if (ss[i].key === key) return ss[i];
  b = cmTrim(base) || cmTrim(storage.get('cm.base.' + key));
  if (b) return {key: key, name: cmHost(b), base: b};
  return ss[0];
}
// The site that an item / album belongs to.
function cmItemSite(ex) {return cmSiteOf(String((ex && ex.site) || ''), ex && ex.base);}
function cmQuery(p) {
  var out = [], k;
  for (k in p) if (Object.prototype.hasOwnProperty.call(p, k) && p[k] != null && p[k] !== '') out.push(encodeURIComponent(k) + '=' + encodeURIComponent(p[k]));
  return out.join('&');
}
// One provide/vod call against ONE site (no rotation across sites: they are separate resources).
function cmGet(params, start, base, cap) {
  var left = CM_BUDGET - (Date.now() - start) - 400, r, d;
  if (left < 1500) throw new Error('MacCMS 接口超时：' + cmHost(base));
  try {
    r = http.get(base + (base.indexOf('?') < 0 ? '?' : '&') + cmQuery(params), {'User-Agent': CM_UA, Accept: '*/*'}, {timeoutMs: Math.min(cap || CM_TIMEOUT, left)});
    if (r.status !== 200) throw new Error('HTTP ' + r.status);
    d = JSON.parse(String(r.body).replace(/^\uFEFF/, ''));
    if (d.code != null && String(d.code) !== '1') throw new Error(String(d.msg || ('code ' + d.code)));
    if (!d.list || !Array.isArray(d.list)) throw new Error('响应缺少 list');
    return d;
  } catch (e) {throw new Error('MacCMS 接口不可用（' + cmHost(base) + '）：' + cmErr(e));}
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
// ids: cmv:<key>:<vid>  cma:<key>:<vid>[:<s>]  cme:<key>:<vid>:<s>:<e>. Legacy ids carry no key (the
// first part after the prefix is numeric): they resolve against the first site.
function cmParseId(id) {
  var p = String(id || '').split(':'), key = '', rest;
  if (p.length > 1 && !/^\d+$/.test(p[1])) {key = p[1]; rest = p.slice(2);} else rest = p.slice(1);
  return {kind: p[0], key: key, rest: rest};
}
// Tag an extra with its site (base only for sites that are not in the current list, e.g. a pasted foreign link).
function cmExtra(site, extra) {
  extra.site = site.key;
  if (cmSiteOf(site.key, '').base !== site.base) extra.base = site.base;
  return extra;
}
// vod -> host item (+ albumRef when the preferred line has more than one episode). s/e locate
// the first playable stream. The album lists the preferred line's episodes only; the other
// lines surface as getLines entries and as backupUrls (spec v3).
function cmVodItem(v, site) {
  var eps = cmEps(v), s = cmPrefSrc(eps), vid = String(v.vod_id);
  var item = {id: 'cmv:' + site.key + ':' + vid, title: cmTrim(v.vod_name) || ('影片 ' + vid),
    artist: cmTrim(v.vod_remarks) || cmTrim(v.type_name) || '', artwork: cmPic(v.vod_pic, site.base), duration: 0,
    extra: cmExtra(site, {kind: 'cms', vid: vid, s: s, e: 0, url: eps.length ? eps[s].eps[0].url : ''})};
  if (eps.length && eps[s].eps.length > 1) item.albumRef = {id: 'cma:' + site.key + ':' + vid, title: item.title, artist: item.artist, artwork: item.artwork, count: eps[s].eps.length,
    description: cmTrim(v.vod_blurb) || '', extra: cmExtra(site, {kind: 'cms', vid: vid})};
  return item;
}
function cmEpItem(site, vid, pic, s, e, ep, srcName) {
  return {id: 'cme:' + site.key + ':' + vid + ':' + s + ':' + e, title: cmTrim(ep.name) || ('第' + (e + 1) + '集'), artist: srcName,
    artwork: pic, duration: 0, extra: cmExtra(site, {kind: 'cms-ep', vid: vid, s: s, e: e, url: ep.url})};
}
// ---- site data ---------------------------------------------------------------------------------------
// Class tree from ac=list (cached 6 h per site). cap = request timeout; failure -> [].
function cmClasses(site, start, cap) {
  var key = 'cm:class:' + site.key, c = storage.get(key), d, cls;
  if (c && c.base === site.base && Array.isArray(c.cls) && Date.now() - (Number(c.ts) || 0) < CM_CLASS_TTL) return c.cls;
  if (!cap) return [];
  try {d = cmGet({ac: 'list', pg: 1, pagesize: 1}, start, site.base, cap);} catch (e) {return [];}
  cls = Array.isArray(d.class) ? d.class : [];
  if (cls.length) storage.set(key, {base: site.base, ts: Date.now(), cls: cls});
  return cls;
}
// Single vod detail (cached 30 min per site + id).
function cmDetail(vid, start, site) {
  var key = 'cm:det:' + site.base + ':' + vid, c = storage.get(key), d;
  if (c && c.vod && Date.now() - (Number(c.ts) || 0) < CM_DET_TTL) return c.vod;
  d = cmGet({ac: 'detail', ids: vid}, start, site.base);
  if (!d.list.length) throw new Error('影片不存在：' + vid);
  storage.set(key, {ts: Date.now(), vod: d.list[0]});
  return d.list[0];
}
// Title normalisation for cross-site matching: lowercase, no spaces / punctuation.
function cmNormTitle(s) {return cmTrim(s).toLowerCase().replace(/[\s\u3000·•・:：,，.。!！?？'"“”‘’()（）\[\]【】《》\-_~]+/g, '');}
// Search `site` by title; best matching vod (exact normalized title > prefix > contains) that has play urls, or null.
function cmMatchTitle(site, title, start) {
  var want = cmNormTitle(title), d, i, n, best = null, rank = 9, r;
  if (!want) return null;
  d = cmGet({ac: 'detail', wd: cmTrim(title), pg: 1, pagesize: CM_PAGE}, start, site.base);
  for (i = 0; i < d.list.length; i++) {
    n = cmNormTitle(d.list[i].vod_name);
    r = n === want ? 0 : (n.indexOf(want) === 0 || want.indexOf(n) === 0) ? 1 : (n.indexOf(want) >= 0 || want.indexOf(n) >= 0) ? 2 : 9;
    if (r < rank && cmEpCount(cmEps(d.list[i]))) {rank = r; best = d.list[i];}
  }
  return rank < 9 ? best : null;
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
  id: 'mm.video.cms', name: 'MacCMS 影视', version: '1.3.0', author: 'MMPlayerEx',
  description: 'MacCMS V10（苹果CMS）影视站：内置量子 / 非凡 / 电影天堂 / 光速 / 素博 / 暴风 / 极速资源站，每个站是独立的资源——在线页第一排分类即站点，点击切换，第二排是该站的分类；关键词搜索作用于当前浏览的站；影片条目点开即播（自动选 m3u8 播放源），多集影片可从条目菜单「打开专辑」选集；播放器「线路」菜单列出本站的其他播放源，以及其他站点（按片名搜索匹配，不按 ID）；粘贴 m3u8 / mp4 / flv 流地址直接播放，粘贴影片详情页链接或影片 ID 直接打开。userVariables.url 可指向任意 MacCMS 站点（根地址或完整 provide/vod 接口地址，需在后台开启视频 API），填写后只用这一个站；mirrors 每行一个额外站点，排在内置之前。怪癖：播放地址是采集来的 m3u8 直链，部分 CDN 仅限国内网络；各站片库和影片 ID 不同，同一影片在不同站是不同条目；无播放记录 / 续播；无清晰度选择（跟随流本身）；分类与详情有缓存（6 小时 / 30 分钟）。',
  type: 'video',
  userVariables: [
    {key: 'url', name: '站点地址', hint: 'MacCMS 站点根地址（如 http://192.168.1.8:8090）或完整接口地址（…/api.php/provide/vod/）；填写后只使用这一个站'},
    {key: 'mirrors', name: '额外站点', hint: '每行一个额外的 MacCMS 接口地址（站点根或 provide/vod），作为独立站点排在内置资源站之前', multiline: true}
  ],
  // Two levels: site (first row) -> categories of that site. Class lists are cached per site; sites without a
  // cache are fetched with a short timeout inside a total budget, the rest only offer 最新收录 until the next load.
  getRecommendCategories: function () {
    var start = Date.now(), sites = cmSites(), out = [], i, j, k, cls, tops, kids, c, cats, sk;
    for (i = 0; i < sites.length; i++) {
      sk = 's:' + sites[i].key;
      cls = cmClasses(sites[i], start, i === 0 ? 8000 : (Date.now() - start < 9000 ? 3000 : 0));
      cats = [{id: sk + '|t:0', name: '最新收录'}];
      tops = [];
      for (j = 0; j < cls.length; j++) {
        c = cls[j];
        if (c && c.type_id != null && (!c.type_pid || String(c.type_pid) === '0' || String(c.type_pid) === String(c.type_id))) tops.push(c);
      }
      if (!tops.length) tops = cls;
      for (j = 0; j < tops.length; j++) {
        kids = [];
        for (k = 0; k < cls.length; k++) {
          c = cls[k];
          if (c && c.type_pid != null && String(c.type_pid) === String(tops[j].type_id) && String(c.type_id) !== String(tops[j].type_id)) kids.push(c);
        }
        if (kids.length) {
          for (k = 0; k < kids.length; k++) cats.push({id: sk + '|t:' + kids[k].type_id, name: String(tops[j].type_name || tops[j].type_id) + ' · ' + String(kids[k].type_name || kids[k].type_id)});
        } else cats.push({id: sk + '|t:' + tops[j].type_id, name: String(tops[j].type_name || tops[j].type_id)});
      }
      out.push({id: sk, name: sites[i].name, children: cats});
    }
    return out;
  },
  recommend: function (page, category) {
    var start = Date.now(), p = Math.max(1, Number(page) || 1), c = String(category || ''), d, items = [], i, key = '', t = '', m, site;
    m = c.match(/^s:([^|]+)(?:\|t:(\d+))?$/);
    if (m) {key = m[1]; t = m[2] || '';} else if (c.indexOf('t:') === 0) t = c.slice(2);
    site = cmSiteOf(key, '');
    storage.set('cm.cur', site.key); // search follows the site last browsed
    var params = {ac: 'detail', pg: p, pagesize: CM_PAGE};
    if (t && t !== '0') params.t = t;
    d = cmGet(params, start, site.base);
    for (i = 0; i < d.list.length; i++) items.push(cmVodItem(d.list[i], site));
    return {items: items, hasMore: p < Number(d.pagecount || 1)};
  },
  search: function (keyword, page) {
    var start = Date.now(), p = Math.max(1, Number(page) || 1), wd = cmTrim(keyword), site = cmSiteOf(String(storage.get('cm.cur') || ''), '');
    if (!wd) throw new Error('请输入搜索关键词');
    var d = cmGet({ac: 'detail', wd: wd, pg: p, pagesize: CM_PAGE}, start, site.base), items = [], i;
    for (i = 0; i < d.list.length; i++) items.push(cmVodItem(d.list[i], site));
    return {items: items, hasMore: p < Number(d.pagecount || 1)};
  },
  resolveUrl: function (text) {
    var value = cmTrim(text), m, vid, start = Date.now(), vod, eps, n, site = null, ss, i, origin, key, ep;
    if (!value) throw new Error('请粘贴链接或影片 ID');
    function open(vid) {
      vod = cmDetail(vid, start, site);
      eps = cmEps(vod);
      if (!cmEpCount(eps)) throw new Error('影片没有播放地址：' + cmTrim(vod.vod_name));
      n = eps[cmPrefSrc(eps)].eps.length; // album = episodes of the preferred line (spec v3)
      if (n === 1) return {kind: 'song', song: cmVodItem(vod, site)};
      return {kind: 'album', album: {id: 'cma:' + site.key + ':' + vid, title: cmTrim(vod.vod_name) || ('影片 ' + vid), artist: cmTrim(vod.vod_remarks) || '', artwork: cmPic(vod.vod_pic, site.base), count: n, description: cmTrim(vod.vod_blurb) || '', extra: cmExtra(site, {kind: 'cms', vid: vid})}};
    }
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
        origin = cmOriginOf(value);
        ss = cmSites();
        for (i = 0; i < ss.length; i++) if (cmOriginOf(ss[i].base) === origin) {site = ss[i]; break;}
        if (!site) { // unknown site: register its endpoint under a key derived from the origin
          key = 'o' + cmHash(origin);
          storage.set('cm.base.' + key, origin + '/api.php/provide/vod');
          site = cmSiteOf(key, origin + '/api.php/provide/vod');
        }
        return open(vid);
      }
      throw new Error('无法识别的链接：' + value);
    }
    if (/^\d{2,}$/.test(value)) {site = cmSites()[0]; return open(value);} // bare vod id -> first site
    throw new Error('无法识别的链接：' + value); // host falls back to search
  },
  getAlbumInfo: function (album, page) {
    var start = Date.now(), p = Math.max(1, Number(page) || 1);
    var id = String((album && album.id) || ''), pid = cmParseId(id);
    if (pid.kind !== 'cma' || !pid.rest[0]) throw new Error('专辑无效');
    var site = cmSiteOf(pid.key, album && album.extra && album.extra.base), vid = pid.rest[0], s = pid.rest[1] != null ? Number(pid.rest[1]) : -1;
    var vod = cmDetail(vid, start, site), eps = cmEps(vod);
    var pic = cmPic(vod.vod_pic, site.base), title = cmTrim(vod.vod_name) || ('影片 ' + vid);
    if (!eps.length) throw new Error('影片没有播放地址');
    // The album lists the preferred line's episodes only; other lines are getLines entries
    // (spec v3). A trailing source index still resolves an explicit line for ids saved by older versions.
    if (s < 0 || s >= eps.length) s = cmPrefSrc(eps);
    var src = eps[s], items = [], j, lo = (p - 1) * 40, hi = Math.min(src.eps.length, p * 40);
    for (j = lo; j < hi; j++) items.push(cmEpItem(site, vid, pic, s, j, src.eps[j], src.name));
    var meta = {id: id, title: pid.rest[1] == null ? title : (title + ' · ' + src.name), artist: cmTrim(vod.vod_remarks) || '', artwork: pic, count: src.eps.length, description: cmTrim(vod.vod_blurb) || '', extra: cmExtra(site, {kind: 'cms', vid: vid, s: s})};
    return {album: meta, items: items, hasMore: p * 40 < src.eps.length};
  },
  // Spec v3 lines: this site's play sources carrying the current episode (preferred first; id = source index),
  // then every OTHER site (id x:<key>, resolved by title search only when picked).
  getLines: function (item) {
    var ex = (item && item.extra) || {}, e = Number(ex.e) || 0;
    if (!ex.vid) return [];
    var site = cmItemSite(ex), eps = cmEps(cmDetail(String(ex.vid), Date.now(), site)), out = [], i, pref = cmPrefSrc(eps), ss = cmSites();
    for (i = 0; i < eps.length; i++) if (eps[i].eps.length > e && i === pref) out.push({id: String(i), label: eps[i].name});
    for (i = 0; i < eps.length; i++) if (eps[i].eps.length > e && i !== pref) out.push({id: String(i), label: eps[i].name});
    for (i = 0; i < ss.length; i++) if (ss[i].key !== site.key) out.push({id: 'x:' + ss[i].key, label: ss[i].name + '（同名搜索）'});
    return out;
  },
  getMediaSource: function (item, qualityId, lineId) {
    var ex = (item && item.extra) || {}, url = cmTrim(ex.url), eps = null, i, s = ex.s || 0, e = ex.e || 0, line = null;
    var lid = lineId == null ? '' : String(lineId), site, vod, other, now = Date.now();
    if (ex.vid) { // vod / episode item: detail is cached, so backups from other play sources are free
      site = cmItemSite(ex);
      if (lid.indexOf('x:') === 0) { // another site: find the same title there by name
        other = cmSiteOf(lid.slice(2), '');
        vod = cmMatchTitle(other, cmTrim(cmDetail(String(ex.vid), now, site).vod_name) || cmTrim(item.title), now);
        if (!vod) throw new Error('该站没有找到同名影片：' + other.name);
        eps = cmEps(vod);
        s = cmPrefSrc(eps);
        e = Math.min(e, eps[s].eps.length - 1);
        url = eps[s].eps[e].url;
        line = {id: lid, label: other.name + '（同名搜索）'};
      } else {
        eps = cmEps(cmDetail(ex.vid, now, site));
        if (!eps.length) throw new Error('影片没有播放地址');
        if (lid) { // host line switch: that source, same episode
          var li = Number(lid);
          if (li >= 0 && li < eps.length) {s = li; ex.s = li;}
        }
        if (s >= eps.length) {s = 0; ex.s = 0;}
        if (e >= eps[s].eps.length) {e = 0; ex.e = 0;}
        if (lid || !url) url = eps[s].eps[e].url;
        line = {id: String(s), label: eps[s].name};
      }
    }
    if (!url) throw new Error('播放地址无效');
    var res = {url: url, kind: 'video', headers: {'User-Agent': CM_UA, Accept: '*/*'}, backupUrls: []};
    if (line) res.line = line;
    if (eps && eps.length > 1) { // other play sources at the same episode: help old hosts without lines
      for (i = 0; i < eps.length; i++) {
        if (i === s) continue;
        if (eps[i].eps.length > e) res.backupUrls.push(eps[i].eps[e].url);
      }
    }
    res.mime = cmMime(url);
    return res;
  }
};
