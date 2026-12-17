// MMPlayerEx video plugin: YouTube videos via public Invidious instances (anonymous, no key/cookie).
// Instance failover and call budget follow music-invidious.js; DASH picture + audio stream picking follows video-bilibili.js.
// Uses third-party public APIs that are unstable and may stop working at any time.
// Use at your own responsibility; see plugins/README.md.
var IV_INSTANCES = ['https://yt.chocolatemoo53.com', 'https://iv.catgirl.cloud', 'https://invidious.f5.si', 'https://invidious.materialio.us'];
var IV_PIPED = 'https://api.piped.private.coffee';
var IV_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var IV_BUDGET = 14000; // total per-call budget; the host aborts a call at 15 s wall clock
var IV_TIMEOUT = 8500; // per-request cap (host allows up to 12000; instances answer in ~7-9 s)
// Known muxed (audio+video) itags, used only when no video-only stream exists. Same list as music-invidious.js.
var IV_MUXED = {'17':1,'18':1,'21':1,'22':1,'34':1,'35':1,'37':1,'38':1,'59':1,'78':1,'82':1,'83':1,'84':1,'85':1,'90':1,'91':1,'92':1,'93':1,'94':1,'95':1,'96':1,'132':1,'151':1,'340':1,'341':1,'342':1};
// Audio-only itag preference: opus webm (~160k) first, then m4a; unknown itags rank by bitrate.
var IV_AUDIO_RANK = {'251':6,'250':5,'249':4,'140':3,'234':2,'139':1};
// Video-only itag -> height. Instances often omit width/height/quality, so this table drives the quality tiers.
var IV_VQ = {'160':144,'394':144,'278':144,'133':240,'395':240,'242':240,'134':360,'396':360,'243':360,'135':480,'397':480,'244':480,'245':480,'246':480,'212':480,'136':720,'398':720,'247':720,'298':720,'302':720,'137':1080,'399':1080,'248':1080,'299':1080,'303':1080,'264':1440,'400':1440,'271':1440,'308':1440,'138':2160,'401':2160,'272':2160,'313':2160,'315':2160,'266':2160};
// 60 fps video-only itags (label suffix) for responses that carry no fps field.
var IV_60FPS = {'298':1,'299':1,'302':1,'303':1,'308':1,'315':1};
function ivHeaders() {return {'User-Agent':IV_UA,Accept:'application/json'};}
function ivHost(base) {return String(base).replace(/^https?:\/\//,'');}
function ivErr(e) {return String((e&&e.message)||e);}
function ivAbs(base, url) {var u = String(url||''); return u.charAt(0) === '/' ? base + u : u;}
// userVariables.mirrors: extra instance base URLs (one per line), tried BEFORE the built-ins.
// Health memory ("iv.down" / "iv.best") keeps indices into this combined list; after editing
// mirrors a stale index only reorders one retry, the next success re-marks it.
function ivMirrors() {
  var lines = String(env.get('mirrors') || '').split(/\r?\n/), out = [], i, u;
  for (i = 0; i < lines.length; i++) {
    u = lines[i].replace(/^\s+|\s+$/g, '').replace(/\/+$/, '');
    if (/^https?:\/\//i.test(u) && out.indexOf(u) < 0) out.push(u);
  }
  return out;
}
function ivInstances() {
  var out = ivMirrors(), i;
  for (i = 0; i < IV_INSTANCES.length; i++) if (out.indexOf(IV_INSTANCES[i]) < 0) out.push(IV_INSTANCES[i]);
  return out;
}
// Instance health memory ("iv.down"): index -> last failure time. Failed instances sink behind
// healthy ones in the rotation; marks expire after IV_DOWN_TTL so sick instances get retried.
// Without this, two sick instances in front of the order can eat the whole call budget.
var IV_DOWN_TTL = 600000; // 10 minutes
function ivMarkDown(idx) {
  var down = storage.get('iv.down') || {};
  down[idx] = Date.now();
  storage.set('iv.down', down);
}
function ivSavedBest() {
  var raw = storage.get('iv.best');
  return (typeof raw === 'number' && raw >= 0 && raw < ivInstances().length) ? raw : -1;
}
function ivOrder() {
  var now = Date.now(), down = storage.get('iv.down') || {}, saved = ivSavedBest(), at;
  var list = [], i, inst = ivInstances();
  for (i = 0; i < inst.length; i++) {
    at = Number(down[i]) || 0;
    if (now - at > IV_DOWN_TTL) at = 0; // expired mark: treat as never failed
    list.push({idx: i, at: at});
  }
  list.sort(function (a, b) {return a.at - b.at;}); // healthy and oldest-failed first
  var order = [];
  for (i = 0; i < list.length; i++) {
    if (list[i].idx === saved && !list[i].at) {order.push(saved); break;} // healthy saved best goes first
  }
  for (i = 0; i < list.length; i++) if (order.indexOf(list[i].idx) < 0) order.push(list[i].idx);
  return order;
}
// GET an Invidious API path, trying instances in order (last healthy one first).
// Optional "ok" predicate: a 200 response can still be degraded (some instances return metadata
// without formats); false = this instance failed, try the next one.
// Returns {value, base}; throws a combined error when every instance fails or the budget runs out.
function ivGet(path, start, ok) {
  var order = ivOrder(), inst = ivInstances(), i;
  var errors = [];
  for (i = 0; i < order.length; i++) {
    var idx = order[i], base = inst[idx];
    var left = IV_BUDGET - (Date.now() - start) - 400;
    if (left < 2000) break; // not enough room for another request; report what we have
    var value;
    try {
      var r = http.get(base + path, ivHeaders(), {timeoutMs:Math.min(IV_TIMEOUT, left)});
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      try {value = JSON.parse(r.body);} catch (e) {throw new Error('非 JSON 响应');}
      if (value && typeof value === 'object' && !Array.isArray(value) && value.error) throw new Error(String(value.error).slice(0,100));
      if (ok && !ok(value)) throw new Error('响应缺少可用流');
    } catch (e) {
      errors.push(ivHost(base) + ': ' + ivErr(e));
      ivMarkDown(idx);
      continue; // fast failures (4xx/5xx/JSON error) advance immediately; timeouts consume the budget
    }
    var down = storage.get('iv.down') || {};
    if (down[idx]) {delete down[idx]; storage.set('iv.down', down);}
    if (idx !== ivSavedBest()) storage.set('iv.best', idx);
    return {value:value, base:base};
  }
  throw new Error('Invidious 接口不可用：' + (errors.join('；') || '预算不足'));
}
// ---- item / album mapping ----------------------------------------------------------------------
function ivVideoItem(video, base, albumTitle) {
  var thumbs = video.videoThumbnails || [], art = '', i;
  for (i = 0; i < thumbs.length; i++) if (String(thumbs[i].quality || '').indexOf('maxres') === 0) {art = thumbs[i].url || ''; break;}
  if (!art && thumbs.length) art = thumbs[thumbs.length - 1].url || '';
  return {id:String(video.videoId), title:String(video.title||'').trim()||String(video.videoId),
    artist:String(video.author||'').trim()||'未知频道', album:albumTitle||'', artwork:ivAbs(base, art),
    duration:(Number(video.lengthSeconds)||0)*1000, live:!!video.liveNow,
    extra:{kind:'invidious', views:Number(video.viewCount)||0}};
}
function ivAlbumFromSearch(v, base) {
  return {id:'playlist:'+v.playlistId, title:String(v.title||'').trim()||String(v.playlistId),
    artist:String(v.author||'').trim()||'', artwork:ivAbs(base, v.playlistThumbnail),
    count:Number(v.videoCount)||0, extra:{kind:'playlist', playlistId:String(v.playlistId)}};
}
function ivAlbumFromData(pd, base) {
  return {id:'playlist:'+pd.playlistId, title:String(pd.title||'').trim()||String(pd.playlistId),
    artist:String(pd.author||'').trim()||'', artwork:ivAbs(base, pd.playlistThumbnail),
    count:Number(pd.videoCount)||0, description:String(pd.description||'').slice(0,500),
    extra:{kind:'playlist', playlistId:String(pd.playlistId)}};
}
// ---- stream picking ----------------------------------------------------------------------------
function ivIsVideo(f) {return !!(f && f.url && /^video\//.test(String(f.type||'')));}
function ivIsAudio(f) {return !!(f && f.url && /^audio\//.test(String(f.type||'')));}
// Validation for /api/v1/videos/{id}: true when the response carries anything getMediaSource could
// play (tier-able video-only stream, muxed stream, or an HLS manifest). Degraded 200s (metadata
// without formats) fail this and rotate to the next instance.
function ivHasStreams(v) {
  if (!v || typeof v !== 'object') return false;
  if (typeof v.hlsUrl === 'string' && v.hlsUrl) return true;
  var lists = [v.adaptiveFormats||[], v.formats||[]], i, j, f;
  for (i = 0; i < 2; i++) for (j = 0; j < lists[i].length; j++) {
    f = lists[i][j];
    if (f && f.url && ((ivIsVideo(f) && ivHeight(f) > 0) || IV_MUXED[String(f.itag)])) return true;
  }
  return false;
}
function ivHasPlaylistVideos(v) {return !!(v && v.playlistId && Array.isArray(v.videos));}
// ---- response cache -------------------------------------------------------------------------------
// videos/{id} and playlists/{id} responses are large (100-300 KB) and instances throttle repeat
// fetches; the host calls getQualities, getMediaSource and album pages separately, so cache the
// validated responses per id. Google stream URLs stay valid for hours; 45 min is safe.
var IV_CACHE_TTL = 2700000;
var IV_CACHE_MAX = 3;
function ivCacheGet(key) {
  var c = storage.get('iv.cache') || {}, e = c[key];
  if (e && e.data && Date.now() - (Number(e.ts)||0) < IV_CACHE_TTL) return e.data;
  return null;
}
function ivCacheSet(key, data) {
  var c = storage.get('iv.cache') || {}, keys = [], k;
  for (k in c) if (Object.prototype.hasOwnProperty.call(c, k)) keys.push(k);
  keys.sort(function (a, b) {return (Number(c[a] && c[a].ts)||0) - (Number(c[b] && c[b].ts)||0);});
  while (keys.length >= IV_CACHE_MAX) delete c[keys.shift()];
  c[key] = {ts: Date.now(), data: data};
  storage.set('iv.cache', c);
}
// Keep only the fields the plugin reads; drops description/recommendedVideos/storyboards bulk.
// "base" rides along so cached items keep absolute artwork URLs.
function ivSlimVideo(d, base) {
  return {base: base, videoId: d.videoId, title: d.title, author: d.author, lengthSeconds: d.lengthSeconds,
    liveNow: d.liveNow, viewCount: d.viewCount, published: d.published, videoThumbnails: d.videoThumbnails,
    adaptiveFormats: d.adaptiveFormats, formats: d.formats, hlsUrl: d.hlsUrl};
}
function ivSlimPlaylist(pd, base) {
  return {base: base, playlistId: pd.playlistId, title: pd.title, author: pd.author, videoCount: pd.videoCount,
    description: String(pd.description || '').slice(0, 2000), playlistThumbnail: pd.playlistThumbnail,
    updated: pd.updated, videos: pd.videos};
}
// Codec preference inside one resolution: AVC first (every mpv build decodes it), then VP9, HEVC, AV1.
function ivCodecRank(type) {
  var t = String(type||'');
  if (t.indexOf('avc1') >= 0) return 5;
  if (/vp0?9/.test(t)) return 4;
  if (t.indexOf('hev1') >= 0 || t.indexOf('hvc1') >= 0) return 3;
  if (t.indexOf('av01') >= 0) return 2;
  return 1;
}
function ivHeight(f) {return Number(f.height) > 0 ? Number(f.height) : (IV_VQ[String(f.itag)]||0);}
function ivIs60(f) {return Number(f.fps) >= 50 || !!IV_60FPS[String(f.itag)];}
// Group video-only formats into quality tiers (one per resolution / frame rate), best codec first inside a tier.
// Tier ids are plain heights ('1080', '1080-60'); the host passes the chosen id back to getMediaSource.
function ivTiers(list) {
  var byKey = {}, i, f, h, key;
  for (i = 0; i < list.length; i += 1) {
    f = list[i];
    if (!ivIsVideo(f)) continue;
    h = ivHeight(f);
    if (!h) continue; // unknown itag without height: not tier-able
    key = h + (ivIs60(f) ? '@60' : '');
    if (!byKey[key]) byKey[key] = {id:String(h)+(ivIs60(f)?'-60':''), height:h, sixty:ivIs60(f), label:h+'P'+(ivIs60(f)?'60':''), formats:[]};
    byKey[key].formats.push(f);
  }
  var out = [];
  for (key in byKey) {
    if (!Object.prototype.hasOwnProperty.call(byKey, key)) continue;
    var tier = byKey[key];
    tier.formats.sort(function (a, b) {return ivCodecRank(b.type) - ivCodecRank(a.type) || (Number(b.bitrate)||0) - (Number(a.bitrate)||0);});
    out.push(tier);
  }
  out.sort(function (a, b) {return b.height - a.height || (b.sixty?1:0) - (a.sixty?1:0);});
  return out;
}
// Spec: qualityId null/missing = best; passed but unknown = nearest tier not higher; none = best.
function ivPickTier(tiers, qualityId) {
  if (!tiers.length) return null;
  var want = String(qualityId||'').replace(/^itag:/,''), i;
  if (want) {
    for (i = 0; i < tiers.length; i++) if (tiers[i].id === want) return tiers[i];
    var w = Number(want);
    if (w > 0) {
      for (i = 0; i < tiers.length; i++) if (tiers[i].height <= w) return tiers[i]; // tiers sorted desc
      return tiers[0];
    }
  }
  return tiers[0];
}
function ivPickAudio(list) {
  var audio = list.filter(ivIsAudio);
  if (!audio.length) return null;
  audio.sort(function (a, b) {return (IV_AUDIO_RANK[String(b.itag)]||0) - (IV_AUDIO_RANK[String(a.itag)]||0) || (Number(b.bitrate)||0) - (Number(a.bitrate)||0);});
  return audio[0];
}
function ivPickMuxed(data) {
  var muxed = (data.formats||[]).concat(data.adaptiveFormats||[]).filter(function (f) {return f && f.url && IV_MUXED[String(f.itag)];});
  if (!muxed.length) return null;
  muxed.sort(function (a, b) {return (Number(b.bitrate)||0) - (Number(a.bitrate)||0);});
  return muxed[0];
}
// ---- Piped fallback ----------------------------------------------------------------------------
function ivPipedHeight(f) {var m = String(f.quality||'').match(/^(\d+)/); return m ? Number(m[1]) : 0;}
// Only reached when an Invidious instance failed fast enough to leave budget.
function ivPipedVideo(id, start) {
  var left = IV_BUDGET - (Date.now() - start) - 400;
  if (left < 3000) throw new Error('预算不足，跳过 Piped');
  var r = http.get(IV_PIPED + '/streams/' + encodeURIComponent(id), ivHeaders(), {timeoutMs:Math.min(IV_TIMEOUT, left)});
  if (r.status !== 200) throw new Error('Piped HTTP ' + r.status);
  var data = JSON.parse(r.body);
  var vo = (data.videoOnlyStreams||[]).filter(function (f) {return f && f.url;});
  var ao = (data.audioStreams||[]).filter(function (f) {return f && f.url;});
  if (vo.length) {
    vo.sort(function (a, b) {return ivPipedHeight(b) - ivPipedHeight(a) || (Number(b.bitrate)||0) - (Number(a.bitrate)||0);});
    ao.sort(function (a, b) {return (Number(b.bitrate)||0) - (Number(a.bitrate)||0);});
    var v = vo[0], a = ao[0] || null;
    return {kind:'video', url:v.url, audioUrl:a ? a.url : undefined, headers:ivHeaders(),
      quality:{id:'piped', label:(ivPipedHeight(v)||'?')+'P Piped'},
      mime:String(v.mimeType||'').indexOf('webm') >= 0 ? 'video/webm' : 'video/mp4', backupUrls:[]};
  }
  var vs = (data.videoStreams||data.streams||[]).filter(function (f) {return f && f.url;});
  if (vs.length) {
    vs.sort(function (a, b) {return (Number(b.bitrate)||0) - (Number(a.bitrate)||0);});
    return {kind:'video', url:vs[0].url, headers:ivHeaders(), quality:{id:'piped', label:'Piped'}, mime:'video/mp4', backupUrls:[]};
  }
  throw new Error('Piped 未返回视频流');
}
var plugin = {
  id:'mm.video.invidious', name:'Invidious 视频', version:'1.1.0', author:'MMPlayerEx（实例故障切换沿用 music-invidious，DASH 取流参照 video-bilibili）',
  description:'YouTube 视频源：经 Invidious 公共实例获取热门 / 流行 / 关键词搜索；粘贴视频链接（youtube.com / youtu.be / shorts / embed / 11 位 ID）或播放列表链接直接打开；搜索支持播放列表。播放取 DASH 画面流 + 音频流（宿主以外挂音轨合成），同分辨率优先 AVC，无分离流时退回混合流，Piped 接口兜底。无 Cookie；4 个实例硬编码，userVariables.mirrors 可每行追加自定义实例地址（按顺序在内置实例之前尝试）；失效自动换、病实例下沉记忆，视频/播放列表大响应缓存 45 分钟（翻页与切画质不重复请求）。怪癖：实例为第三方公开接口，可能随时 403 / 超时，换个搜索结果通常可解；搜索过滤直播；无字幕；极大的播放列表（响应超 3 MB）可能打不开。',
  type:'video',
  userVariables:[{key:'mirrors', name:'自定义实例', hint:'每行一个 Invidious 实例地址（如 https://inv.nadeko.net），按顺序在内置实例之前尝试；留空只用内置实例', multiline:true}],
  getRecommendCategories:function () {return [{id:'trending', name:'热门'}, {id:'popular', name:'流行'}];},
  recommend:function (page, category) {
    var start = Date.now(), p = Math.max(1, Number(page)||1);
    var res = ivGet(category === 'popular' ? '/api/v1/popular' : '/api/v1/trending', start);
    if (!Array.isArray(res.value)) throw new Error('Invidious 推荐返回格式异常');
    var list = res.value.filter(function (v) {return v && v.videoId;}).map(function (v) {return ivVideoItem(v, res.base);});
    return {items:list.slice((p-1)*20, p*20), hasMore:p*20 < list.length};
  },
  search:function (keyword, page, type) {
    var start = Date.now(), p = Math.max(1, Number(page)||1);
    var res = ivGet('/api/v1/search?q=' + encodeURIComponent(String(keyword||'')) + '&type=' + (type === 'album' ? 'playlist' : 'video') + '&limit=20&page=' + p, start);
    if (!Array.isArray(res.value)) throw new Error('Invidious 搜索返回格式异常');
    if (type === 'album') {
      var albums = res.value.filter(function (v) {return v && v.playlistId;}).map(function (v) {return ivAlbumFromSearch(v, res.base);});
      return {items:[], albums:albums, hasMore:albums.length >= 20};
    }
    var items = res.value.filter(function (v) {return v && v.videoId && !v.liveNow;}).map(function (v) {return ivVideoItem(v, res.base);});
    return {items:items, hasMore:items.length >= 20};
  },
  resolveUrl:function (text) {
    var value = String(text||'').trim(), m;
    if ((m = value.match(/[?&]v=([A-Za-z0-9_-]{11})/)) || (m = value.match(/youtu\.be\/([A-Za-z0-9_-]{11})/)) ||
        (m = value.match(/\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})/)) || (m = value.match(/^([A-Za-z0-9_-]{11})$/))) {
      var key = 'v:' + m[1], data = ivCacheGet(key);
      if (!data) {
        var res = ivGet('/api/v1/videos/' + encodeURIComponent(m[1]), Date.now(), ivHasStreams);
        data = ivSlimVideo(res.value, res.base);
        ivCacheSet(key, data);
      }
      return {kind:'song', song:ivVideoItem(data, data.base)};
    }
    if ((m = value.match(/[?&]list=([A-Za-z0-9_-]+)/)) || (m = value.match(/\/playlist\/([A-Za-z0-9_-]+)/)) ||
        (m = value.match(/^(?:PL|FL|RD|OL)[A-Za-z0-9_-]{4,}$/))) {
      var pkey = 'p:' + m[1], pdata = ivCacheGet(pkey);
      if (!pdata) {
        var pres = ivGet('/api/v1/playlists/' + encodeURIComponent(m[1]), Date.now(), ivHasPlaylistVideos);
        pdata = ivSlimPlaylist(pres.value, pres.base);
        ivCacheSet(pkey, pdata);
      }
      return {kind:'album', album:ivAlbumFromData(pdata, pdata.base)};
    }
    throw new Error('请粘贴 YouTube / Invidious 视频链接、播放列表链接，或 11 位视频 ID');
  },
  getAlbumInfo:function (album, page) {
    var pid = String((album && album.extra && album.extra.playlistId) || String((album && album.id) || '').replace(/^playlist:/,''));
    if (!/^[A-Za-z0-9_-]+$/.test(pid)) throw new Error('播放列表 ID 无效');
    var p = Math.max(1, Number(page)||1);
    var pkey = 'p:' + pid, pd = ivCacheGet(pkey);
    if (!pd) {
      var res = ivGet('/api/v1/playlists/' + encodeURIComponent(pid), Date.now(), ivHasPlaylistVideos);
      pd = ivSlimPlaylist(res.value, res.base);
      ivCacheSet(pkey, pd);
    }
    if (!pd.playlistId) throw new Error('播放列表不可用');
    var updated = ivAlbumFromData(pd, pd.base);
    var videos = (pd.videos||[]).filter(function (v) {return v && v.videoId;});
    var items = videos.slice((p-1)*30, p*30).map(function (v) {return ivVideoItem(v, pd.base, updated.title);});
    return {album:updated, items:items, hasMore:p*30 < videos.length};
  },
  getQualities:function (item) {
    var id = String((item && (item.id || (item.extra && item.extra.videoId))) || '');
    if (!/^[A-Za-z0-9_-]{6,}$/.test(id)) throw new Error('视频 ID 无效');
    var key = 'v:' + id, data = ivCacheGet(key);
    if (!data) {
      var res = ivGet('/api/v1/videos/' + encodeURIComponent(id), Date.now(), ivHasStreams);
      data = ivSlimVideo(res.value, res.base);
      ivCacheSet(key, data);
    }
    var tiers = ivTiers(data.adaptiveFormats||[]);
    if (tiers.length) return tiers.map(function (t) {return {id:t.id, label:t.label};});
    return [{id:'default', label:'默认清晰度'}];
  },
  getMediaSource:function (item, qualityId) {
    var start = Date.now();
    var id = String((item && (item.id || (item.extra && item.extra.videoId))) || '');
    if (!/^[A-Za-z0-9_-]{6,}$/.test(id)) throw new Error('视频 ID 无效');
    var key = 'v:' + id, data = ivCacheGet(key), errors = [];
    if (!data) {
      try {
        var res = ivGet('/api/v1/videos/' + encodeURIComponent(id), start, ivHasStreams);
        data = ivSlimVideo(res.value, res.base);
      } catch (e) {errors.push(ivErr(e));}
    }
    if (!data) {
      try {return ivPipedVideo(id, start);}
      catch (e2) {errors.push(ivErr(e2)); throw new Error('Invidious 无法播放：' + errors.join('；'));}
    }
    ivCacheSet(key, data);
    var adaptive = data.adaptiveFormats||[];
    var tier = ivPickTier(ivTiers(adaptive), qualityId);
    if (tier) {
      var v = tier.formats[0], a = ivPickAudio(adaptive); // picture + audio played as an external track next to it
      return {kind:'video', url:v.url, audioUrl:a ? a.url : undefined, headers:ivHeaders(),
        quality:{id:tier.id, label:tier.label}, mime:String(v.type||'').indexOf('webm') >= 0 ? 'video/webm' : 'video/mp4', backupUrls:[]};
    }
    var m = ivPickMuxed(data);
    if (m) return {kind:'video', url:m.url, headers:ivHeaders(), quality:{id:'default', label:'混合流'}, mime:'video/mp4', backupUrls:[]};
    if (typeof data.hlsUrl === 'string' && data.hlsUrl) return {kind:'video', url:data.hlsUrl, headers:ivHeaders(), quality:{id:'default', label:'HLS'}, mime:'application/x-mpegURL', backupUrls:[]};
    try {return ivPipedVideo(id, start);} catch (e3) {}
    throw new Error('该视频没有可播放的视频流；可能地区受限、需要登录或已失效');
  }
};