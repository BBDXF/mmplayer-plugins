// ======================================================================================
// 视频（video）插件 demo —— 与 music 插件几乎一样，区别只在 type 和 getMediaSource 的返回值。
// id 以 example. 开头默认停用；正式发布请用 mm.video.<name>。
//
// 宿主怎么用它（"在线"页 → 分类选"视频" → 来源选本插件）：
//   recommend / search / getAlbumInfo 与音乐插件完全相同（条目 item 的结构也相同）；
//   双击播放时宿主调用 getMediaSource(item, qualityId)，把 url 交给 mpv；
//   如果返回了 audioUrl，则作为【外挂音轨】与画面同步播放（已用 mpv 实测可行）。
// ======================================================================================

var VIDEOS = [
  // 情形 A：单条混合流（mp4 / HLS 自带声音）——只给 url
  {id: 'v1', title: 'Flower（混合流）', artist: 'MDN', sec: 6, mode: 'mixed'},
  // 情形 B：画面流 + 音频流分离（B 站 / YouTube 的高清 DASH）——url + audioUrl
  //        本 demo 没有真正分离的公开素材，用"画面 + 另一个音频文件"演示字段用法
  {id: 'v2', title: 'Flower（画面 + 外挂音轨）', artist: 'MDN', sec: 6, mode: 'split'}
];
var BASE = 'https://interactive-examples.mdn.mozilla.net/media/';

function toItem(v) {
  return {
    id: v.id, title: v.title, artist: v.artist,   // artist = UP 主 / 频道
    artwork: '',                                  // 视频封面；空则宿主显示默认 video 图标
    duration: v.sec * 1000,                       // 毫秒
    extra: {mode: v.mode}                         // 私有数据（bvid / cid 之类）
  };
}

var plugin = {
  id: 'example.video.demo',
  name: 'Demo 视频',
  version: '1.0.0',
  author: 'you',
  type: 'video',                                  // ← 与音乐插件唯一的清单差别
  description: '示例视频源：两条 MDN 的公开视频，分别演示"单条混合流"和"画面流 + 外挂音轨"。',

  getRecommendCategories: function () { return [{id: 'all', name: '全部'}]; },
  recommend: function (page, categoryId) { return {items: VIDEOS.map(toItem), hasMore: false}; },
  search: function (keyword, page, type) {
    var k = String(keyword || '').toLowerCase();
    return {items: VIDEOS.filter(function (v) { return v.title.toLowerCase().indexOf(k) >= 0; }).map(toItem), hasMore: false};
  },

  // 清晰度列表，从高到低。真实插件里来自平台返回的各档流（如 B 站的 80=1080P、64=720P、32=480P）
  getQualities: function (item) {
    return [{id: 'hd', label: '高清（960×540）'}, {id: 'sd', label: '标清'}];
  },

  // ---- 取播放地址（必须实现）----
  // 规则：qualityId 为 null = 最高档；传入但不存在 = 取不高于它的最近一档。
  // 地址会过期，所以宿主每次播放都重新调用，插件不要缓存地址。
  getMediaSource: function (item, qualityId) {
    var base = {
      kind: 'video',                              // 'video'（缺省，video 插件）| 'audio'
      headers: {'User-Agent': 'Mozilla/5.0'},     // 可选：对 url【和】audioUrl 都生效（两路共用同一套头）
      backupUrls: [],                             // 可选：主画面流失败时依序尝试
      quality: {id: qualityId || 'hd', label: '高清'}, // 可选：实际档位（仅展示）
      mime: 'video/mp4'                           // 可选：MIME（仅展示）
    };
    if (item.extra && item.extra.mode === 'split') {
      base.url = BASE + 'cc0-videos/flower.mp4';          // 画面流（真实源里这一路没有声音）
      base.audioUrl = BASE + 'cc0-audio/t-rex-roar.mp3';  // 音频流：宿主作为外挂音轨（mpv audio-file）同步播放
    } else {
      base.url = BASE + 'cc0-videos/flower.mp4';          // 混合流：只给 url，不要给 audioUrl
    }
    return base;
  }
  // 其余可选函数（resolveUrl / getAlbumInfo / getUserInfo / onConfigChanged / userVariables / login）
  // 与 demo-music.js 完全相同，参见 plugins/video-bilibili.js 的完整实现（分区排行、DASH 取流、清晰度选择）。
};
