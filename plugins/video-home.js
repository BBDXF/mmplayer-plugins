// 视频首页 Hub（spec §12，type:'hub'）：把 mm.video.douban / mm.video.tvbox / mm.video.bilibili 聚合成一个首页，
// 搜索框做跨站聚合搜索。经 hub 桥接（plugins.list / plugins.call，仅 1 跳、不过 env/storage）调用常规插件。
// 依赖的插件缺失 / 未启用时自动跳过对应分区或来源，不让整个首页失败。
var plugin = {
  id: 'mm.video.home', name: '视频首页', version: '1.0.0', author: 'MMPlayerEx',
  description: '视频首页 Hub：聚合豆瓣热播、TVBox 站点推荐、B 站热门为首页分区；搜索框跨站聚合搜索（B 站 / 豆瓣 / TVBox 默认站点），结果标注来源插件、点击即播。需要安装并启用以下插件（缺哪个自动少哪块）：mm.video.douban、mm.video.tvbox、mm.video.bilibili。怪癖：全部为第三方非官方接口，可能随时失效；首页与聚合搜索共用 15 秒预算，超时的分区 / 来源自动跳过。',
  type: 'hub',

  getHome: function () {
    var start = Date.now(), secs = [], errs = [], i, j, r, it, list;
    // 1. 豆瓣热播（电影热门榜；条目带 albumRef → 点开即选集页）
    if (elapsed(start) < BUDGET_MS) {
      r = safe(function () { return call('mm.video.douban', 'recommend', 1, ''); });
      if (r.ok) {
        list = (r.v && r.v.items) || [];
        var dbItems = [];
        for (i = 0; i < list.length && dbItems.length < 12; i++) {
          it = list[i];
          if (!it || !it.albumRef) continue;
          dbItems.push({ id: it.id, title: String(it.title || ''), sub: String(it.artist || ''), artwork: String(it.artwork || ''), tag: '豆瓣',
            action: { do: 'album', plugin: 'mm.video.douban', album: it.albumRef } });
        }
        if (dbItems.length) secs.push({ id: 'douban', title: '豆瓣热播', items: dbItems });
      } else errs.push('豆瓣：' + r.e);
    }
    // 2. TVBox 站点推荐（前 3 个站点的首页 / 默认分类列表；条目带站点标签）
    if (elapsed(start) < BUDGET_MS) {
      var gs = safe(function () { return call('mm.video.tvbox', 'getSources'); });
      if (gs.ok && Array.isArray(gs.v) && gs.v.length) {
        var tvItems = [];
        for (i = 0; i < gs.v.length && i < 3 && elapsed(start) < BUDGET_MS; i++) {
          var site = gs.v[i];
          var rr = safe(siteFetcher(site));
          if (!rr.ok) { errs.push('TVBox·' + (site.label || site.id) + '：' + rr.e); continue; }
          list = (rr.v && rr.v.items) || [];
          for (j = 0; j < list.length && tvItems.length < 12; j++) {
            it = list[j];
            if (!it || it.id == null) continue;
            tvItems.push({ id: site.id + ':' + it.id, title: String(it.title || ''), sub: String(it.artist || ''), artwork: String(it.artwork || ''), tag: String(site.label || site.id),
              action: { do: 'video', plugin: 'mm.video.tvbox', song: it } });
          }
        }
        if (tvItems.length) secs.push({ id: 'tvbox', title: 'TVBox 推荐', items: tvItems });
      } else if (!gs.ok) errs.push('TVBox：' + gs.e);
    }
    // 3. B 站热门（单个视频直接播；合集带 albumRef → 选集页）
    if (elapsed(start) < BUDGET_MS) {
      r = safe(function () { return call('mm.video.bilibili', 'recommend', 1, 'popular'); });
      if (r.ok) {
        list = (r.v && r.v.items) || [];
        var biItems = [];
        for (i = 0; i < list.length && biItems.length < 12; i++) {
          it = list[i];
          if (!it || it.id == null) continue;
          biItems.push({ id: it.id, title: String(it.title || ''), sub: String(it.artist || ''), artwork: String(it.artwork || ''), tag: 'B站',
            action: { do: 'video', plugin: 'mm.video.bilibili', song: it } });
        }
        if (biItems.length) secs.push({ id: 'bilibili', title: 'B 站热门', items: biItems });
      } else errs.push('B站：' + r.e);
    }
    if (!secs.length) throw new Error(errs.length ? ('首页各分区均加载失败：' + errs.join('；')) : '首页没有内容');
    return { sections: secs };
  },

  // action 由 getHome 生成、自描述；这里只校验并转成宿主指令（§12.3），不重新联网
  homeAction: function (action) {
    if (!action || typeof action !== 'object') return { text: '无效的操作' };
    var p = String(action.plugin || 'mm.video.home');
    if (action.do === 'album' && action.album && action.album.id != null) return { album: { plugin: p, album: action.album } };
    if (action.do === 'video' && action.song && action.song.id != null) return { video: { plugin: p, song: action.song } };
    if (action.do === 'play' && action.song && action.song.id != null) return { play: { plugin: p, song: action.song } };
    if (action.do === 'search' && typeof action.kw === 'string' && action.kw.trim()) return { search: action.kw.trim() };
    return { text: '未识别的操作' };
  },

  // 跨站聚合搜索：B 站 → 豆瓣 → TVBox（先快后慢；每个来源独立失败，预算耗尽即跳过）
  search: function (keyword, page, type) {
    var start = Date.now(), wd = String(keyword || '').trim();
    if (!wd) throw new Error('请输入搜索关键词');
    var p = Math.max(1, Number(page) || 1), items = [], more = false, errs = [], i;
    var sources = [
      { id: 'mm.video.bilibili', label: 'B站', fn: function () { return call('mm.video.bilibili', 'search', wd, p, 'video'); } },
      { id: 'mm.video.douban', label: '豆瓣', fn: function () { return call('mm.video.douban', 'search', wd); } },
      { id: 'mm.video.tvbox', label: 'TVBox', fn: function () { return call('mm.video.tvbox', 'search', wd, p, 'video'); } },
    ];
    for (i = 0; i < sources.length; i++) {
      if (elapsed(start) >= BUDGET_MS) { errs.push(sources[i].label + '：时间预算用尽，已跳过'); break; }
      var r = safe(sources[i].fn);
      if (!r.ok) { errs.push(sources[i].label + '：' + r.e); continue; }
      var list = (r.v && r.v.items) || [];
      for (var j = 0; j < list.length; j++) {
        var it = list[j];
        if (!it || it.id == null) continue;
        if (!it.extra) it.extra = {};
        it.extra.plugin = sources[i].id; // §12.4：宿主据此把播放 / 合集归属到源插件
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
function siteFetcher(site) { // 绑定 site 的 TVBox recommend（ES5 循环闭包）
  return function () { return call('mm.video.tvbox', 'recommend', 1, '', String(site.id)); };
}