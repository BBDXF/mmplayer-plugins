// ======================================================================================
// Hub（hub）插件 demo —— 首页聚合插件（规范 §12，type:'hub'）。
// Hub 自身不提供内容源：它把【其他插件】的内容聚合成一个首页，并做跨插件聚合搜索。
// 宿主（MMPlayerEx）为每个启用的 hub 在"在线"页显示一个 chip，默认显示它的首页。
//
// 宿主怎么用它：
//   1. 打开"在线"页        → hub chip → getHome() → 首页分区（分区标题 + 条目行，带封面/副标题/标签）
//   2. 点击条目            → homeAction(action) → 返回【指令】，宿主执行（见下）
//   3. 搜索框输入关键词    → search(keyword, page, type) → 跨插件聚合搜索，合并结果
//
// 指令（homeAction 的返回值，规范 §12.3）：
//   {play:{plugin, song}}     立即播放 plugin 的 song（切到"正在播放"页）
//   {album:{plugin, album}}   打开 album 的详情 / 选集页
//   {video:{plugin, song}}    视频条目：song.albumRef 有效 → 详情页；否则立即播放
//   {search:"关键词"}          用该关键词执行聚合搜索
//   {text:"消息"}              仅显示消息（不导航）
//
// hub 沙箱独有的 `plugins` 对象（规范 §12.2；常规插件看不到它）：
//   plugins.list()                 当前已打开的常规插件快照 [{id, type, name, version}]
//   plugins.call(id, fn, argsJson) 同步调用常规插件的公开 API；argsJson 是参数数组的 JSON 字符串
// 宿主强制的限制：
//   - fn 白名单：getSources getRecommendCategories recommend search getMediaSource
//     getAlbumInfo getLines getQualities resolveUrl getSearchSeeds（其余函数调不到）
//   - 只能 hub → 常规，1 跳封顶：不能调另一个 hub，也不能调自己
//   - 参数 ≤ 1 MB，结果 ≤ 3 MB；子调用与 hub 自身 JS 共享同一个 15 秒预算
//     —— fan-out 是串行的，请在每个子调用前检查剩余时间，超时即跳过慢来源
//   - env / storage 不跨桥：目标插件用自己的配置与存储在本地运行，只有 JSON 结果返回
//     （Cookie 等私密数据不经过 hub）
//   - 目标不可用 / 超时只让这一次 plugins.call throw（可 catch）——fan-out 的其余部分照常继续
//
// 本 demo 依赖 example.music.demo / example.video.demo（在插件页手动启用）；
// 缺哪个就自动少哪块——hub 必须对依赖缺失优雅降级，不能让整个首页失败。
// 正式发布：id 用 mm.<类别>.home（如 mm.video.home），命名建议 <类别>-home.js。
// ======================================================================================

var BUDGET_MS = 12000;                                  // 自身预算（留 3 秒给宿主收尾）
function elapsed(start) { return Date.now() - start; }
function call(id, fn) {                                 // 桥接调用的语法糖：参数数组 → JSON 字符串
  var args = Array.prototype.slice.call(arguments, 2);
  return plugins.call(id, fn, JSON.stringify(args));
}
function safe(fn) {                                     // 每个来源独立 try/catch：失败只跳过它自己
  try { return {ok: true, v: fn()}; }
  catch (e) { return {ok: false, e: String((e && e.message) || e)}; }
}
function has(list, id) {                                // plugins.list() 快照里找某个插件
  var i;
  for (i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return true;
  return false;
}

var plugin = {
  id: 'example.hub.demo',
  name: 'Demo Hub',
  version: '1.0.0',
  author: 'you',
  type: 'hub',                                          // ← 首页聚合插件（旧宿主会拒绝加载）
  description: '示例 Hub：把 Demo 音乐 / Demo 视频聚合成首页（两个分区 + 缺失时的安装提示分区）；搜索框跨这两个插件聚合搜索，结果用 extra.plugin 标注来源。需启用 example.music.demo / example.video.demo（缺哪个自动少哪块）。',
  searchTypes: ['song', 'video'],                       // 搜索页类型标签（可空）

  // ---- 一、首页：每个分区独立构建、独立失败 ----
  getHome: function () {
    var start = Date.now(), secs = [], i, r, list, it;
    var opened = [];
    try { opened = plugins.list() || []; } catch (ignore) {}   // list 失败也不致命：按"都没装"处理

    // 分区 1：Demo 音乐（条目 → 点击立即播放）
    if (has(opened, 'example.music.demo') && elapsed(start) < BUDGET_MS) {
      r = safe(function () { return call('example.music.demo', 'recommend', 1, 'all'); });
      if (r.ok) {
        list = (r.v && r.v.items) || [];
        var mus = [];
        for (i = 0; i < list.length && mus.length < 12; i++) {
          it = list[i];
          if (!it || it.id == null) continue;
          mus.push({
            id: it.id, title: String(it.title || ''), sub: String(it.artist || ''),
            artwork: String(it.artwork || ''), tag: 'Demo 音乐',
            action: {do: 'play', plugin: 'example.music.demo', song: it}   // 自描述：homeAction 无需重新联网
          });
        }
        if (mus.length) secs.push({id: 'music', title: 'Demo 音乐', items: mus});
      }
      // r 失败：跳过该分区（真实 hub 会记录原因，全部失败时 throw 可读错误）
    }

    // 分区 2：Demo 视频（条目 → 点击按 albumRef 决定详情页 / 直接播放）
    if (has(opened, 'example.video.demo') && elapsed(start) < BUDGET_MS) {
      r = safe(function () { return call('example.video.demo', 'recommend', 1, 'all'); });
      if (r.ok) {
        list = (r.v && r.v.items) || [];
        var vid = [];
        for (i = 0; i < list.length && vid.length < 12; i++) {
          it = list[i];
          if (!it || it.id == null) continue;
          vid.push({
            id: it.id, title: String(it.title || ''), sub: String(it.artist || ''),
            artwork: String(it.artwork || ''), tag: 'Demo 视频',
            action: {do: 'video', plugin: 'example.video.demo', song: it}
          });
        }
        if (vid.length) secs.push({id: 'video', title: 'Demo 视频', items: vid});
      }
    }

    // 分区 3（兜底）：两个 demo 都没装时，给一个"怎么装"的提示分区
    if (!secs.length) {
      secs.push({id: 'hint', title: '先启用示例插件', items: [
        {id: 'h1', title: '启用 Demo 音乐', sub: '插件页 → Demo 音乐 → 启用', tag: '提示', action: {do: 'text', msg: '在插件页启用 example.music.demo 后返回首页'}},
        {id: 'h2', title: '启用 Demo 视频', sub: '插件页 → Demo 视频 → 启用', tag: '提示', action: {do: 'text', msg: '在插件页启用 example.video.demo 后返回首页'}}
      ]});
      return {sections: secs};
    }
    return {sections: secs};
  },

  // ---- 二、点击条目：把自描述 action 转成宿主指令（不重新联网） ----
  homeAction: function (action) {
    if (!action || typeof action !== 'object') return {text: '无效的操作'};
    var p = String(action.plugin || 'example.hub.demo'); // plugin 缺省 = hub 自身
    if (action.do === 'play' && action.song && action.song.id != null) return {play: {plugin: p, song: action.song}};
    if (action.do === 'video' && action.song && action.song.id != null) return {video: {plugin: p, song: action.song}};
    if (action.do === 'album' && action.album && action.album.id != null) return {album: {plugin: p, album: action.album}};
    if (action.do === 'search' && typeof action.kw === 'string' && action.kw.trim()) return {search: action.kw.trim()};
    if (action.do === 'text') return {text: String(action.msg || '')};
    return {text: '未识别的操作'};
  },

  // ---- 三、聚合搜索：fan-out 到各插件并合并 ----
  // 规范 §12.4：每个条目 / 合集必须带 extra.plugin = 实际所属插件的 id，
  // 宿主据此把播放 / 歌词 / 音质 / 线路归属到源插件。去重由 hub 负责。
  search: function (keyword, page, type) {
    var start = Date.now(), wd = String(keyword || '').trim();
    if (!wd) throw new Error('请输入搜索关键词');
    var p = Math.max(1, Number(page) || 1), items = [], more = false, errs = [], i;
    var opened = [];
    try { opened = plugins.list() || []; } catch (ignore) {}

    // 先快后慢：每个来源独立失败；预算耗尽即跳过剩余来源
    var sources = [];
    if (has(opened, 'example.music.demo')) sources.push({id: 'example.music.demo', fn: function () { return call('example.music.demo', 'search', wd, p, 'song'); }});
    if (has(opened, 'example.video.demo')) sources.push({id: 'example.video.demo', fn: function () { return call('example.video.demo', 'search', wd, p, 'video'); }});
    if (!sources.length) throw new Error('没有可用的来源：请先在插件页启用 Demo 音乐 / Demo 视频');

    for (i = 0; i < sources.length; i++) {
      if (elapsed(start) >= BUDGET_MS) { errs.push(sources[i].id + '：时间预算用尽，已跳过'); break; }
      var r = safe(sources[i].fn);
      if (!r.ok) { errs.push(sources[i].id + '：' + r.e); continue; }
      var list = (r.v && r.v.items) || [];
      for (var j = 0; j < list.length; j++) {
        var it = list[j];
        if (!it || it.id == null) continue;
        if (!it.extra) it.extra = {};
        it.extra.plugin = sources[i].id;                 // ← 宿主据此归属播放
        items.push(it);
      }
      if (r.v && r.v.hasMore) more = true;
    }
    if (!items.length && errs.length) throw new Error('全部来源搜索失败：' + errs.join('；'));
    return {items: items, hasMore: more};
  }
};