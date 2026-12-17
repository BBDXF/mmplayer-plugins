// ======================================================================================
// 歌词（lyrics）插件 demo —— 歌词插件没有"推荐 / 播放"，只回答两个问题：
//   1. 这首歌有哪些候选歌词？      searchLyrics(query)  → [{id, title, artist, ...}]
//   2. 这条候选的歌词文本是什么？  getLyricById(id)      → LRC 文本
// id 以 example. 开头默认停用；正式发布请用 mm.lyrics.<name>。
//
// 宿主怎么用它：
//   · 自动匹配：播放时，歌曲源没有自带歌词（getLyric）就依次问所有启用的歌词插件：
//       searchLyrics → 按标题 / 歌手 / 时长打分选最佳 → getLyricById → 存成该歌曲的 .lrc
//   · 手动匹配：「正在播放」页点"匹配歌词"，或在线页选"歌词"分类，在本插件内搜索、预览、应用。
// ======================================================================================

var LYRICS = {
  'demo-1': {
    title: 'Song One', artist: 'SoundHelix', album: 'Demo Album', durationMs: 372000,
    // LRC：[分:秒.百分秒]歌词；可带 [ti:] [ar:] 等标签；翻译可用同一时间戳再写一行
    lrc: '[ti:Song One]\n[ar:SoundHelix]\n[00:00.00]（前奏）\n[00:10.50]第一句歌词\n[00:20.00]第二句歌词\n[00:30.00]第三句歌词\n'
  },
  'demo-2': {
    title: 'Song Two', artist: 'SoundHelix', album: 'Demo Album', durationMs: 425000,
    lrc: '[00:00.00]Instrumental\n'
  }
};

var plugin = {
  id: 'example.lyrics.demo',
  name: 'Demo 歌词',
  version: '1.0.0',
  author: 'you',
  type: 'lyrics',                                 // ← 歌词插件
  description: '示例歌词源：两首内置歌词，演示 searchLyrics / getLyricById 的结构。',

  // query 由宿主构造：
  //   keyword    用户输入 / 默认的"标题 歌手"搜索词（手动搜索时就是搜索框内容）
  //   title      歌曲标题；artist 歌手（可能为空）
  //   durationMs 歌曲时长毫秒（0 = 未知），宿主用它给候选打分，你也可以用它过滤
  // 返回候选数组（最多取前 50 条）：
  //   id（必填，传给 getLyricById）、title、artist、album?、durationMs?
  searchLyrics: function (query) {
    var k = String(query.keyword || query.title || '').toLowerCase();
    var out = [];
    Object.keys(LYRICS).forEach(function (id) {
      var l = LYRICS[id];
      if ((l.title + ' ' + l.artist + ' ' + l.album).toLowerCase().indexOf(k) >= 0) {
        out.push({id: id, title: l.title, artist: l.artist, album: l.album, durationMs: l.durationMs});
      }
    });
    return out;
  },

  // 返回 LRC 文本（string）。必须含 [mm:ss] 时间标记；没有歌词就 throw new Error('没有歌词')
  getLyricById: function (id) {
    var l = LYRICS[String(id)];
    if (!l) throw new Error('歌词不存在：' + id);
    return l.lrc;
  }

  // 歌曲源想"自带歌词"，不需要歌词插件：在 music / video 插件里实现
  //   getLyric: function (item) { return '[00:01.00]...'; }   // 返回 LRC 文本，或 null
};
