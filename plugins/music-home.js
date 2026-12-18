// 音乐首页 Hub（spec §12，type:'hub'）：把 mm.music.hub（四平台）/ mm.music.bilibili / mm.music.radio-cn 聚合成一个首页，
// 搜索框做跨源聚合搜索（平台聚合 + B 站音乐 + 电台）。经 hub 桥接（plugins.list / plugins.call，仅 1 跳、不过 env/storage）调用常规插件。
// 依赖的插件缺失 / 未启用时自动跳过对应分区或来源，不让整个首页失败。
var plugin = {
  id: 'mm.music.home', name: '音乐首页', version: '1.0.0', author: 'MMPlayerEx',
  description: '音乐首页 Hub：聚合歌单推荐（网易云）、B 站音乐、电台为首页分区；搜索框跨源聚合搜索（网易云 / 酷我 / 酷狗 / QQ 四平台 + B 站音乐 + 电台），结果标注来源插件、点击即播。需要安装并启用以下插件（缺哪个自动少哪块）：mm.music.hub、mm.music.bilibili、mm.music.radio-cn。怪癖：全部为第三方非官方接口，可能随时失效；首页与聚合搜索共用 15 秒预算，超时的分区 / 来源自动跳过；各平台的登录 Cookie 在对应插件的设置里填写（hub 不读取、也不传递）。',
  type: 'hub',

  getHome: function () {
    var start = Date.now(), secs = [], errs = [], i, r, it, list;
    // 1. 歌单推荐（音乐聚合 hub 的网易云推荐歌单 / 排行榜；条目是歌单 → 点开即歌单详情）
    if (elapsed(start) < BUDGET_MS) {
      r = safe(function () {
        var cats = call('mm.music.hub', 'getRecommendCategories', 'wy');
        var cid = Array.isArray(cats) && cats.length ? String(cats[0].id || '') : 'personalized';
        return call('mm.music.hub', 'recommend', 1, cid, 'wy');
      });
      if (r.ok) {
        list = (r.v && r.v.albums) || [];
        var plItems = [];
        for (i = 0; i < list.length && plItems.length < 12; i++) {
          it = list[i];
          if (!it || it.id == null) continue;
          plItems.push({ id: 'pl:' + it.id, title: String(it.title || ''), sub: String(it.artist || '') + (it.count ? ' · ' + it.count + ' 首' : ''), artwork: String(it.artwork || ''), tag: '歌单',
            action: { do: 'album', plugin: 'mm.music.hub', album: it } });
        }
        if (plItems.length) secs.push({ id: 'playlists', title: '歌单推荐', items: plItems });
      } else errs.push('歌单：' + r.e);
    }
    // 2. B 站音乐（第一个推荐分类；视频按音频流播放）
    if (elapsed(start) < BUDGET_MS) {
      r = safe(function () {
        var cats = call('mm.music.bilibili', 'getRecommendCategories');
        var cid = firstLeaf(cats);
        return call('mm.music.bilibili', 'recommend', 1, cid || undefined);
      });
      if (r.ok) {
        list = (r.v && r.v.items) || [];
        var biItems = [];
        for (i = 0; i < list.length && biItems.length < 12; i++) {
          it = list[i];
          if (!it || it.id == null) continue;
          biItems.push({ id: it.id, title: String(it.title || ''), sub: String(it.artist || ''), artwork: String(it.artwork || ''), tag: 'B站',
            action: { do: 'play', plugin: 'mm.music.bilibili', song: it } });
        }
        if (biItems.length) secs.push({ id: 'bilibili', title: 'B 站音乐', items: biItems });
      } else errs.push('B站：' + r.e);
    }
    // 3. 电台（默认分类的直播电台）
    if (elapsed(start) < BUDGET_MS) {
      r = safe(function () { return call('mm.music.radio-cn', 'recommend', 1, ''); });
      if (r.ok) {
        list = (r.v && r.v.items) || [];
        var rdItems = [];
        for (i = 0; i < list.length && rdItems.length < 12; i++) {
          it = list[i];
          if (!it || it.id == null) continue;
          rdItems.push({ id: it.id, title: String(it.title || ''), sub: String(it.artist || ''), artwork: String(it.artwork || ''), tag: '电台',
            action: { do: 'play', plugin: 'mm.music.radio-cn', song: it } });
        }
        if (rdItems.length) secs.push({ id: 'radio', title: '电台', items: rdItems });
      } else errs.push('电台：' + r.e);
    }
    if (!secs.length) throw new Error(errs.length ? ('首页各分区均加载失败：' + errs.join('；')) : '首页没有内容');
    return { sections: secs };
  },

  // action 由 getHome 生成、自描述；这里只校验并转成宿主指令（§12.3），不重新联网
  homeAction: function (action) {
    if (!action || typeof action !== 'object') return { text: '无效的操作' };
    var p = String(action.plugin || 'mm.music.home');
    if (action.do === 'album' && action.album && action.album.id != null) return { album: { plugin: p, album: action.album } };
    if (action.do === 'play' && action.song && action.song.id != null) return { play: { plugin: p, song: action.song } };
    if (action.do === 'search' && typeof action.kw === 'string' && action.kw.trim()) return { search: action.kw.trim() };
    return { text: '未识别的操作' };
  },

  // 跨源聚合搜索：四平台聚合（hub 内部已按歌名 + 歌手去重）→ B 站音乐 → 电台；再跨源按 标题 + 歌手 去重
  search: function (keyword, page, type) {
    var start = Date.now(), wd = String(keyword || '').trim();
    if (!wd) throw new Error('请输入搜索关键词');
    var p = Math.max(1, Number(page) || 1), items = [], more = false, errs = [], seen = {}, i;
    var sources = [
      { id: 'mm.music.hub', label: '平台聚合', fn: function () { return call('mm.music.hub', 'search', wd, p, 'song', 'all'); } },
      { id: 'mm.music.bilibili', label: 'B站', fn: function () { return call('mm.music.bilibili', 'search', wd, p, 'song'); } },
      { id: 'mm.music.radio-cn', label: '电台', fn: function () { return call('mm.music.radio-cn', 'search', wd, p); } },
    ];
    for (i = 0; i < sources.length; i++) {
      if (elapsed(start) >= BUDGET_MS) { errs.push(sources[i].label + '：时间预算用尽，已跳过'); break; }
      var r = safe(sources[i].fn);
      if (!r.ok) { errs.push(sources[i].label + '：' + r.e); continue; }
      var list = (r.v && r.v.items) || [];
      for (var j = 0; j < list.length; j++) {
        var it = list[j];
        if (!it || it.id == null) continue;
        var k = (String(it.title || '') + '|' + String(it.artist || '')).toLowerCase();
        if (seen[k]) continue;
        seen[k] = 1;
        if (!it.extra) it.extra = {};
        it.extra.plugin = sources[i].id; // §12.4：宿主据此把播放 / 歌词 / 音质归属到源插件
        items.push(it);
      }
      if (r.v && r.v.hasMore) more = true;
    }
    if (!items.length && errs.length) throw new Error('全部来源搜索失败：' + errs.join('；'));
    return { items: items, hasMore: more };
  },
};

// --- helpers（ES5；桥接调用共享 hub 的 15 秒预算，留 3 秒余量给收尾）---
var BUDGET_MS = 12000;
function elapsed(start) { return Date.now() - start; }
function call(id, fn) {
  var args = Array.prototype.slice.call(arguments, 2);
  return plugins.call(id, fn, JSON.stringify(args));
}
function safe(fn) {
  try { return { ok: true, v: fn() }; }
  catch (e) { return { ok: false, e: String((e && e.message) || e) }; }
}
function firstLeaf(cats) { // 分类树的第一个叶子 id（无 children 即叶子）
  if (!Array.isArray(cats) || !cats.length) return '';
  var c = cats[0];
  if (Array.isArray(c.children) && c.children.length) return firstLeaf(c.children);
  return String(c.id || '');
}