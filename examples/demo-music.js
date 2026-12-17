// ======================================================================================
// 音频（music）插件 demo —— 把一个"音乐来源"接进 MMPlayerEx 所需的全部结构。
// 复制本文件、改 id / 数据来源即可开始写自己的插件。id 以 example. 开头的插件默认是停用的，
// 在插件页手动启用；正式发布的插件请用 mm.music.<name>。
//
// 宿主怎么用它（"在线"页 → 分类选"音乐" → 来源选本插件）：
//   1. 打开页面       → getRecommendCategories() 得到分类，再用 recommend(1, 分类id) 取推荐
//   2. 输入关键词搜索 → search(keyword, page, type)           （只搜当前来源）
//   3. 点开专辑 / 歌单 → getAlbumInfo(album, page)
//   4. 双击播放       → getQualities(item)（可选，右键"音质"）+ getMediaSource(item, qualityId)
// 所有函数都是同步的；出错请 throw new Error('给用户看的原因')。
// ======================================================================================

// ---- 一、示例数据（真实插件在这里换成 http.get(...) 的结果）----
var SONGS = [
  {id: 's1', title: 'Song One', artist: 'SoundHelix', album: 'Demo Album', file: 'SoundHelix-Song-1.mp3', sec: 372},
  {id: 's2', title: 'Song Two', artist: 'SoundHelix', album: 'Demo Album', file: 'SoundHelix-Song-2.mp3', sec: 425},
  {id: 's3', title: 'Song Three', artist: 'SoundHelix', album: 'Other Album', file: 'SoundHelix-Song-3.mp3', sec: 330}
];

// ---- 二、把内部数据转成规范里的"条目 item"----
function toItem(s) {
  return {
    id: s.id,                       // 必填：插件内唯一。宿主存成 online:<pluginId>:<id>
    title: s.title,                 // 标题
    artist: s.artist,               // 歌手
    album: s.album,                 // 专辑名（可选）
    artwork: '',                    // 封面 URL（http/https，可空；空则宿主显示默认 music 图标）
    duration: s.sec * 1000,         // 时长，【毫秒】；直播填 0
    // albumRef: {...},             // 可选：该歌所属合集，宿主据此提供"打开专辑"
    extra: {file: s.file}           // 插件私有数据：宿主原样保存，getMediaSource 时原样传回
  };
}
function toAlbum(name) {
  return {id: 'album:' + name, title: name, artist: 'SoundHelix', count: SONGS.filter(function (s) { return s.album === name; }).length, extra: {name: name}};
}

var plugin = {
  // ---- 三、清单（manifest）----
  id: 'example.music.demo',         // 正式插件：mm.music.<name>；匹配 ^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$
  name: 'Demo 音乐',                // 显示名 1..100
  version: '1.0.0',                 // 1..40，每次改动递增
  author: 'you',
  type: 'music',                    // 'music' | 'video' | 'lyrics'：决定出现在"在线"页的哪个分类
  description: '示例音乐源：三首 SoundHelix 的公开 MP3。展示推荐、搜索、专辑、音质、取流的完整结构。',
  // 设置表单：用户在插件页填写，插件里用 env.get('key') 读取；secret:true 显示为圆点
  userVariables: [{key: 'quality', name: '默认音质', hint: 'hq / lq（可空）'}],
  searchTypes: ['song', 'album'],   // 搜索页的类型标签；缺省 ['song']

  // ---- 四、推荐 ----
  // 返回分类列表 [{id, name, children?}]；children 可再套一层（两级分类）
  getRecommendCategories: function () {
    return [{id: 'hot', name: '热门'}, {id: 'new', name: '新歌'}];
  },
  // 结果对象：{items:[item], albums?:[album], hasMore:boolean}。页码从 1 开始。
  // items 进歌曲表；albums 进"专辑/歌单"封面列表；hasMore=false 宿主就不再翻页。
  recommend: function (page, categoryId) {
    var list = categoryId === 'new' ? SONGS.slice().reverse() : SONGS;
    return {items: list.map(toItem), hasMore: false};
  },

  // ---- 五、搜索（宿主只在"当前来源"里搜）----
  // type 取自 searchTypes：'song' 返回 items，'album' 返回 albums（或把专辑放进 items 也行）
  search: function (keyword, page, type) {
    var k = String(keyword || '').toLowerCase();
    if (type === 'album') {
      var names = [];
      SONGS.forEach(function (s) { if (names.indexOf(s.album) < 0 && s.album.toLowerCase().indexOf(k) >= 0) names.push(s.album); });
      return {items: [], albums: names.map(toAlbum), hasMore: false};
    }
    var hit = SONGS.filter(function (s) { return (s.title + ' ' + s.artist + ' ' + s.album).toLowerCase().indexOf(k) >= 0; });
    return {items: hit.map(toItem), hasMore: false};
  },

  // ---- 六、专辑详情（可选；有它宿主才会补 album 搜索类型和"打开专辑"）----
  // 返回 {album, items, albums?, hasMore}；album 可带更新后的标题 / 封面 / 数量
  getAlbumInfo: function (album, page) {
    var name = (album.extra && album.extra.name) || album.title;
    return {album: toAlbum(name), items: SONGS.filter(function (s) { return s.album === name; }).map(toItem), hasMore: false};
  },

  // ---- 七、音质（可选）：[{id, label}]，从高到低；宿主在右键"音质…"里展示 ----
  getQualities: function (item) {
    return [{id: 'hq', label: '高音质'}, {id: 'lq', label: '标准'}];
  },

  // ---- 八、取播放地址（必须实现）----
  // 播放前才调用，每次播放都重新调用，地址不会被保存。
  // qualityId：用户选的音质 id；null = 取最高；不存在 = 取不高于它的最近一档。
  // 可选第 3 参数 lineId（线路 id，规范 v3 §7）：宿主在用户经「线路」按钮选线后传入；
  // 本 demo 未实现 getLines，宿主永远不会传它（见 demo-video.js 的线路示例）。
  getMediaSource: function (item, qualityId) {
    var q = qualityId || env.get('quality') || 'hq';
    return {
      url: 'https://www.soundhelix.com/examples/mp3/' + item.extra.file, // 必填，仅 http(s)
      kind: 'audio',                                    // 可选：'audio'（缺省，music 插件）| 'video'
      // audioUrl: '...',                               // 音频插件不用；仅"画面流+音频流分离"的视频源才需要
      headers: {'User-Agent': 'Mozilla/5.0'},           // 可选：请求头（Referer / Cookie 等），对 url 生效
      backupUrls: [],                                   // 可选：主地址失败时依序尝试
      quality: {id: q, label: q === 'lq' ? '标准' : '高音质'}, // 可选：实际返回的档位（仅展示）
      mime: 'audio/mpeg'                                // 可选：MIME（仅展示）
    };
  }

  // ---- 其他可选函数 ----
  // resolveUrl: function (text) { return {kind: 'song', song: item} /* 或 {kind:'album', album} */; },  // 识别粘贴的链接
  // getLyric:   function (item) { return '[00:01.00]歌词\n'; },       // 自带歌词（LRC 文本）；没有则由歌词插件匹配
  // getUserInfo: function () { return {name: '用户', vip: false}; },   // 账号信息 / null
  // onConfigChanged: function (key) { storage.set('cache', null); }   // 用户保存配置后的回调
};
