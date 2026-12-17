// ======================================================================================
// 视频（video）插件 demo —— 与 music 插件几乎一样，区别只在 type 和 getMediaSource 的返回值。
// id 以 example. 开头默认停用；正式发布请用 mm.video.<name>。
//
// 宿主怎么用它（"在线"页 → 分类选"视频" → 来源选本插件）：
//   recommend / search / getAlbumInfo 与音乐插件完全相同（条目 item 的结构也相同）；
//   双击播放时宿主调用 getMediaSource(item, qualityId)，把 url 交给 mpv；
//   如果返回了 audioUrl，则作为【外挂音轨】与画面同步播放（已用 mpv 实测可行）。
//   规范 v3：实现 getLines 且返回 >= 2 条时，宿主显示「线路」按钮；用户选线后宿主
//   带第 3 参数 lineId 重新调用 getMediaSource（undefined / 未知 = 默认线路，见规范 §7）。
// ======================================================================================

var VIDEOS = [
  // 情形 A：单条混合流（mp4 / HLS 自带声音）——只给 url
  {id: 'v1', title: 'Flower（混合流）', artist: 'MDN', sec: 6, mode: 'mixed'},
  // 情形 B：画面流 + 音频流分离（B 站 / YouTube 的高清 DASH）——url + audioUrl
  //        本 demo 没有真正分离的公开素材，用"画面 + 另一个音频文件"演示字段用法
  {id: 'v2', title: 'Flower（画面 + 外挂音轨）', artist: 'MDN', sec: 6, mode: 'split'}
];
var BASE = 'https://interactive-examples.mdn.mozilla.net/media/';

// userVariables.mirrors 约定（规范 §7）：每行一个 base URL，按顺序尝试。
// 这里只取第一行非空地址给"线路二"用；真实插件会在内置地址前依次轮换。
function firstMirror() {
  var ms = String(env.get('mirrors') || '').split(/\r?\n/), i, u;
  for (i = 0; i < ms.length; i++) {
    u = ms[i].replace(/^\s+|\s+$/g, '');
    if (u) return u.replace(/\/+$/, '');
  }
  return '';
}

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
  version: '1.1.0',
  author: 'you',
  type: 'video',                                  // ← 与音乐插件唯一的清单差别
  description: '示例视频源：两条 MDN 的公开视频，分别演示"单条混合流"和"画面流 + 外挂音轨"；两条假线路演示 getLines / lineId 线路切换，mirrors 用户变量演示镜像约定。',
  // 设置表单（mirrors 约定：纯多行文本，旧宿主也会当普通字段显示）
  userVariables: [
    {key: 'mirrors', name: '镜像地址', hint: '每行一个镜像 base URL（如 https://mirror.example.com/media），按顺序尝试；"线路二"优先使用第一行', multiline: true}
  ],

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

  // ---- 线路（规范 v3 §7，可选函数）----
  // 一条"线路"= 取得同一条目的另一种方式（不同播放源 / 同名频道 / 镜像站）。
  // 宿主检测到本函数且返回 >= 2 条时显示「线路」按钮；首选线路排第一。
  getLines: function (item) {
    return [
      {id: 'line1', label: '线路一（MDN 原站）'},  // 默认线路
      {id: 'line2', label: '线路二（镜像）'}       // id 原样传回 getMediaSource 的 lineId
    ];
  },

  // ---- 取播放地址（必须实现）----
  // 规则：qualityId 为 null = 最高档；传入但不存在 = 取不高于它的最近一档。
  // lineId：宿主「线路」按钮传入的线路 id；undefined / 未知 = 默认线路。
  // 旧宿主从不传 lineId，所以不传时走的路径必须独立可用。
  // 地址会过期，所以宿主每次播放都重新调用，插件不要缓存地址。
  getMediaSource: function (item, qualityId, lineId) {
    var lid = lineId === 'line2' ? 'line2' : 'line1';           // 未知线路 → 默认
    var origin = lid === 'line2' ? (firstMirror() || 'https://mirror.example.com/media/') : BASE;
    var base = {
      kind: 'video',                              // 'video'（缺省，video 插件）| 'audio'
      headers: {'User-Agent': 'Mozilla/5.0'},     // 可选：对 url【和】audioUrl 都生效（两路共用同一套头）
      backupUrls: [],                             // 可选：主画面流失败时依序尝试
      line: {id: lid, label: lid === 'line2' ? '线路二（镜像）' : '线路一（MDN 原站）'},  // 可选：实际线路（仅展示）
      quality: {id: qualityId || 'hd', label: '高清'}, // 可选：实际档位（仅展示）
      mime: 'video/mp4'                           // 可选：MIME（仅展示）
    };
    if (item.extra && item.extra.mode === 'split') {
      base.url = origin + 'cc0-videos/flower.mp4';          // 画面流（真实源里这一路没有声音）
      base.audioUrl = origin + 'cc0-audio/t-rex-roar.mp3';  // 音频流：宿主作为外挂音轨（mpv audio-file）同步播放
    } else {
      base.url = origin + 'cc0-videos/flower.mp4';          // 混合流：只给 url，不要给 audioUrl
    }
    return base;
  }
  // 其余可选函数（resolveUrl / getAlbumInfo / getUserInfo / onConfigChanged / login）
  // 与 demo-music.js 完全相同，参见 plugins/video-bilibili.js 的完整实现（分区排行、DASH 取流、清晰度选择）。
};
