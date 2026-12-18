// MMPlayerEx video plugin: TVBox box configs (TVBox / 影视盒子配置), type 1 + csp_XBPQ sites.
// A TVBox config is a JSON "site list + spider rules" file (e.g. the gaotianliuyun/gao configs).
// Its type 1 sites are plain MacCMS (苹果CMS) provide/vod JSON APIs -- the same protocol as
// mm.video.cms -- fetched and parsed here directly. Type 3 sites whose api is csp_XBPQ carry a
// declarative text-rule file (ext: "./XBPQ/name.json" next to the config, or inline JSON): the
// rules are "左&&右" delimiter templates, never code, so this plugin interprets them locally
// (v1.2, same semantics as FongMi's XBPQ spider minus the jar). Other type 3 sites (drpy /
// XPath / other csp_* classes) still need the config's Android spider jar -- never executed, so
// those sites (and 直播 / 豆瓣 / B站 / 网盘 entries) are dropped at load.
// No HTML parsing, no rules/ regex pass: play urls come as "线路名$$$第1集$url#第2集$url" and are
// split here; direct m3u8 links, mpv plays them natively.
// Each config site is an independent RESOURCE: the online page's site dropdown (getSources) picks
// the site; item ids carry the site key (tbv:<key>:<vid>) so a vod_id is never resolved against
// another site. Switching an item to another site is the host's 换源: it searches every
// getSources() entry by TITLE (search(…, sourceId)), never by id.
// Spec v3 lines: getLines lists the play sources carrying the current episode; the player's
// 线路 button switches them via the lineId parameter of getMediaSource. The album (and the
// albumRef of an item) lists the preferred line's episodes only; other lines stay reachable
// as lines and as backupUrls (helps old hosts).
// Parse chain (v1.1): when a play url is not a direct stream, the config's "parses" array is
// tried in order (FongMi ParseJob semantics): type 1 = JSON api {"url"|"data.url", ua/referer/
// cookie} -- fully supported; type 0 = WebView sniffing in FongMi, here fetched as html/text and
// regex-extracted (works for jx sites embedding the m3u8 in plain html, fails silently for
// js-driven ones); type 2/3/4 need the config's jar -- never run. Redirect straight to a stream
// is caught with followRedirects:false + Location.
// Simple version: no cookie / 播放记录, no quality tiers, no site auth, no spider / rules.
var TB_BUDGET = 14000; // total per-call budget; the host aborts a call at 15 s wall clock
var TB_TIMEOUT = 9000; // per-request cap (resource sites answer in ~1 s)
var TB_PX_TMO = 3500; // per-parser cap inside the parse chain (dead jx sites time out fast)
var TB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var TB_PAGE = 20; // items per page handed to the host
var TB_CFG_TTL = 21600000; // 6 h, TVBox configs change rarely
var TB_CLASS_TTL = 21600000; // 6 h, categories change rarely
var TB_DET_TTL = 1800000; // 30 min, vod detail (play urls are stable)
var TB_DEF_CFG = 'https://gcore.jsdelivr.net/gh/yw88075/tvbox/yw.json'; // 心魔 yw.json: 151 sites, 20 type=1 MacCMS + 94 csp_XBPQ rule sites
function tbErr(e) {return String((e && e.message) || e);}
function tbHost(u) {var m = String(u).match(/^https?:\/\/([^\/]+)/i); return m ? m[1] : String(u);}
function tbScheme(u) {var m = String(u).match(/^(https?:)/i); return m ? m[1] : 'https:';}
function tbOriginOf(u) {var m = String(u).match(/^(https?:\/\/[^\/]+)/i); return m ? m[1] : '';}
function tbTrim(s) {return String(s == null ? '' : s).replace(/^\s+|\s+$/g, '');}
// Site root or full endpoint -> endpoint. Anything that looks like a php path is kept as-is.
function tbNorm(u) {
  u = tbTrim(u).replace(/\/+$/, '');
  if (!u) return '';
  if (/api\.php|provide\/vod/i.test(u)) return u;
  return u + '/api.php/provide/vod';
}
function tbHash(s) {var h = 5381, i; s = String(s).replace(/\/+$/, ''); for (i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return ('000000' + h.toString(16)).slice(-6);}
function tbQuery(p) {
  var out = [], k;
  for (k in p) if (Object.prototype.hasOwnProperty.call(p, k) && p[k] != null && p[k] !== '') out.push(encodeURIComponent(k) + '=' + encodeURIComponent(p[k]));
  return out.join('&');
}
// ---- TVBox config -------------------------------------------------------------------------------------
// The config url: userVariables.configUrl, else the default (gaotianliuyun/gao @ 0827).
function tbCfgUrl() {return tbTrim(env.get('configUrl') || '') || TB_DEF_CFG;}
// Storage-only site list (never fetches); [] when nothing matching the current url is cached.
function tbCachedSites() {
  var c = storage.get('tbv:cfg');
  return (c && c.url === tbCfgUrl() && Array.isArray(c.sites)) ? c.sites : [];
}
// Storage-only csp_XBPQ site list ([] when nothing matching the current url is cached).
function tbCachedXb() {
  var c = storage.get('tbv:cfg');
  return (c && c.url === tbCfgUrl() && Array.isArray(c.xb)) ? c.xb : [];
}
// TVBox configs in the wild are not strict JSON: // and /* */ comments and trailing commas are
// common (TVBox's own parser tolerates them, e.g. the gaotianliuyun 0826 config). Strip them
// outside string literals before parsing; URL "//" inside strings is untouched.
function tbStrip(s) {
  s = String(s);
  var out = '', i = 0, n = s.length, inStr = false, esc = false, c, j;
  while (i < n) {
    c = s.charAt(i);
    if (inStr) {
      out += c;
      if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false;
      i++; continue;
    }
    if (c === '"') {inStr = true; out += c; i++; continue;}
    if (c === '/' && s.charAt(i + 1) === '/') {while (i < n && s.charAt(i) !== '\n') i++; continue;}
    if (c === '/' && s.charAt(i + 1) === '*') {i += 2; while (i < n && !(s.charAt(i) === '*' && s.charAt(i + 1) === '/')) i++; i += 2; continue;}
    if (c === ',') {
      j = i + 1;
      while (j < n && /\s/.test(s.charAt(j))) j++;
      if (j < n && (s.charAt(j) === '}' || s.charAt(j) === ']')) {i++; continue;} // trailing comma
    }
    out += c; i++;
  }
  return out;
}
// Stable, host-safe site key: keep [A-Za-z0-9_-], else hash the original (CJK keys like 暴風).
function tbKey(raw, i, seen) {
  raw = tbTrim(raw);
  var k = raw.replace(/[^A-Za-z0-9_-]/g, ''), base, n = 1;
  if (!k) k = 'k' + tbHash(raw || ('site' + i));
  base = k;
  while (seen[k]) k = base + '_' + (++n);
  seen[k] = 1;
  return k;
}
// Fetch + parse a TVBox config (cached 6 h per url; a stale cache is used -- warned -- when the
// fetch fails). Two kinds of sites survive: type 1 (plain MacCMS JSON APIs) and type 3 with
// api=csp_XBPQ (declarative text-rule files, interpreted by the xb* helpers below -- no jar).
// Other type 3 sites (drpy / XPath / other csp_* classes) need third-party Android code and are
// dropped. Sites sharing one api are de-duplicated (first key wins). The "parses" array (jx
// parse APIs, v1.1) is normalized and cached alongside (cache tag pv:3 -- older caches re-fetch
// once; pv:2 had no xb sites, pv:1 no parses).
function tbFetchCfg(start, cap) {
  var url = tbCfgUrl(), c = storage.get('tbv:cfg'), left = TB_BUDGET - (Date.now() - start) - 600;
  if (c && c.url === url && Array.isArray(c.sites) && c.pv === 3 && Date.now() - (Number(c.ts) || 0) < TB_CFG_TTL) return c;
  if (left < 2500) {
    if (c && Array.isArray(c.sites)) {console.warn('TVBox 配置加载超时，使用旧缓存'); return c;}
    throw new Error('TVBox 配置加载超时：' + tbHost(url));
  }
  var r, d, sites = [], xb = [], parses = [], i, s, api, seen = {}, bases = {}, fl;
  try {
    r = http.get(url, {'User-Agent': TB_UA, Accept: '*/*'}, {timeoutMs: Math.min(cap || TB_TIMEOUT, left)});
    if (r.status !== 200) throw new Error('HTTP ' + r.status);
    d = JSON.parse(tbStrip(String(r.body).replace(/^\uFEFF/, '')));
  } catch (e) {
    if (c && Array.isArray(c.sites)) {console.warn('TVBox 配置不可用，使用旧缓存：' + tbErr(e)); return c;}
    throw new Error('TVBox 配置不可用（' + tbHost(url) + '）：' + tbErr(e));
  }
  if (!d || !Array.isArray(d.sites)) throw new Error('配置缺少 sites 数组：' + tbHost(url));
  for (i = 0; i < d.sites.length; i++) {
    s = d.sites[i];
    if (!s) continue;
    if (String(s.type) === '1') { // plain MacCMS JSON api
      api = tbNorm(tbTrim(s.api || ''));
      if (!/^https?:\/\//i.test(api) || bases[api]) continue;
      bases[api] = 1;
      fl = s.flags;
      if (typeof fl === 'string') fl = fl.split(',');
      sites.push({
        key: tbKey(s.key || s.name, i, seen),
        name: tbTrim(s.name) || tbTrim(s.key) || ('站点 ' + (i + 1)),
        base: api, ix: i,
        searchable: !(s.searchable === 0 || s.searchable === '0' || s.searchable === false),
        flags: (Array.isArray(fl) ? fl : []).map(function (x) {return tbTrim(x).toLowerCase();}).filter(Boolean)
      });
    } else if (/^csp_xbpq$/i.test(tbTrim(s.api)) && tbTrim(s.ext)) { // declarative text rules (v1.2)
      xb.push({
        key: tbKey(s.key || s.name, i, seen),
        name: tbTrim(s.name) || tbTrim(s.key) || ('站点 ' + (i + 1)),
        ext: tbTrim(s.ext), ix: i, xb: 1,
        searchable: !(s.searchable === 0 || s.searchable === '0' || s.searchable === false)
      });
    } // type 2/4 and other csp_* / drpy / spider sites: need the jar, ignored
  }
  var pl = Array.isArray(d.parses) ? d.parses : [];
  for (i = 0; i < pl.length; i++) {
    s = pl[i];
    if (!s || !/^https?:\/\//i.test(tbTrim(s.url))) continue;
    fl = s.ext && s.ext.flag;
    if (typeof fl === 'string') fl = fl.split(',');
    parses.push({
      name: tbTrim(s.name) || ('解析' + (i + 1)),
      type: Number(s.type) === 1 ? 1 : 0, // 0 = web page, 1 = json api (FongMi); 2/3/4 need the jar
      url: tbTrim(s.url),
      flag: (Array.isArray(fl) ? fl : []).map(function (x) {return tbTrim(x).toLowerCase();}).filter(Boolean)
    });
  }
  if (!sites.length && !xb.length) throw new Error('配置里没有可用站点（type=1 MacCMS 或 csp_XBPQ 规则站）：' + tbHost(url));
  var out = {url: url, ts: Date.now(), pv: 3, sites: sites, xb: xb, parses: parses};
  storage.set('tbv:cfg', out);
  return out;
}
function tbLoadCfg(start, cap) {return tbFetchCfg(start, cap).sites;}
// Parse APIs of the current config ([] when none / config unreachable -- the chain degrades).
function tbCfgParses(start) {
  try {var p = tbFetchCfg(start, 3000).parses; return Array.isArray(p) ? p : [];} catch (e) {return [];}
}
// key -> site (type 1 or csp_XBPQ). Unknown / empty keys fall back to the base carried by the
// item (ex.base, type 1 only), else the first site of the current config (a changed config key
// then degrades to "play on the first site").
function tbSiteOf(key, base, start) {
  var ss, xs, i, cfg;
  key = tbTrim(key); base = tbTrim(base);
  ss = tbCachedSites(); xs = tbCachedXb();
  if (key) {
    for (i = 0; i < ss.length; i++) if (ss[i].key === key) return ss[i];
    for (i = 0; i < xs.length; i++) if (xs[i].key === key) return xs[i];
    if (base) return {key: key, name: tbHost(base), base: base, searchable: true};
  }
  cfg = tbFetchCfg(start || Date.now(), TB_TIMEOUT);
  ss = cfg.sites || []; xs = cfg.xb || [];
  if (key) {
    for (i = 0; i < ss.length; i++) if (ss[i].key === key) return ss[i];
    for (i = 0; i < xs.length; i++) if (xs[i].key === key) return xs[i];
    if (base) return {key: key, name: tbHost(base), base: base, searchable: true};
  }
  if (ss.length) return ss[0];
  if (xs.length) return xs[0];
  throw new Error('TVBox 配置里没有可用站点');
}
// The site that an item / album belongs to.
function tbItemSite(ex, start) {return tbSiteOf(String((ex && ex.site) || ''), ex && ex.base, start);}
// One provide/vod call against ONE site (no rotation across sites: they are separate resources).
function tbGet(params, start, base, cap) {
  var left = TB_BUDGET - (Date.now() - start) - 400, r, d;
  if (left < 1500) throw new Error('MacCMS 接口超时：' + tbHost(base));
  try {
    r = http.get(base + (base.indexOf('?') < 0 ? '?' : '&') + tbQuery(params), {'User-Agent': TB_UA, Accept: '*/*'}, {timeoutMs: Math.min(cap || TB_TIMEOUT, left)});
    if (r.status !== 200) throw new Error('HTTP ' + r.status);
    d = JSON.parse(String(r.body).replace(/^\uFEFF/, ''));
    if (d.code != null && String(d.code) !== '1') throw new Error(String(d.msg || ('code ' + d.code)));
    if (!d.list || !Array.isArray(d.list)) throw new Error('响应缺少 list');
    return d;
  } catch (e) {throw new Error('MacCMS 接口不可用（' + tbHost(base) + '）：' + tbErr(e));}
}
// ---- vod field helpers ----------------------------------------------------------------------------
// "线路A$$$第1集$url#第2集$url" -> [{name, eps:[{name, url}]}]
function tbEps(v) {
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
      if (di >= 0) eps.push({name: tbTrim(seg.slice(0, di)), url: seg.slice(di + 1)});
      else if (seg.indexOf('://') > 0) eps.push({name: '', url: seg}); // url-only segment
      else eps.push({name: tbTrim(seg), url: ''});
    }
    clean = [];
    for (j = 0; j < eps.length; j++) if (eps[j].url) clean.push(eps[j]);
    if (clean.length) out.push({name: tbTrim(names[i]) || ('线路' + (i + 1)), eps: clean});
  }
  return out;
}
function tbPic(p, base) {
  p = tbTrim(p);
  if (!p) return '';
  if (p.indexOf('//') === 0) return tbScheme(base) + p;
  if (/^https?:\/\//i.test(p)) return p;
  if (p.charAt(0) === '/') return tbOriginOf(base) + p;
  return tbOriginOf(base) + '/' + p;
}
function tbEpCount(eps) {var n = 0, i; for (i = 0; i < eps.length; i++) n += eps[i].eps.length; return n;}
// Preferred line: the first whose episodes are direct m3u8 (multi-line sites list web-share
// lines first, e.g. lzi "liangzi$$$lzm3u8"); falls back to the first line.
function tbPrefSrc(eps) {
  var i;
  for (i = 0; i < eps.length; i++) if (/\.m3u8([?#]|$)/i.test(eps[i].eps[0].url)) return i;
  return 0;
}
// ids: tbv:<key>:<vid>  tba:<key>:<vid>[:<s>]  tbe:<key>:<vid>:<s>:<e>
function tbParseId(id) {
  var p = String(id || '').split(':'), key = '', rest;
  if (p.length > 1 && !/^\d+$/.test(p[1])) {key = p[1]; rest = p.slice(2);} else rest = p.slice(1);
  return {kind: p[0], key: key, rest: rest};
}
// Tag an extra with its site (base only when the site is not in / no longer in the config list;
// csp_XBPQ sites carry no api base).
function tbExtra(site, extra) {
  extra.site = site.key;
  if (!site.base) return extra;
  var ss = tbCachedSites(), i, cur = null;
  for (i = 0; i < ss.length; i++) if (ss[i].key === site.key) {cur = ss[i]; break;}
  if (!cur || cur.base !== site.base) extra.base = site.base;
  return extra;
}
// vod -> host item (+ albumRef when the preferred line has more than one episode). s/e locate
// the first playable stream. The album lists the preferred line's episodes only; the other
// lines surface as getLines entries and as backupUrls (spec v3).
function tbVodItem(v, site) {
  var eps = tbEps(v), s = tbPrefSrc(eps), vid = String(v.vod_id);
  var item = {id: 'tbv:' + site.key + ':' + vid, title: tbTrim(v.vod_name) || ('影片 ' + vid),
    artist: tbTrim(v.vod_remarks) || tbTrim(v.type_name) || '', artwork: tbPic(v.vod_pic, site.base), duration: 0,
    extra: tbExtra(site, {kind: 'tvb', vid: vid, s: s, e: 0, url: eps.length ? eps[s].eps[0].url : ''})};
  if (eps.length && eps[s].eps.length > 1) item.albumRef = {id: 'tba:' + site.key + ':' + vid, title: item.title, artist: item.artist, artwork: item.artwork, count: eps[s].eps.length,
    description: tbTrim(v.vod_blurb) || '', extra: tbExtra(site, {kind: 'tvb', vid: vid})};
  return item;
}
function tbEpItem(site, vid, pic, s, e, ep, srcName, vtitle) {
  return {id: 'tbe:' + site.key + ':' + vid + ':' + s + ':' + e, title: tbTrim(ep.name) || ('第' + (e + 1) + '集'), artist: srcName,
    artwork: pic, duration: 0, query: vtitle, extra: tbExtra(site, {kind: 'tvb-ep', vid: vid, s: s, e: e, url: ep.url})};
}
function tbMime(u) {
  var p = String(u).split(/[?#]/)[0].toLowerCase();
  if (/\.m3u8$/.test(p)) return 'application/vnd.apple.mpegurl';
  if (/\.mp4$/.test(p)) return 'video/mp4';
  if (/\.flv$/.test(p)) return 'video/x-flv';
  if (/\.ts$/.test(p)) return 'video/mp2t';
  if (/\.mkv$/.test(p)) return 'video/x-matroska';
  if (/\.webm$/.test(p)) return 'video/webm';
  return '';
}
// ---- parse chain (config "parses" / jx) -------------------------------------------------------------------
function tbIsStream(u) {return /^https?:\/\//i.test(String(u)) && /\.(m3u8|ts|flv|mp4|mkv|webm|mov)([?#]|$)/i.test(String(u).split(/[?#]/)[0]);}
function tbHeader(hs, name) {
  var k;
  if (!hs) return '';
  for (k in hs) if (Object.prototype.hasOwnProperty.call(hs, k) && String(k).toLowerCase() === name) return String(hs[k]);
  return '';
}
// Resolve a possibly-relative url (302 Location, json value, html-extracted) against a base.
function tbAbs(u, base) {
  u = tbTrim(u);
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  if (u.indexOf('//') === 0) return tbScheme(base) + u;
  if (u.charAt(0) === '/') return tbOriginOf(base) + u;
  return String(base).split(/[?#]/)[0].replace(/\/[^\/]*$/, '') + '/' + u;
}
// First plausible stream url hidden in an html / text body (jx pages that embed the m3u8).
function tbExtract(body) {
  var m = String(body).match(/(?:https?:)?\/\/[^"'<>\s\\()]+?\.(?:m3u8|mp4|flv|ts|mkv|webm|mov)(?:\?[^"'<>\s\\()]*)?/gi), i;
  if (!m) return '';
  for (i = 0; i < m.length; i++) if (/^https:/i.test(m[i])) return m[i]; // https before protocol-relative
  return m[0];
}
// FongMi readJsonResult: "url", then "data.url"; a few common aliases added (harmless superset).
function tbJsonCand(o) {
  if (!o || typeof o !== 'object') return '';
  var d = (o.data && typeof o.data === 'object') ? o.data : null;
  var cands = [o.url, d && d.url, o.parse, d && d.parse, typeof o.data === 'string' ? o.data : ''], i, c;
  for (i = 0; i < cands.length; i++) {
    c = tbTrim(cands[i]);
    if (/^https?:\/\//i.test(c)) return c;
  }
  return '';
}
// FongMi getHeader: the json may carry ua / referer / cookie for the resulting stream request.
function tbJsonHeaders(o) {
  var h = {}, k, low, v;
  if (!o || typeof o !== 'object') return h;
  for (k in o) {
    if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
    low = String(k).toLowerCase(); v = o[k];
    if (typeof v !== 'string' || !v) continue;
    if (low === 'user-agent' || low === 'ua') h['User-Agent'] = v;
    else if (low === 'referer' || low === 'referrer') h.Referer = v;
    else if (low === 'cookie') h.Cookie = v;
  }
  return h;
}
// One parser against one target -> {url, from, headers} (url may still be a page; the chain
// decides) or null. Request = parser.url + target, percent-encoded first, raw concatenation
// (FongMi's own form) as fallback. followRedirects:false so a 302 straight to the stream is
// caught via Location instead of downloading media bytes.
function tbParseOne(pr, target, start) {
  var variants = [encodeURIComponent(target), target], vi, r, body, cand, o, ct;
  for (vi = 0; vi < variants.length; vi++) {
    var left = TB_BUDGET - (Date.now() - start) - 700;
    if (left < (vi ? 2400 : 1200)) break;
    var reqUrl = pr.url + variants[vi];
    try {
      r = http.get(reqUrl, {'User-Agent': TB_UA, Accept: '*/*'}, {timeoutMs: Math.min(vi ? 2000 : TB_PX_TMO, left), followRedirects: false});
    } catch (e) {
      if (/timed out/i.test(tbErr(e))) throw e; // host deadline: abort the whole chain
      continue;
    }
    if (r.status >= 300 && r.status < 400) {
      cand = tbAbs(tbHeader(r.headers, 'location'), pr.url);
      if (cand && tbIsStream(cand)) return {url: cand, from: pr.name, headers: {}};
      continue;
    }
    if (r.status !== 200) continue;
    ct = (tbHeader(r.headers, 'content-type') || '').toLowerCase();
    // media / playlist served AT the parser url itself: the player re-requests it (redirects and
    // headers included) -- no stream extension to detect, so flag it for the chain.
    if (/^(video\/|application\/octet-stream)/.test(ct)) return {url: reqUrl, from: pr.name, headers: {}, stream: true};
    body = String(r.body || '');
    if (/^\s*#EXTM3U/.test(body)) return {url: reqUrl, from: pr.name, headers: {}, stream: true};
    try {
      o = JSON.parse(body.replace(/^\uFEFF/, ''));
      cand = tbJsonCand(o);
      if (cand) return {url: tbAbs(cand, pr.url), from: pr.name, headers: tbJsonHeaders(o)};
    } catch (e) { /* not json */ }
    var t2 = tbTrim(body);
    if (/^https?:\/\/\S+$/i.test(t2) && t2.length < 2000) return {url: tbAbs(t2, pr.url), from: pr.name, headers: {}}; // plain-url body
    cand = tbExtract(body);
    if (cand) return {url: tbAbs(cand.replace(/&amp;/g, '&'), pr.url), from: pr.name, headers: {}};
  }
  return null;
}
// Try the config's parsers, in order, until one yields a playable stream. Parsers whose ext.flag
// names platforms are only tried for sites carrying a matching flag (FongMi parity; plain MacCMS
// sites carry none, so those parsers are skipped). A parser answering with another page recurses
// (bounded) through the chain.
function tbParseChain(target, start, flags, depth) {
  var prs = tbCfgParses(start), i, pr, res, j, hit;
  depth = depth || 0;
  if (!prs.length || depth > 2) return null;
  for (i = 0; i < prs.length; i++) {
    if (TB_BUDGET - (Date.now() - start) < 2400) break;
    pr = prs[i];
    if (pr.flag.length) {
      hit = false;
      for (j = 0; j < pr.flag.length && !hit; j++) if (flags && flags.indexOf(pr.flag[j]) >= 0) hit = true;
      if (!hit) continue;
    }
    res = tbParseOne(pr, target, start);
    if (!res) continue;
    console.log('TVBox 解析：' + pr.name + ' → ' + tbHost(res.url));
    if (res.stream || tbIsStream(res.url)) return res;
    res = tbParseChain(res.url, start, flags, depth + 1); // still a page: try the others on it
    if (res) return res;
  }
  return null;
}
// ---- XBPQ (csp_XBPQ declarative text rules) ----------------------------------------------------------------
// A rule file is JSON with Chinese keys; every rule value is a "左&&右" delimiter template:
// the text between the left and right delimiter(s). Extra && parts before the last two narrow
// the search; "||" separates alternatives tried in order (FongMi / xiaomu XBPQ semantics).
// Rules are DATA, never code -- nothing here evaluates any rule string.
function xbVal(rule, k) {var v = rule ? rule[k] : null; return typeof v === 'string' ? tbTrim(v) : (v == null ? '' : String(v));}
function xbCut(s, sep) {var i = String(s).indexOf(sep); return i < 0 ? null : [String(s).slice(0, i), String(s).slice(i + sep.length)];}
// between(body, rule, keep): all segments of body matched by rule; keep=true re-includes the
// delimiters (list blocks are kept whole so nested 标题/链接 rules can extract from them).
function xbBetween(body, rule, keep) {
  rule = tbTrim(rule);
  if (!rule) return [];
  var alts = String(rule).split('||'), ai, alt, parts, pre, start, end, rest, res, after, cut, value, tail;
  for (ai = 0; ai < alts.length; ai++) {
    alt = alts[ai];
    parts = alt.split('&&');
    if (parts.length < 2) continue;
    start = parts[parts.length - 2]; end = parts[parts.length - 1];
    rest = body;
    for (pre = 0; pre < parts.length - 2; pre++) { // narrowing prefixes must appear in order
      cut = xbCut(rest, parts[pre]);
      if (!cut) {rest = ''; break;}
      rest = cut[1];
    }
    res = [];
    while (rest) {
      after = rest;
      if (start) {cut = xbCut(rest, start); if (!cut) break; after = cut[1];}
      if (!end) {res.push(after); break;}
      cut = xbCut(after, end);
      if (!cut) break;
      value = cut[0]; tail = cut[1];
      res.push(keep ? start + value + end : value);
      rest = tail;
    }
    if (res.length) return res;
  }
  return [];
}
function xbUnesc(s) {
  return String(s).replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, function (m, e) {
    if (e === 'amp') return '&';
    if (e === 'lt') return '<';
    if (e === 'gt') return '>';
    if (e === 'quot') return '"';
    if (e === 'apos' || e === '#39' || e === '#x27' || e === '#X27') return "'";
    if (e === 'nbsp' || e === '#160') return ' ';
    if (e.charAt(0) === '#') {
      var c = (e.charAt(1) === 'x' || e.charAt(1) === 'X') ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return isFinite(c) ? String.fromCharCode(c) : m;
    }
    return m;
  });
}
function xbExtract(body, rule) {var r = xbBetween(body, rule, false); return r.length ? xbUnesc(r[0]) : '';}
function xbPlain(s) { // goquery .Text(): drop tags, unescape, collapse whitespace
  s = String(s == null ? '' : s);
  if (s.indexOf('<') < 0) return tbTrim(xbUnesc(s));
  return tbTrim(xbUnesc(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' '));
}
function xbTpl(raw, vals) { // {cateId} / {pg} / {wd} ...; unfilled placeholders become ''
  return String(raw).replace(/\{([a-zA-Z]+)\}/g, function (m, k) {return vals[k] != null ? String(vals[k]) : '';});
}
// 请求头: JSON object | "手机" (mobile UA) | "电脑" (desktop default) | "K$V#K2$V2" pairs.
function xbHeaders(d) {
  var h = {'User-Agent': TB_UA}, v = d['请求头'], k, pair, eq, i;
  if (v && typeof v === 'object') {
    for (k in v) if (Object.prototype.hasOwnProperty.call(v, k)) h[String(k)] = String(v[k]);
    return h;
  }
  v = tbTrim(v);
  if (v === '手机') h['User-Agent'] = 'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
  else if (v && v !== '电脑') {
    pair = v.split('#');
    for (i = 0; i < pair.length; i++) {
      eq = pair[i].indexOf('$');
      if (eq > 0) h[tbTrim(pair[i].slice(0, eq))] = tbTrim(pair[i].slice(eq + 1));
    }
  }
  return h;
}
// 分类: "name$id#name2$id2"; or 分类 names + 分类值 ids paired by "&".
function xbCats(d) {
  var out = [], parts = xbVal(d, '分类').split('#'), i, cut, ids, names;
  for (i = 0; i < parts.length; i++) {
    cut = xbCut(parts[i], '$');
    if (cut && tbTrim(cut[1])) out.push({id: tbTrim(cut[1]), name: tbTrim(cut[0]) || tbTrim(cut[1])});
  }
  if (!out.length) {
    names = xbVal(d, '分类').split('&'); ids = xbVal(d, '分类值').split('&');
    for (i = 0; i < ids.length; i++) if (tbTrim(ids[i])) out.push({id: tbTrim(ids[i]), name: tbTrim(names[i]) || tbTrim(ids[i])});
  }
  return out;
}
// Rule file location: inline JSON ("{...}") or a path relative to the config url
// ("./XBPQ/熊猫影视.json" -> <config dir>/XBPQ/熊猫影视.json, non-ASCII segments encoded).
function xbRuleUrl(cfgUrl, ext) {
  ext = tbTrim(ext);
  if (/^https?:\/\//i.test(ext)) return ext;
  var dir = String(cfgUrl).split(/[?#]/)[0].replace(/\/[^\/]*$/, '/');
  ext = ext.replace(/^\.\//, '');
  while (ext.indexOf('../') === 0) {ext = ext.slice(3); dir = dir.replace(/\/[^\/]*\/$/, '/');}
  return dir + ext.split('/').map(function (sg) {return /[^\x21-\x7e]/.test(sg) ? encodeURIComponent(sg) : sg;}).join('/');
}
// Load (and cache 6 h per config + ext) one site's rule: {home, headers, cats, direct, raw}.
function xbLoad(site, start) {
  var cfg = tbFetchCfg(start, TB_TIMEOUT), key = 'xb:r:' + site.key, c = storage.get(key);
  if (c && c.cfg === cfg.url && c.ext === site.ext && c.rule && Date.now() - (Number(c.ts) || 0) < TB_CFG_TTL) return c.rule;
  var raw = tbTrim(site.ext), r, d, left = TB_BUDGET - (Date.now() - start) - 600;
  if (raw.charAt(0) !== '{') {
    if (left < 2000) throw new Error('XBPQ 规则加载超时：' + site.name);
    try {
      r = http.get(xbRuleUrl(cfg.url, raw), {'User-Agent': TB_UA, Accept: '*/*'}, {timeoutMs: Math.min(TB_TIMEOUT, left)});
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      raw = String(r.body).replace(/^\uFEFF/, '');
    } catch (e) {throw new Error('XBPQ 规则不可用（' + site.name + '）：' + tbErr(e));}
  }
  try {d = JSON.parse(tbStrip(raw));} catch (e) {throw new Error('XBPQ 规则不是有效 JSON（' + site.name + '）：' + tbErr(e));}
  if (!d || typeof d !== 'object') throw new Error('XBPQ 规则无效：' + site.name);
  var home = xbVal(d, '主页url');
  if (!/^https?:\/\//i.test(home)) throw new Error('XBPQ 规则缺少有效的主页url：' + site.name);
  var rule = {home: home, headers: xbHeaders(d), cats: xbCats(d), direct: xbVal(d, '直接播放') === '1', raw: d};
  storage.set(key, {cfg: cfg.url, ext: site.ext, ts: Date.now(), rule: rule});
  return rule;
}
// One page request with the rule's headers + Referer home; body as text (the host converts
// GBK / GB18030 / BIG5 / UTF-16 responses to UTF-8 -- spec v3 §1 -- so every site works).
function xbFetch(rule, url, start, cap) {
  var left = TB_BUDGET - (Date.now() - start) - 500, h = {}, k, r;
  if (left < 1500) throw new Error('XBPQ 站点超时：' + rule.home);
  for (k in rule.headers) if (Object.prototype.hasOwnProperty.call(rule.headers, k)) h[k] = rule.headers[k];
  h.Referer = rule.home;
  try {r = http.get(url, h, {timeoutMs: Math.min(cap || TB_TIMEOUT, left)});}
  catch (e) {if (/timed out/i.test(tbErr(e))) throw e; throw new Error('XBPQ 站点不可用（' + tbHost(url) + '）：' + tbErr(e));}
  if (r.status !== 200) throw new Error('XBPQ 站点返回 HTTP ' + r.status + '：' + tbHost(url));
  return String(r.body || '');
}
// List item -> host item. ids: txb:<key>:<hash(url)> (the url lives in extra); albumRef so the
// episode picker works even though the list page carries no episode count (count stays 0).
function xbItem(site, rule, name, pic, remarks, url) {
  var item = {id: 'txb:' + site.key + ':' + tbHash(url), title: name, artist: remarks || '', artwork: pic || '', duration: 0,
    query: name, extra: tbExtra(site, {kind: 'txb', url: url, title: name, pic: pic || ''})};
  if (!rule.direct) item.albumRef = {id: 'txa:' + site.key + ':' + tbHash(url), title: name, artist: remarks || '', artwork: pic || '',
    count: 0, description: remarks || '', extra: tbExtra(site, {kind: 'txa', url: url, s: -1})};
  return item;
}
// One list page -> items. On search pages the 搜索* rule variants win (falling back to the
// plain keys). No 数组 rule: every <a> wrapping an <img> (stui / myui layouts) is a block.
function xbList(rule, body, isSearch, site) {
  function pick(k) {var v = isSearch ? xbVal(rule.raw, '搜索' + k) : ''; return v || xbVal(rule.raw, k);}
  var blocks = xbBetween(body, pick('数组'), true), i, blk, link, name, pic, m, out = [], seen = {};
  if (!blocks.length) {
    var re = /<a\b[^>]*>[\s\S]*?<\/a>/gi;
    while ((m = re.exec(body))) if (/<img/i.test(m[0])) blocks.push(m[0]);
  }
  for (i = 0; i < blocks.length; i++) {
    blk = blocks[i];
    link = xbExtract(blk, pick('链接'));
    if (!link) {m = blk.match(/<a\b[^>]*?href\s*=\s*["']([^"']+)["']/i); link = m ? xbUnesc(m[1]) : '';}
    if (!link) continue;
    link = tbAbs(xbVal(rule.raw, '链接前缀') + link + xbVal(rule.raw, '链接后缀'), rule.home);
    if (seen[link]) continue;
    name = xbPlain(xbExtract(blk, pick('标题')));
    if (!name) {m = blk.match(/<a\b[^>]*?title\s*=\s*["']([^"']+)["']/i); if (m) name = xbPlain(xbUnesc(m[1]));}
    if (!name) {m = blk.match(/<img\b[^>]*?alt\s*=\s*["']([^"']+)["']/i); if (m) name = xbPlain(xbUnesc(m[1]));}
    if (!name) {m = blk.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i); if (m) name = xbPlain(m[1]);}
    if (!name) continue;
    pic = xbExtract(blk, pick('图片'));
    if (!pic) {m = blk.match(/<img\b[^>]*?(?:data-original|data-src|src)\s*=\s*["']([^"']+)["']/i); pic = m ? xbUnesc(m[1]) : '';}
    seen[link] = 1;
    out.push(xbItem(site, rule, name, pic ? tbAbs(xbUnesc(pic), rule.home) : '', xbPlain(xbExtract(blk, pick('副标题'))), link));
  }
  return out;
}
// Detail page -> {name, pic, desc, lines:[{name, eps:[{name, url}]}]}. Lines come from 线路数组
// (paired by index with 播放数组 groups); episodes from 播放列表 / 播放标题 / 播放链接.
function xbDetail(rule, body) {
  var m, name = '', pic = '', i, j, k;
  m = body.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i); if (m) name = xbPlain(m[1]);
  if (!name) {m = body.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i); if (m) name = xbPlain(m[1]).split(/\s*[-_–|]\s*/)[0];}
  m = body.match(/<meta[^>]+property\s*=\s*["']og:image["'][^>]+content\s*=\s*["']([^"']+)["']/i)
    || body.match(/<meta[^>]+content\s*=\s*["']([^"']+)["'][^>]+property\s*=\s*["']og:image["']/i);
  if (m) pic = tbAbs(xbUnesc(m[1]), rule.home);
  var desc = xbPlain(xbExtract(body, xbVal(rule.raw, '简介')));
  var lineRule = xbVal(rule.raw, '线路数组'), ltRule = xbVal(rule.raw, '线路标题');
  var blocks = xbBetween(body, lineRule, true), plain = xbBetween(body, lineRule, false), names = [], nm;
  for (i = 0; i < blocks.length; i++) { // names paired by index with the 播放数组 groups below
    nm = ltRule ? xbPlain(xbExtract(blocks[i], ltRule)) : '';
    if (!nm) nm = xbPlain(plain[i] != null ? plain[i] : ''); // no 线路标题: the plain segments
    names.push(nm);
  }
  var groups = xbBetween(body, xbVal(rule.raw, '播放数组'), true), out = [];
  var plRule = xbVal(rule.raw, '播放列表'), ptRule = xbVal(rule.raw, '播放标题'), pkRule = xbVal(rule.raw, '播放链接');
  for (i = 0; i < groups.length; i++) {
    var eps = [], subs = xbBetween(groups[i], plRule, true), mm;
    if (!subs.length) {var re2 = /<a\b[^>]*>[\s\S]*?<\/a>/gi; while ((mm = re2.exec(groups[i]))) subs.push(mm[0]);}
    for (j = 0; j < subs.length; j++) {
      var el = subs[j], eu = xbExtract(el, pkRule), en = '';
      if (!eu) {mm = el.match(/<a\b[^>]*?href\s*=\s*["']([^"']+)["']/i); eu = mm ? xbUnesc(mm[1]) : '';}
      if (!eu) continue;
      en = xbPlain(xbExtract(el, ptRule));
      if (!en) {mm = el.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i); if (mm) en = xbPlain(mm[1]);}
      if (!en) en = xbPlain(el);
      eps.push({name: en, url: tbAbs(eu, rule.home)});
    }
    if (eps.length) out.push({name: names[i] || ('线路' + (i + 1)), eps: eps});
  }
  return {name: name, pic: pic, desc: desc, lines: out};
}
// Detail page fetch, cached 30 min per url (play pages are stable).
function xbDetailCached(site, rule, url, start) {
  var key = 'xb:d:' + tbHash(url), c = storage.get(key);
  if (c && c.site === site.key && c.det && Date.now() - (Number(c.ts) || 0) < TB_DET_TTL) return c.det;
  var det = xbDetail(rule, xbFetch(rule, url, start));
  storage.set(key, {ts: Date.now(), site: site.key, det: det});
  return det;
}
// 嗅探词: "#"-separated substrings a stream url should contain (disambiguates among the stream
// urls a page embeds). Without them, any stream-extension url qualifies. Only extension-bearing
// urls are returned (token pages that mpv cannot play are left to the parse chain).
function xbSniff(body, words) {
  var list = [], i, w;
  if (words) {w = String(words).split('#'); for (i = 0; i < w.length; i++) if (tbTrim(w[i])) list.push(tbTrim(w[i]));}
  var re = /(?:https?:)?\/\/[^"'<>\s\\()]+/g, m, best = '';
  while ((m = re.exec(body))) {
    var u = m[0];
    if (!/\.(m3u8|mp4|flv|ts|mkv|webm|mov)([?#]|$)/i.test(u.split(/[?#]/)[0])) continue;
    var hit = !list.length;
    for (i = 0; i < list.length; i++) if (u.indexOf(list[i]) >= 0) {hit = true; break;}
    if (!hit) continue;
    if (/^https:/i.test(u)) return u; // https before protocol-relative
    if (!best) best = u;
  }
  return best;
}
// Episode / item url -> playable {url, headers} or null: direct stream as-is; page -> 嗅探词 /
// generic extraction, then the config's parse chain (parses) as a last resort.
function xbPlay(rule, url, start) {
  if (tbIsStream(url)) return {url: url, headers: {'Referer': rule.home}};
  var body = '', u = '';
  try {body = xbFetch(rule, url, start);} catch (e) {body = '';}
  if (body) {
    u = xbSniff(body, xbVal(rule.raw, '嗅探词')) || tbExtract(body);
    if (u) return {url: tbAbs(u.replace(/&amp;/g, '&'), rule.home), headers: {'User-Agent': rule.headers['User-Agent'] || TB_UA, Referer: rule.home}};
  }
  var px = tbParseChain(url, start, null, 0);
  if (px && (px.stream || tbIsStream(px.url))) return px;
  return null;
}
// XBPQ item -> stream result. txb (list item): fetch the (cached) detail, play its first episode
// on the chosen line. txe (album episode): play its url; lineId re-resolves the same episode
// index on another line (clamped when that line is shorter). Pages go through 嗅探词 sniffing,
// then the config's parse chain. Other lines' same-episode urls become backupUrls.
// extra -> its XBPQ site (or null). extra.site first; when it is lost (e.g. an item restored
// from history) the key embedded in the item id (txb:/txe:<key>:...) is the fallback.
function tbXbSite(ex, id, start) {
  var site = tbItemSite(ex, start);
  if (!site || !site.xb) {
    var ik = String(id || '').split(':')[1];
    if (ik) site = tbSiteOf(ik, '', start);
  }
  return (site && site.xb) ? site : null;
}
function tbXbSource(ex, id, lid, now) {
  var site = tbXbSite(ex, id, now), k;
  if (!site) throw new Error('该站点不是 XBPQ 规则站或已不在配置中：' + (ex.site || '?'));
  var rule = xbLoad(site, now);
  if (ex.kind === 'txb' && rule.direct && tbIsStream(ex.url)) { // 直接播放 site: no detail page
    var px0 = xbPlay(rule, ex.url, now);
    if (!px0) throw new Error('直连地址不可用：' + tbHost(ex.url));
    var res0 = {url: px0.url, kind: 'video', headers: {'User-Agent': TB_UA, Accept: '*/*'}, backupUrls: [], mime: tbMime(px0.url)};
    for (k in px0.headers) if (Object.prototype.hasOwnProperty.call(px0.headers, k)) res0.headers[k] = px0.headers[k];
    return res0;
  }
  var detUrl = tbTrim(ex.kind === 'txe' ? ex.det : ex.url);
  if (!detUrl) throw new Error('播放地址无效');
  var det = xbDetailCached(site, rule, detUrl, now), lines = det.lines;
  if (!lines.length) throw new Error('站点未返回分集（请检查规则的播放数组）：' + site.name);
  var s = Number(ex.s) || 0, e = Number(ex.e) || 0;
  if (lid) {var li = Number(lid); if (li >= 0 && li < lines.length) s = li;}
  if (s >= lines.length) s = 0;
  var ep;
  if (ex.kind === 'txb' && rule.direct && tbIsStream(ex.url)) ep = {name: '', url: ex.url}; // 直接播放 site
  else {
    if (e >= lines[s].eps.length) e = 0;
    ep = lines[s].eps[e];
  }
  var px = xbPlay(rule, ep.url, now);
  if (!px) throw new Error('无法从播放页提取到流地址：' + tbHost(ep.url) + '（嗅探与解析器均失败）');
  var res = {url: px.url, kind: 'video', headers: {'User-Agent': TB_UA, Accept: '*/*'}, backupUrls: []}, k, i;
  for (k in px.headers) if (Object.prototype.hasOwnProperty.call(px.headers, k)) res.headers[k] = px.headers[k];
  if (lines.length > 1) for (i = 0; i < lines.length; i++) {
    if (i === s) continue;
    if (lines[i].eps.length > e) res.backupUrls.push(lines[i].eps[e].url);
  }
  res.line = {id: String(s), label: lines[s].name};
  res.mime = tbMime(res.url);
  return res;
}
// ---- site data ---------------------------------------------------------------------------------------
// Class tree from ac=list (cached 6 h per site). cap = request timeout; failure -> [].
function tbClasses(site, start, cap) {
  var key = 'tbv:class:' + site.key, c = storage.get(key), d, cls;
  if (c && c.base === site.base && Array.isArray(c.cls) && Date.now() - (Number(c.ts) || 0) < TB_CLASS_TTL) return c.cls;
  if (!cap) return [];
  try {d = tbGet({ac: 'list', pg: 1, pagesize: 1}, start, site.base, cap);} catch (e) {return [];}
  cls = Array.isArray(d.class) ? d.class : [];
  if (cls.length) storage.set(key, {base: site.base, ts: Date.now(), cls: cls});
  return cls;
}
// Single vod detail (cached 30 min per site + id).
function tbDetail(vid, start, site) {
  var key = 'tbv:det:' + site.base + ':' + vid, c = storage.get(key), d;
  if (c && c.vod && Date.now() - (Number(c.ts) || 0) < TB_DET_TTL) return c.vod;
  d = tbGet({ac: 'detail', ids: vid}, start, site.base);
  if (!d.list.length) throw new Error('影片不存在：' + vid);
  storage.set(key, {ts: Date.now(), vod: d.list[0]});
  return d.list[0];
}
// ---- plugin ------------------------------------------------------------------------------------------
var plugin = {
  id: 'mm.video.tvbox', name: 'TVBox 影视', version: '1.2.1', author: 'MMPlayerEx',
  description: 'TVBox 盒子配置影视插件：读取 TVBox 配置 JSON（设置 configUrl，默认心魔 yw.json），使用其中两类站点——type=1 的 MacCMS（苹果CMS）站（纯 JSON 接口）和 csp_XBPQ 规则站（声明式文本规则，本地解释，不运行任何第三方代码；其他 type=3 站点依赖 Android spider jar，仍一律忽略，直播 / 豆瓣 / B 站等因此不可用）。播放地址不是直链时，自动依次尝试：XBPQ 规则的嗅探词提取 → 配置里的解析器（parses：JSON 解析接口 + 网页正则提取 + 302 直连；JS 驱动的解析页可能失败）。在线页“站点”下拉切换配置里的资源站，分类与搜索只作用于当前站；影片点开即播（自动选线路），多集影片从条目菜单「打开专辑」选集；播放器「线路」菜单列出本站其他播放源；「换源」在其他站按片名搜索；粘贴 m3u8 / mp4 直链或可解析的播放页直接播放。怪癖：部分采集站仅限国内网络访问；GBK / GB18030 / BIG5 页面由宿主自动转 UTF-8（老宿主不转换，会乱码）；各站片库与影片 ID 不同，同一影片在不同站是不同条目；无播放记录 / 续播；无清晰度选择；配置与规则缓存 6 小时（拉取失败时用旧缓存），详情缓存 30 分钟。',
  type: 'video',
  userVariables: [
    {key: 'configUrl', name: 'TVBox 配置地址', hint: 'TVBox 盒子配置的 JSON 地址（含 sites 数组；默认心魔 yw.json）。使用其中 type=1 的 MacCMS 站点与 csp_XBPQ 规则站（规则文件相对配置地址解析）；其他 type=3（spider jar / drpy）站点一律忽略'}
  ],
  // The host's source dropdown (getSources) picks the config site; its id arrives as the last
  // argument of getRecommendCategories / recommend / search. Categories: top-level types with
  // their children (two rows).
  getRecommendCategories: function (sourceId) {
    var start = Date.now(), site = tbSiteOf(sourceId ? String(sourceId) : '', '', start);
    if (site.xb) { // XBPQ: the rule's 分类 list (flat); no 分类 -> a single 首页
      var rule = xbLoad(site, start), xcats = [], xi;
      for (xi = 0; xi < rule.cats.length; xi++) xcats.push({id: 'x:' + rule.cats[xi].id, name: rule.cats[xi].name});
      if (!xcats.length) xcats.push({id: 'x:', name: '首页'});
      return xcats;
    }
    var cls = tbClasses(site, start, TB_TIMEOUT), cats = [], i, j, c, kids, tops = [];
    for (i = 0; i < cls.length; i++) {
      c = cls[i];
      if (c && c.type_id != null && (!c.type_pid || String(c.type_pid) === '0' || String(c.type_pid) === String(c.type_id))) tops.push(c);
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
  recommend: function (page, category, sourceId) {
    var start = Date.now(), p = Math.max(1, Number(page) || 1), c = String(category || ''), d, items = [], i, site = tbSiteOf(sourceId ? String(sourceId) : '', '', start);
    if (site.xb) { // XBPQ: 分类url template ({cateId}/{catePg}; other placeholders stay empty);
      var xrule = xbLoad(site, start), xurl = ''; // no 分类url (or the 首页 category) -> the home list
      if (p === 1) {
        var xcu = xbVal(xrule.raw, '分类url');
        if (xcu && c.indexOf('x:') === 0 && c.slice(2) !== '') xurl = tbAbs(xbTpl(xcu, {cateId: c.slice(2), catePg: p}), xrule.home);
        else xurl = xrule.home;
      }
      if (!xurl) return {items: [], hasMore: false}; // page > 1 without a 分类url: nothing more
      items = xbList(xrule, xbFetch(xrule, xurl, start), false, site);
      return {items: items, hasMore: items.length > 0};
    }
    var params = {ac: 'detail', pg: p, pagesize: TB_PAGE};
    if (c.indexOf('t:') === 0 && c.slice(2) !== '0') params.t = c.slice(2);
    d = tbGet(params, start, site.base);
    for (i = 0; i < d.list.length; i++) items.push(tbVodItem(d.list[i], site));
    return {items: items, hasMore: p < Number(d.pagecount || 1)};
  },
  // The config's sites as host-visible sources (spec v3 getSources): type 1 MacCMS + csp_XBPQ
  // rule sites, in config order. The host's 换源 searches each of them by name.
  // Load failure -> [] (the error surfaces on the next call).
  getSources: function () {
    var cfg, all, i, out = [];
    try {cfg = tbFetchCfg(Date.now(), TB_TIMEOUT);} catch (e) {console.warn('TVBox 配置加载失败：' + tbErr(e)); return [];}
    all = (cfg.sites || []).concat(cfg.xb || []).sort(function (a, b) {return (a.ix || 0) - (b.ix || 0);});
    for (i = 0; i < all.length; i++) out.push({id: all[i].key, label: all[i].name});
    return out;
  },
  search: function (keyword, page, type, sourceId) {
    var start = Date.now(), p = Math.max(1, Number(page) || 1), wd = tbTrim(keyword), site = tbSiteOf(sourceId ? String(sourceId) : '', '', start);
    if (!wd) throw new Error('请输入搜索关键词');
    if (site.searchable === false) throw new Error('该站点未开启搜索（TVBox searchable=0）：' + site.name);
    if (site.xb) { // XBPQ: 搜索url template ({wd}/{searchWord}/{pg}); 搜索* rules override the list ones
      var xrule = xbLoad(site, start);
      var xsu = xbVal(xrule.raw, '搜索url') || '/index.php/vod/search.html?wd={wd}&page={pg}';
      var xurl = tbAbs(xbTpl(xsu, {wd: encodeURIComponent(wd), searchWord: encodeURIComponent(wd), pg: p, catePg: p}), xrule.home);
      var xitems = xbList(xrule, xbFetch(xrule, xurl, start), true, site);
      return {items: xitems, hasMore: xitems.length > 0};
    }
    var d = tbGet({ac: 'detail', wd: wd, pg: p, pagesize: TB_PAGE}, start, site.base), items = [], i;
    for (i = 0; i < d.list.length; i++) items.push(tbVodItem(d.list[i], site));
    return {items: items, hasMore: p < Number(d.pagecount || 1)};
  },
  // Direct stream links (m3u8 / ts / flv / mp4) play as-is; other http pages go through the
  // config's parse chain (v1.1). Id / page links without a usable parse belong to mm.video.cms
  // or the host's search -- they throw here so the host can fall back.
  resolveUrl: function (text) {
    var value = tbTrim(text);
    if (!value) throw new Error('请粘贴链接');
    if (/^https?:\/\//i.test(value)) {
      if (!tbIsStream(value)) {
        if (!tbCfgParses(Date.now()).length) throw new Error('无法识别的链接：' + value);
        var px = tbParseChain(value, Date.now(), null, 0);
        if (px && (px.stream || tbIsStream(px.url))) {
          return {kind: 'song', song: {id: px.url, title: tbHost(value), artist: '解析流', artwork: '', duration: 0, extra: {kind: 'tvb-url', url: px.url, hdr: px.headers}}};
        }
        throw new Error('无法解析该页面（配置无可用解析结果）：' + value);
      }
      var seg = value.split(/[?#]/)[0].split('/').pop() || '';
      var title = seg;
      try {title = decodeURIComponent(seg);} catch (e) { /* keep raw */ }
      title = title.replace(/\.[A-Za-z0-9]+$/, '') || '播放地址';
      return {kind: 'song', song: {id: value, title: title, artist: '直连流', artwork: '', duration: 0, extra: {kind: 'tvb-url', url: value}}};
    }
    throw new Error('无法识别的链接：' + value);
  },
  getAlbumInfo: function (album, page) {
    var start = Date.now(), p = Math.max(1, Number(page) || 1);
    var id = String((album && album.id) || ''), pid = tbParseId(id);
    if (id.indexOf('txa:') === 0) { // XBPQ album: the detail page's 线路数组 / 播放数组 (parsed
      var xp = id.split(':'), xkey = xp[1] || ''; // by hand: tbParseId would misread numeric keys)
      var xs = tbSiteOf(xkey, album && album.extra && album.extra.base, start);
      if (!xs || !xs.xb) throw new Error('专辑所属站点不是 XBPQ 规则站：' + xkey);
      var xrule = xbLoad(xs, start), xdetUrl = tbTrim((album && album.extra && album.extra.url) || '');
      if (!xdetUrl) throw new Error('专辑无效');
      var xdet = xbDetailCached(xs, xrule, xdetUrl, start), xlines = xdet.lines;
      if (!xlines.length) throw new Error('站点未返回分集（请检查规则的播放数组）：' + xs.name);
      var xsrc = album.extra && album.extra.s != null ? Number(album.extra.s) : -1;
      if (xsrc < 0 || xsrc >= xlines.length) xsrc = tbPrefSrc(xlines);
      var xep = xlines[xsrc], xtitle = xdet.name || tbTrim((album && album.title) || ''), xpic = xdet.pic || tbTrim((album && album.artwork) || '');
      var xitems = [], xj, xlo = (p - 1) * 40, xhi = Math.min(xep.eps.length, p * 40);
      for (xj = xlo; xj < xhi; xj++) {
        xitems.push({id: 'txe:' + xs.key + ':' + xsrc + ':' + xj + ':' + tbHash(xep.eps[xj].url), title: tbTrim(xep.eps[xj].name) || ('第' + (xj + 1) + '集'),
          artist: xep.name, artwork: xpic, duration: 0, query: xtitle,
          extra: tbExtra(xs, {kind: 'txe', url: xep.eps[xj].url, det: xdetUrl, s: xsrc, e: xj, title: xtitle})});
      }
      return {album: {id: id, title: xtitle + ' · ' + xep.name, artist: '', artwork: xpic, count: xep.eps.length, description: xdet.desc || '',
        extra: tbExtra(xs, {kind: 'txa', url: xdetUrl, s: xsrc})}, items: xitems, hasMore: p * 40 < xep.eps.length};
    }
    if (pid.kind !== 'tba' || !pid.rest[0]) throw new Error('专辑无效');
    var site = tbSiteOf(pid.key, album && album.extra && album.extra.base, start), vid = pid.rest[0], s = pid.rest[1] != null ? Number(pid.rest[1]) : -1;
    var vod = tbDetail(vid, start, site), eps = tbEps(vod);
    var pic = tbPic(vod.vod_pic, site.base), title = tbTrim(vod.vod_name) || ('影片 ' + vid);
    if (!eps.length) throw new Error('影片没有播放地址');
    // The album lists the preferred line's episodes only; other lines are getLines entries
    // (spec v3). A trailing source index still resolves an explicit line for ids saved by older versions.
    if (s < 0 || s >= eps.length) s = tbPrefSrc(eps);
    var src = eps[s], items = [], j, lo = (p - 1) * 40, hi = Math.min(src.eps.length, p * 40);
    for (j = lo; j < hi; j++) items.push(tbEpItem(site, vid, pic, s, j, src.eps[j], src.name, title));
    var meta = {id: id, title: pid.rest[1] == null ? title : (title + ' · ' + src.name), artist: tbTrim(vod.vod_remarks) || '', artwork: pic, count: src.eps.length, description: tbTrim(vod.vod_blurb) || '', extra: tbExtra(site, {kind: 'tvb', vid: vid, s: s})};
    return {album: meta, items: items, hasMore: p * 40 < src.eps.length};
  },
  // Spec v3 lines: this site's play sources carrying the current episode (preferred first; id = source index).
  // Other sites are NOT lines: the host's 换源 searches them by name through getSources + search(…, sourceId).
  getLines: function (item) {
    var ex = (item && item.extra) || {}, e = Number(ex.e) || 0;
    if (ex.kind === 'txb' || ex.kind === 'txe') { // XBPQ: the detail page's 线路数组
      var xs = tbXbSite(ex, (item && item.id) || '');
      if (!xs) return [];
      var xdet = xbDetailCached(xs, xbLoad(xs, Date.now()), tbTrim(ex.kind === 'txe' ? ex.det : ex.url), Date.now()), xout = [], xi, xp = tbPrefSrc(xdet.lines);
      for (xi = 0; xi < xdet.lines.length; xi++) if (xi === xp) xout.push({id: String(xi), label: xdet.lines[xi].name});
      for (xi = 0; xi < xdet.lines.length; xi++) if (xi !== xp) xout.push({id: String(xi), label: xdet.lines[xi].name});
      return xout;
    }
    if (!ex.vid) return [];
    var site = tbItemSite(ex), eps = tbEps(tbDetail(String(ex.vid), Date.now(), site)), out = [], i, pref = tbPrefSrc(eps);
    for (i = 0; i < eps.length; i++) if (eps[i].eps.length > e && i === pref) out.push({id: String(i), label: eps[i].name});
    for (i = 0; i < eps.length; i++) if (eps[i].eps.length > e && i !== pref) out.push({id: String(i), label: eps[i].name});
    return out;
  },
  getMediaSource: function (item, qualityId, lineId) {
    var ex = (item && item.extra) || {}, url = tbTrim(ex.url), eps = null, i, s = ex.s || 0, e = ex.e || 0, line = null;
    var lid = lineId == null ? '' : String(lineId), site, now = Date.now();
    if (ex.kind === 'txb' || ex.kind === 'txe') return tbXbSource(ex, (item && item.id) || '', lid, now); // XBPQ rule site
    if (ex.vid) { // vod / episode item: detail is cached, so backups from other play sources are free
      site = tbItemSite(ex, now);
      {
        eps = tbEps(tbDetail(ex.vid, now, site));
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
    var px = null, k;
    if (!tbIsStream(url)) { // page / jx link: run the config's parse chain (parses)
      px = tbParseChain(url, now, site ? site.flags : null, 0);
      if (px) url = px.url;
      else if (tbCfgParses(now).length) throw new Error('播放地址需要解析，配置的解析器全部失败：' + tbHost(url));
      else console.warn('播放地址不是直链，配置也没有解析器，直接交给播放器：' + tbHost(url)); // pass through (extension-less streams exist)
    }
    var res = {url: url, kind: 'video', headers: {'User-Agent': TB_UA, Accept: '*/*'}, backupUrls: []};
    if (px) for (k in px.headers) if (Object.prototype.hasOwnProperty.call(px.headers, k)) res.headers[k] = px.headers[k];
    var eh = ex.hdr; // pasted + parsed link (resolveUrl) keeps its parser headers
    if (eh) for (k in eh) if (Object.prototype.hasOwnProperty.call(eh, k)) res.headers[k] = eh[k];
    if (line) res.line = line;
    if (eps && eps.length > 1) { // other play sources at the same episode: help old hosts without lines
      for (i = 0; i < eps.length; i++) {
        if (i === s) continue;
        if (eps[i].eps.length > e) res.backupUrls.push(eps[i].eps[e].url);
      }
    }
    res.mime = tbMime(url);
    return res;
  }
};