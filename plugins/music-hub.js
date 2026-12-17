// MMPlayerEx music plugin: 音乐聚合 (music hub). Like LXMusic's source list: a few common platforms behind ONE plugin,
// picked with the online page's source dropdown (getSources) or searched together ("聚合").
// Platforms: 网易云 (wy, with the lossless GD mirror), 酷我 (kw), 酷狗 (kg), QQ音乐 (tx). Each platform module below is the
// unchanged code of its former stand-alone plugin (music-netease-ex / kuwo / kugou / qqmusic), wrapped so that
// `env.get('cookie')` reads this plugin's `cookie_<platform>` setting. Item ids are `<platform>:<id>`; the hub strips the
// prefix before it calls a module. Unofficial third-party APIs: they can break at any time.
var HUB_ENV = env;
function hubEnv(k) {return {get: function (name) {return HUB_ENV.get(name === 'cookie' ? 'cookie_' + k : name + '_' + k);}};}
var HUB = {};

// ---- LXMusic-style fallback (spec v3 lines): extra public proxies for VIP / no-copyright tracks -----------
// Borrowed from popular LXMusic custom sources (luanmuc/lx-music-source, liuyunss/LX-source, ...):
// for a song the platform's own API cannot play, ask a couple of open proxies for a direct link and keep
// the first one whose bytes are real audio. Nothing is cached: their links expire within hours.
var LX_UA = 'LX-Music-Mobile';
function lxAudio(url, headers, redirect, timeoutMs) { // GET first 4 KB (like the LX source health probe); real audio is not HTML/JSON
  try {
    var h = {}, k;
    for (k in (headers || {})) h[k] = headers[k];
    h.Range = 'bytes=0-4095';
    var r = http.get(url, h, {timeoutMs: timeoutMs || 4000, followRedirects: redirect === true});
    if (r.status !== 200 && r.status !== 206) return false;
    var ct = String((r.headers && r.headers['content-type']) || '').toLowerCase();
    if (/^(text\/html|application\/json|text\/plain)/.test(ct)) return false;
    return String(r.body || '').length >= 64;
  } catch (e) {return false;}
}
function lxPickAudio(name, list, quality) { // list: functions -> {url, headers, mime, quality}; each candidate is probed before use
  var i, c, h, got = [], errs = [];
  for (i = 0; i < list.length; i++) {
    try {
      c = list[i]();
      if (!c || !c.url) throw new Error('无地址');
      h = c.headers || {};
      if (!lxAudio(c.url, h, false)) throw new Error('不可播');
      var u = String(c.url).replace(/^http:\/\//i, 'https://'), ext = u.split('?')[0].split('.').pop().toLowerCase();
      got.push({url: u, headers: h, mime: c.mime || (ext === 'flac' ? 'audio/flac' : ext === 'm4a' || ext === 'mp4' ? 'audio/mp4' : ext === 'ogg' ? 'audio/ogg' : ext === 'aac' ? 'audio/aac' : 'audio/mpeg'),
        quality: c.quality || quality, provider: name});
    } catch (e) {errs.push(name + ' ' + (e && e.message ? e.message : '失败'));}
  }
  if (!got.length) throw new Error(errs.join('；') || (name + ' 不可用'));
  if (got.length > 1) got[0].backupUrls = got.slice(1).map(function (x) {return x.url;});
  return got[0];
}
// 酷我: 星海(signed kwplay redirect) + 常青(kw.php 302 to car CDN). Anonymous; cover VIP and no-copyright tracks.
function lxKw(id, kval, song) {
  var q = ['flac', '320k', '128k'].indexOf(kval) >= 0 ? kval : 'flac';
  var level = q === 'flac' ? 'lossless' : q === '320k' ? 'exhigh' : 'standard';
  var hMobile = {'User-Agent': LX_UA, Referer: 'https://www.kuwo.cn/'};
  function xinghai() {
    var u = 'https://yy.kxwa.top/lx/api/?source=kw&name=' + encodeURIComponent(song.title || '') + '&singer=' + encodeURIComponent(song.artist || '') +
      '&songmid=' + encodeURIComponent(id) + '&interval=' + encodeURIComponent(String(Math.round((song.duration || 0) / 1000))) + '&quality=' + q;
    var r = http.get(u, {'User-Agent': LX_UA, 'X-Client': 'lx-aggregate/12.0'}, {timeoutMs: 5000});
    if (r.status !== 200) throw new Error('HTTP ' + r.status);
    var d = JSON.parse(r.body);
    if (Number(d.code) !== 200 || !d.url) throw new Error(d.msg || ('code ' + d.code));
    return {url: d.url, headers: hMobile, quality: {id: q, label: q === 'flac' ? '无损 FLAC' : q.toUpperCase()}};
  }
  function changqing() {
    var r = http.get('https://musicapi.haitangw.net/music/kw.php?type=mp3&id=' + encodeURIComponent(id) + '&level=' + level, hMobile, {timeoutMs: 4000, followRedirects: false});
    var loc = r.headers && (r.headers.location || r.headers.Location);
    var target = 'https://musicapi.haitangw.net/music/kw.php?type=mp3&id=' + encodeURIComponent(id) + '&level=' + level;
    if (r.status >= 300 && r.status < 400 && loc) {
      // use the direct CDN address when we can: the redirector is rate limited after a few rapid hits
      return {url: loc, headers: hMobile, quality: {id: q, label: q === 'flac' ? '无损 FLAC' : '标准/极高 MP3'}};
    }
    // 200 with an audio body (CDN served directly)
    if (r.status === 200 && String(r.body || '').length >= 64) return {url: target, headers: hMobile, quality: {id: q, label: q === 'flac' ? '无损 FLAC' : q.toUpperCase()}};
    throw new Error('HTTP ' + r.status);
  }
  return lxPickAudio('酷我代理', [xinghai, changqing], {id: q, label: q === 'flac' ? '无损 FLAC' : q.toUpperCase()});
}
// QQ音乐: 落月(vkeys sign -> stream url) + 寻回寺(backup). Anonymous; cover VIP tracks at 128k/320k/flac.
function lxTx(mid, tq, song) {
  var q = ['flac', '320', '192', '128', '96'].indexOf(tq) >= 0 ? tq : '320';
  var lq = {flac: '10', '320': '8', '192': '6', '128': '6', '96': '6'}[q];
  var h = {'User-Agent': LX_UA, Referer: 'https://api.vkeys.cn/'};
  function luoyue() {
    var r = http.get('https://api.vkeys.cn/music/tencent/song/link?mid=' + encodeURIComponent(mid) + '&quality=' + lq, h, {timeoutMs: 5000});
    if (r.status !== 200) throw new Error('HTTP ' + r.status);
    var d = JSON.parse(r.body);
    if (Number(d.code) !== 0 || !d.data || !d.data.url) throw new Error(d.message || ('code ' + d.code));
    var u = String(d.data.url).replace(/^http:\/\//i, 'https://');
    return {url: u, headers: {'User-Agent': LX_UA}, quality: {id: /\.flac/i.test(u) ? 'flac' : q, label: /\.flac/i.test(u) ? '无损 FLAC' : q + 'K'}};
  }
  function xunhuisi() {
    var r = http.get('https://api.xunhuisi.store/API/QQMusic/Song.php?mid=' + encodeURIComponent(mid), {'User-Agent': LX_UA, Referer: 'https://api.xunhuisi.store/'}, {timeoutMs: 5000});
    if (r.status !== 200) throw new Error('HTTP ' + r.status);
    var d = JSON.parse(r.body);
    if (Number(d.code) !== 200 || !d.music_url) throw new Error(d.msg || ('code ' + d.code));
    return {url: d.music_url, headers: {'User-Agent': LX_UA}};
  }
  return lxPickAudio('QQ代理', [luoyue, xunhuisi], {id: q, label: q + 'K'});
}
// ---- platform wy: 网易云音乐 (from music-netease-ex.js) ----
HUB.wy = (function (env) {
// Bundled plugin from andyplayer, netease EX variant: same as netease.js but with a
// GD-studio public mirror pre-step that returns FLAC lossless for anonymous listeners
// before falling back to the official NetEase player API. The mirror is a third-party
// public service; when it fails or is rate-limited we silently fall back to the official path.
// Internal cookie helper; used by built-ins, not an independent importable plugin.
var configTools={mergeCookies:function(base,user){
  var pairs={},order=[];
  [base,user].forEach(function(value){String(value||'').replace(/^Cookie:\s*/i,'').replace(/[\r\n]+/g,';').split(';').forEach(function(raw){
    var part=raw.trim(),at=part.indexOf('=');if(at<=0)return;var key=part.slice(0,at).trim();if(!Object.prototype.hasOwnProperty.call(pairs,key))order.push(key);pairs[key]=part.slice(at+1).trim();
  });});
  return order.map(function(key){return key+'='+pairs[key];}).join('; ');
}};
var NE_HEADERS = {'User-Agent':'Mozilla/5.0',Referer:'https://music.163.com/','Content-Type':'application/x-www-form-urlencoded',Cookie:'os=pc; appver=2.9.7; NMTID=0'};
var GD_HEADERS = {'User-Agent':'Mozilla/5.0',Referer:'https://music.gdstudio.xyz/',Origin:'https://music.gdstudio.xyz','Accept':'application/json, text/plain, */*'};
function neForm(params){return Object.keys(params||{}).map(function(k){return encodeURIComponent(k)+'='+encodeURIComponent(String(params[k]));}).join('&');}
function neHeaders(){var headers={};Object.keys(NE_HEADERS).forEach(function(k){headers[k]=NE_HEADERS[k];});headers.Cookie=configTools.mergeCookies(headers.Cookie,env.get('cookie'));return headers;}
function neApi(path,params,post){
  var headers=neHeaders(),response=post?http.post('https://music.163.com'+path,neForm(params),headers):http.get('https://music.163.com'+path+(params?'?'+neForm(params):''),headers);
  if(response.status!==200)throw new Error('网易云 HTTP '+response.status+'，当前接口不可用或受限制');
  var value=JSON.parse(response.body);if(value.code!==200)throw new Error('网易云 '+value.code+'：'+(value.message||value.msg||'请求失败'));return value;
}
// GD-studio public mirror: returns {url,br,size} for netease lossless without login.
// Returns null on any failure (rate-limit / empty / non-200) so callers fall back.
function neMirrorLossless(songId){
  try{
    // public GD Studio instance (same endpoint the LXMusic aggregate sources use; the bare api.php now demands xbridge params)
    var url='https://music-api.gdstudio.xyz/api.php?use_xbridge3=true&loader_name=forest&need_sec_link=1&sec_link_scene=im&theme=light&types=url&source=netease&id='+encodeURIComponent(String(songId))+'&br=999';
    var response=http.get(url,GD_HEADERS);
    if(response.status!==200)return null;
    var value=JSON.parse(response.body);
    var dataUrl=String(value.url||'').trim();
    if(!/^https?:\/\//i.test(dataUrl))return null;
    var br=Number(value.br||0),size=Number(value.size||0);
    var isFlac=(dataUrl.toLowerCase().indexOf('.flac')>=0||br>=900);
    return {url:dataUrl,br:br,size:size,isFlac:isFlac};
  }catch(e){return null;}
}
// 网易云 LX-style fallback: outer mp3 (free songs, anonymous 128k) then the GD mirror. Used when the
// official API gives no url / a short trial, so free tracks still play without a cookie.
function lxWy(id, quality, song) {
  var hMobile = {'User-Agent': LX_UA, Referer: 'https://music.163.com/'};
  var q = quality === 'lossless' || quality === 'hires' ? 'lossless' : quality === 'high' || quality === '320k' ? '320k' : '128k';
  function gd() {
    var m = neMirrorLossless(id);
    if (!m || !m.url) throw new Error('镜像无地址');
    return {url: m.url, headers: {'User-Agent': 'Mozilla/5.0'}, quality: {id: 'lossless', label: '无损'}};
  }
  function outer() { // outer/url: 302 to the 128k mp3 for free songs, 302 to /404 (or HTML) for copyright / VIP ones
    var u = 'https://music.163.com/song/media/outer/url?id=' + encodeURIComponent(id) + '.mp3';
    var r = http.get(u, hMobile, {timeoutMs: 5000, followRedirects: false});
    var loc = r.headers && (r.headers.location || r.headers.Location);
    if (r.status >= 300 && r.status < 400 && loc && !/\/404(\?|$)|\/st\/download|\/m\/download/i.test(loc)) return {url: loc, headers: hMobile, quality: {id: '128k', label: '标准 128K'}};
    if (r.status === 200 && /audio\/mpeg|octet-stream/i.test(String((r.headers && r.headers['content-type']) || ''))) return {url: u, headers: hMobile, quality: {id: '128k', label: '标准 128K'}};
    throw new Error('无外链');
  }
  var list = q === '128k' ? [outer, gd] : [gd, outer];
  return lxPickAudio('网易云代理', list, {id: q, label: q === '128k' ? '标准 128K' : q});
}
function neArtist(values){return (values||[]).map(function(a){return a.name||'';}).filter(function(a){return !!a;}).join('/')||'未知歌手';}
function neAlbum(value,kind){return {id:kind+':'+value.id,title:value.name,artist:kind==='album'?neArtist(value.artists||(value.artist?[value.artist]:[])):(value.creator&&value.creator.nickname)||'',artwork:value.picUrl||value.coverImgUrl||'',description:value.description||'',count:Number(value.trackCount||value.size||0),extra:{kind:kind,id:String(value.id)}};}
function neSong(value){
  var album=value.al||value.album||{}, artists=value.ar&&value.ar.length?value.ar:value.artists, mapped={id:String(value.id),title:value.name,artist:neArtist(artists),album:album.name||'',artwork:album.picUrl||'',duration:Number(value.dt||value.duration||0),extra:{fee:value.fee||0,albumId:album.id||null}};
  if(album.id)mapped.albumRef=neAlbum(album,'album');return mapped;
}
function neParseUrl(text){
  var value=String(text||'').trim(), path=value.replace('/#/','/').replace('/#','/'), match;
  if((match=path.match(/(?:^|\/)\b(song|album|playlist)(?:\/|\?[^#]*\bid=)(\d+)/i)))return {kind:match[1].toLowerCase(),id:match[2]};
  throw new Error('请输入网易云 song/album/playlist 完整链接（含 id）');
}
function neLrcParse(text){var out=[];String(text||'').split(/\r?\n/).forEach(function(line){var re=/\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g,m,ts=[],end=0;while((m=re.exec(line))){var f=String(m[3]||'');while(f.length<3)f+='0';ts.push(Number(m[1])*60000+Number(m[2])*1000+Number(f));end=re.lastIndex;}var c=line.slice(end).trim();ts.forEach(function(t){out.push({time:t,text:c});});});out.sort(function(a,b){return a.time-b.time;});return out;}
function neStamp(ms){var m=Math.floor(ms/60000),s=Math.floor(ms/1000)%60,f=ms%1000;return '['+('0'+m).slice(-Math.max(2,String(m).length))+':'+('0'+s).slice(-2)+'.'+('00'+f).slice(-3)+']';}
function neLrcMerge(main,tr){var o=neLrcParse(main),t=neLrcParse(tr),used={},lines=[];if(!o.length)return null;o.forEach(function(l){lines.push(neStamp(l.time)+l.text);var n=-1,d=251;t.forEach(function(x,i){var e=Math.abs(x.time-l.time);if(!used[i]&&x.text&&e<d){n=i;d=e;}});if(n>=0){used[n]=true;if(t[n].text!==l.text)lines.push(neStamp(l.time)+t[n].text);}});return lines.join('\n');}
function neLyric(id){var data=neApi('/api/song/lyric',{id:id,lv:1,kv:1,tv:-1},false);return neLrcMerge(data.lrc&&data.lrc.lyric,data.tlyric&&data.tlyric.lyric);}
var NE_LEVELS=[{id:'standard',label:'标准'},{id:'higher',label:'较高'},{id:'exhigh',label:'极高 320K'},{id:'lossless',label:'无损'},{id:'hires',label:'Hi-Res'}];
var neAccountCache=null;
function neAccount(){
  var signature=crypto.md5(env.get('cookie')||'');if(neAccountCache&&neAccountCache.signature===signature&&Date.now()-neAccountCache.time<60000)return neAccountCache.account;
  var data=neApi('/api/nuser/account/get',null,false),account=null;
  if(data.account&&data.account.id&&data.profile)account={uid:data.account.id,name:data.profile.nickname||'网易云用户',avatar:data.profile.avatarUrl||'',vip:Number(data.profile.vipType||0)>0};
  neAccountCache={signature:signature,time:Date.now(),account:account};return account;
}
var plugin={
  id:'mm.music.netease-ex',name:'网易云音乐 (无损镜像)',version:'1.2.0',author:'andyplayer',description:'网易云 EX 版：在官方网易云源（mm.music.netease）基础上，无损/极高优先尝试 GD 音乐台公开镜像拿匿名 FLAC，失败自动回落到官方播放接口（登录后可达会员音质）。搜索/推荐/歌单/专辑/歌词与官方源一致。spec v3 线路：同一条歌在 GD 镜像 与 网易官方 两条线路间切换（默认无损走镜像，可手动选官方；镜像不可用时自动顺延到官方）。怪癖：镜像为第三方公开服务，可能限流或失效，此时静默回落到官方路径。',type:'music',searchTypes:['song','album','playlist'],
  userVariables:[{key:'cookie',name:'登录 Cookie',hint:'MUSIC_U=...; __csrf=...',secret:true,multiline:true}],
  login:{type:'webview',url:'https://music.163.com/',cookieDomains:['music.163.com','y.music.163.com']},
  onConfigChanged:function(){neAccountCache=null;},
  getUserInfo:function(){neAccountCache=null;var account=neAccount();return account?{name:account.name,avatar:account.avatar,vip:account.vip}:null;},
  getRecommendCategories:function(){var categories=[{id:'personalized',name:'推荐歌单'},{id:'toplist',name:'排行榜'}];try{if(neAccount())categories=categories.concat([{id:'daily',name:'每日推荐'},{id:'my_playlists',name:'我的歌单'}]);}catch(error){console.warn('登录状态暂不可用',String(error));}return categories;},
  recommend:function(page,category){
    if(category==='daily'||category==='my_playlists'){
      var account=neAccount();if(!account)throw new Error('需要登录，请在插件设置粘贴有效 Cookie');
      if(category==='my_playlists'){var playlists=neApi('/api/user/playlist',{uid:account.uid,limit:100,offset:(page-1)*100},false);return {items:[],albums:(playlists.playlist||[]).map(function(p){return neAlbum(p,'playlist');}),hasMore:!!playlists.more};}
      if(page!==1)return {items:[],hasMore:false};
      var daily;
      try{daily=neApi('/api/v3/discovery/recommend/songs',null,false);}catch(error){console.warn('每日推荐降级 v1',String(error));daily=neApi('/api/v1/discovery/recommend/songs',null,false);}
      return {items:((daily.data&&daily.data.dailySongs)||daily.recommend||[]).map(neSong),hasMore:false};
    }
    if(page!==1)return {items:[],albums:[],hasMore:false};var data=category==='toplist'?neApi('/api/toplist',null,false):neApi('/api/personalized/playlist',{limit:30},false);return {items:[],albums:(data.list||data.result||[]).map(function(p){return neAlbum(p,'playlist');}),hasMore:false};
  },
  search:function(keyword,page,type){
    var kind=type||'song',code=kind==='album'?10:kind==='playlist'?1000:1,data=neApi('/api/cloudsearch/pc',{s:keyword,type:code,limit:30,offset:(page-1)*30},true).result||{};
    var items=kind==='album'?(data.albums||[]).map(function(a){return neAlbum(a,'album');}):kind==='playlist'?(data.playlists||[]).map(function(p){return neAlbum(p,'playlist');}):(data.songs||[]).map(neSong);
    var count=Number(kind==='album'?data.albumCount:kind==='playlist'?data.playlistCount:data.songCount)||0;return {items:items,hasMore:page*30<count};
  },
  getAlbumInfo:function(album,page){
    var extra=album.extra||{}, updated, songs;
    if(extra.kind==='album'){var data=neApi('/api/v1/album/'+encodeURIComponent(extra.id),null,false);updated=neAlbum(data.album,'album');updated.count=(data.songs||[]).length;songs=(data.songs||[]).slice((page-1)*100,page*100).map(neSong);return {album:updated,items:songs,hasMore:page*100<updated.count};}
    var playlist=neApi('/api/v6/playlist/detail',{id:extra.id,n:100000,s:8},true).playlist;if(!playlist)throw new Error('歌单不存在或无法访问');
    updated=neAlbum(playlist,'playlist');var ids=(playlist.trackIds||[]).map(function(track){return String(track.id);});updated.count=ids.length;
    var batch=ids.slice((page-1)*100,page*100);if(!batch.length)return {album:updated,items:[],hasMore:false};
    var hydrated=neApi('/api/v3/song/detail',{c:JSON.stringify(batch.map(function(id){return {id:Number(id)};}))},true).songs||[],byId={};hydrated.forEach(function(song){byId[String(song.id)]=song;});
    songs=batch.map(function(id){return byId[id];}).filter(function(song){return !!song;}).map(neSong);
    return {album:updated,items:songs,hasMore:page*100<ids.length};
  },
  resolveUrl:function(text){
    var value=String(text||'').trim();
    if(/^https?:\/\/163cn\.tv\//i.test(value)){
      for(var i=0;i<5;i++){var response=http.get(value,NE_HEADERS,{followRedirects:false}),location=response.headers.location||response.headers.Location;
        if(!location)break;if(/^https?:\/\//i.test(location))value=location;else if(location.charAt(0)==='/')value=value.match(/^https?:\/\/[^/]+/i)[0]+location;else throw new Error('短链接返回无法识别的跳转地址');
        if(!/^https?:\/\/163cn\.tv\//i.test(value))break;
      }
    }
    var parsed=neParseUrl(value);
    if(parsed.kind==='song'){var songs=neApi('/api/v3/song/detail',{c:JSON.stringify([{id:Number(parsed.id)}])},true).songs||[];if(!songs.length)throw new Error('歌曲不存在');return {kind:'song',song:neSong(songs[0])};}
    return {kind:'album',album:{id:parsed.kind+':'+parsed.id,title:parsed.kind==='album'?'网易云专辑 '+parsed.id:'网易云歌单 '+parsed.id,extra:parsed}};
  },
  getQualities:function(){return NE_LEVELS;},
  // Spec v3 lines: two independent providers for the same song. Default (undefined lineId)
  // keeps the historical behaviour (GD mirror first when a lossless tier is requested).
  getLines:function(){return [{id:'official',label:'网易官方'},{id:'mirror',label:'GD 音乐台 · 镜像'},{id:'proxy',label:'第三方代理（VIP）'}];},
  getMediaSource:function(song,qualityId,lineId){
    if(lineId==='proxy'){var px=lxWy(song.id,qualityId,song);px.line={id:'proxy',label:'第三方代理（VIP）'};px.kind='audio';px.preview=false;return px;}
    var useMirror=lineId==='mirror'; // explicit mirror; unknown/undefined -> default below
    if(lineId==null||lineId===''){ // default: mirror first for a lossless/hires (or unspecified) request
      useMirror=(qualityId==='lossless'||qualityId==='hires'||!qualityId);
    }
    var mirrorTarget=null;
    if(useMirror){ // GD public mirror: anonymous FLAC for lossless; falls back to official when it fails
      mirrorTarget=neMirrorLossless(song.id);
      if(mirrorTarget&&mirrorTarget.isFlac){
        return {url:mirrorTarget.url,headers:{'User-Agent':'Mozilla/5.0'},quality:{id:'lossless',label:'无损'},mime:'audio/flac',preview:false,provider:'GD 音乐台 · 公开镜像',line:{id:'mirror',label:'GD 音乐台 · 镜像'}};
      }
      if(lineId==='mirror'&&!mirrorTarget){ // explicit mirror but it's unavailable -> no silent fallback
        throw new Error('GD 音乐台镜像不可用，请改用网易官方线路');
      }
    }
    var level=qualityId||'hires',data=neApi('/api/song/enhance/player/url/v1',{ids:JSON.stringify([Number(song.id)]),level:level,encodeType:'flac'},true).data||[];
    var source=data.filter(function(item){return String(item.id)===String(song.id);})[0];if(!source||source.code!==200||!source.url)throw new Error('网易云：该歌曲无版权或需要登录/会员（code '+(source?source.code:'无数据')+'）');
    var actual=source.level||level,quality=NE_LEVELS.filter(function(q){return q.id===actual;})[0]||{id:actual,label:actual};
    var preview=source.freeTrialInfo!==null&&source.freeTrialInfo!==undefined,trialSeconds=0;if(preview){console.warn('仅试听片段');trialSeconds=Math.round((Number(source.freeTrialInfo.end)||0)-(Number(source.freeTrialInfo.start)||0));quality={id:quality.id,label:'试听'+(trialSeconds>0?' '+trialSeconds+'s':'')};}
    return {url:source.url,headers:{'User-Agent':'Mozilla/5.0',Referer:'https://music.163.com/'},quality:quality,mime:source.type==='flac'?'audio/flac':source.type==='mp3'?'audio/mpeg':source.type==='m4a'?'audio/mp4':null,preview:preview,trial:preview,trialSeconds:trialSeconds,line:{id:'official',label:'网易官方'}};
  },
  getLyric:function(song){return neLyric(song.id);}
};

// ---- spec v2 (mmplayer-ex): normalise the getMediaSource result --------------------------------------
// Fields the host reads: url, kind, audioUrl, headers, backupUrls (quality / mime are informational).
// This plugin only returns audio, so kind is 'audio' and no audioUrl is used.
(function () {
  var raw = plugin.getMediaSource;
  if (typeof raw !== 'function') return;
  plugin.getMediaSource = function (song, qualityId, lineId) {
    var r = raw.call(plugin, song, qualityId, lineId);
    if (!r || typeof r !== 'object') return r;
    if (!r.kind) r.kind = 'audio';
    if (!r.quality) r.quality = {id: 'default', label: '默认'};
    if (!r.mime) {
      var ext = String(r.url || '').split('?')[0].split('.').pop().toLowerCase();
      r.mime = ext === 'flac' ? 'audio/flac' : ext === 'ogg' || ext === 'oga' ? 'audio/ogg' : ext === 'm4a' || ext === 'mp4' || ext === 'm4s' ? 'audio/mp4' : ext === 'wav' ? 'audio/wav' : ext === 'webm' ? 'audio/webm' : ext === 'aac' ? 'audio/aac' : 'audio/mpeg';
    }
    return r;
  };
})();
return plugin;
})(hubEnv('wy'));
// ---- platform kw: 酷我音乐 (from music-kuwo.js) ----
HUB.kw = (function (env) {
// Unofficial 酷我音乐 plugin (anonymous-first; optional cookie only forwarded in headers).
// Uses third-party public APIs that are unstable and may stop working at any time.
// Use at your own responsibility; see plugins/README.md.
var configTools={mergeCookies:function(base,user){
  var pairs={},order=[];
  [base,user].forEach(function(value){String(value||'').replace(/^Cookie:\s*/i,'').replace(/[\r\n]+/g,';').split(';').forEach(function(raw){
    var part=raw.trim(),at=part.indexOf('=');if(at<=0)return;var key=part.slice(0,at).trim();if(!Object.prototype.hasOwnProperty.call(pairs,key))order.push(key);pairs[key]=part.slice(at+1).trim();
  });});
  return order.map(function(key){return key+'='+pairs[key];}).join('; ');
}};
// Shared ES5 parsing helpers injected by AndyPlayer before each plugin; no network at initialization.
// Candidate matching/scoring is done by the host (LyricMatcher.kt), not here.
var lyricTools = (function() {
  function entities(value) {
    var text=String(value||''), named={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '};
    for(var pass=0;pass<2;pass++)text=text.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi,function(all,key){
      if(key.charAt(0)==='#'){var n=key.charAt(1).toLowerCase()==='x'?parseInt(key.slice(2),16):parseInt(key.slice(1),10);if(!isFinite(n)||n<0||n>1114111)return all;if(n<=65535)return String.fromCharCode(n);n-=65536;return String.fromCharCode(55296+(n>>10),56320+(n&1023));}
      return named[key.toLowerCase()];
    });
    return text;
  }
  function parseJson(value) {
    var text=String(value||'').replace(/^\uFEFF/,'').trim();
    if(text.charAt(0)!=='{'&&text.charAt(0)!=='['){var match=text.match(/^[\w.$]+\s*\(\s*([\s\S]*)\s*\)\s*;?$/);if(!match)throw new Error('非 JSON/JSONP 响应');text=match[1];}
    return JSON.parse(text);
  }
  function stamp(ms) {
    ms=Math.max(0,Math.round(ms));var minutes=Math.floor(ms/60000),seconds=Math.floor(ms/1000)%60,fraction=ms%1000;
    return '['+('0'+minutes).slice(-Math.max(2,String(minutes).length))+':'+('0'+seconds).slice(-2)+'.'+('00'+fraction).slice(-3)+']';
  }
  function parseLrc(text) {
    var offset=0, all=String(text||''), offsetRe=/\[offset:([+-]?\d+)\]/gi, offsetMatch;
    while((offsetMatch=offsetRe.exec(all)))offset=Number(offsetMatch[1]);
    var records=[];
    all.split(/\r?\n/).forEach(function(line){
      var re=/\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g, match, times=[],end=0;
      while((match=re.exec(line))){if(Number(match[2])>=60)continue;var fraction=String(match[3]||'');while(fraction.length<3)fraction+='0';times.push(Math.max(0,Number(match[1])*60000+Number(match[2])*1000+Number(fraction)+offset));end=re.lastIndex;}
      var content=line.slice(end).trim();times.forEach(function(time){records.push({time:time,text:content});});
    });
    return records.sort(function(a,b){return a.time-b.time;});
  }
  function merge(main,translation) {
    var originals=parseLrc(entities(main)), translated=parseLrc(entities(translation));
    if(!originals.length)return null;
    var used={}, lines=[];
    originals.forEach(function(line){
      lines.push(stamp(line.time)+line.text);
      var nearest=-1,diff=251;
      translated.forEach(function(t,index){var delta=Math.abs(t.time-line.time);if(!used[index]&&t.text&&delta<diff){nearest=index;diff=delta;}});
      if(nearest>=0){used[nearest]=true;if(translated[nearest].text!==line.text)lines.push(stamp(line.time)+translated[nearest].text);}
    });
    return lines.join('\n');
  }
  function pseudoJson(value) {
    var text=String(value||'').trim(), output='',i=0;
    while(i<text.length){
      var quote=text.charAt(i);
      if(quote==='\''||quote==='"'){
        i++;var str='',closed=false;
        while(i<text.length){var c=text.charAt(i++);if(c===quote){closed=true;break;}if(c==='\\'){
          if(i>=text.length)throw new Error('不完整的转义');var escaped=text.charAt(i++), map={n:'\n',r:'\r',t:'\t',b:'\b',f:'\f'};
          if(escaped==='u'){var hex=text.slice(i,i+4);if(!/^[0-9a-f]{4}$/i.test(hex))throw new Error('无效 Unicode 转义');str+=String.fromCharCode(parseInt(hex,16));i+=4;}else str+=Object.prototype.hasOwnProperty.call(map,escaped)?map[escaped]:escaped;
        }else str+=c;}
        if(!closed)throw new Error('不完整的字符串');output+=JSON.stringify(str);
      }else {
        var bare=text.slice(i).match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:/);
        if(bare){output+=JSON.stringify(bare[1])+':';i+=bare[0].length;}else {output+=quote;i++;}
      }
    }
    return JSON.parse(output);
  }
  function kuwoLrc(list) {
    return (list||[]).map(function(line){var seconds=Number(line.time);if(!isFinite(seconds)||seconds<0)return '';return entities(line.lineLyric||line.line_lyric||line.text||'').split(/\r?\n/).map(function(part){return stamp(seconds*1000)+part;}).join('\n');}).filter(function(line){return !!line;}).join('\n');
  }
  return {entities:entities,parseJson:parseJson,pseudoJson:pseudoJson,stamp:stamp,parseLrc:parseLrc,merge:merge,kuwoLrc:kuwoLrc};
})();
var KW_UA='Mozilla/5.0';
function kwHeaders(){var h={'User-Agent':KW_UA,Referer:'https://www.kuwo.cn/'},c=String(env.get('cookie')||'').replace(/^Cookie:\s*/i,'').replace(/[\r\n]+/g,'; ').trim();if(c)h.Cookie=configTools.mergeCookies('',c);return h;}
function kwGet(url,label){var r=http.get(url,kwHeaders());if(r.status!==200)throw new Error(label+' HTTP '+r.status);return r.body;}
function kwSong(s){
  var id=String(s.DC_TARGETID||s.MUSICRID||'').replace(/^MUSIC_/,''),pic=String(s.web_albumpic_short||'');
  return {id:id,title:lyricTools.entities(s.SONGNAME||s.NAME||''),artist:lyricTools.entities(s.ARTIST||'').replace(/&/g,'/')||'未知歌手',album:lyricTools.entities(s.ALBUM||''),
    artwork:pic?'https://img4.kuwo.cn/star/albumcover/'+pic.replace(/^\d+\//,'300/'):'',duration:Number(s.DURATION||0)*1000,extra:{pay:s.PAY||'',albumId:s.ALBUMID||''}};
}
var KW_QUALITIES=[{id:'flac',label:'无损 FLAC',br:'2000kflac'},{id:'320k',label:'极高 320K',br:'320kmp3'},{id:'192k',label:'较高 192K OGG',br:'192kogg'},{id:'128k',label:'标准 128K',br:'128kmp3'}];
function kwMobi(id,br){
  var body=kwGet('http://nmobi.kuwo.cn/mobi.s?f=web&source=kwplayercar_ar_6.0.0.9_B_jiakong_vh.apk&type=convert_url_with_sign&br='+br+'&rid='+encodeURIComponent(id),'酷我取链');
  var v=JSON.parse(body);if(Number(v.code)!==200)throw new Error('酷我取链 '+v.code+'：'+(v.msg||'失败'));
  var d=v.data||{};if(!d.url)throw new Error('酷我未返回播放地址（无版权或需要VIP）');return d;
}
function kwAnti(id){
  var v=JSON.parse(kwGet('https://antiserver.kuwo.cn/anti.s?type=convert_url3&rid='+encodeURIComponent(id)+'&format=mp3','酷我取链'));
  if(Number(v.code)!==200)throw new Error('酷我取链 '+v.code+'：'+(v.msg||'失败'));if(!v.url)throw new Error('酷我未返回播放地址（无版权或需要VIP）');
  return {url:v.url,bitrate:128,format:'mp3',type:0,duration:0};
}
function kwLyric(id){
  var urls=['https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=','https://kuwo.cn/openapi/v1/www/lyric/getlyric?musicId=','https://www.kuwo.cn/openapi/v1/www/lyric/getlyric?musicId='],last='';
  for(var i=0;i<urls.length;i++)try{
    var value=lyricTools.parseJson(kwGet(urls[i]+encodeURIComponent(id),'酷我歌词')),code=value.code===undefined?value.status:value.code;
    if(Number(code)!==200)throw new Error('接口状态 '+code);
    var data=value.data||{},text=typeof data.lyric==='string'?lyricTools.entities(data.lyric):lyricTools.kuwoLrc(data.lrclist||[]);
    if(lyricTools.parseLrc(text).length)return text;
    if(data.lrclist&&data.lrclist.length===0)return null;
    throw new Error('没有可识别的歌词数据');
  }catch(error){last=String(error);}
  throw new Error('酷我歌词当前接口不可用：'+last);
}
// 榜单推荐：目录接口免登录免加密，歌曲列表来自 bang/content 页面 data-music 内嵌 JSON。
function kwBangList(){
  var body=kwGet('https://wapi.kuwo.cn/api/pc/bang/list','酷我榜单目录'),value;
  try{value=JSON.parse(body);}catch(e){throw new Error('酷我榜单目录返回无法解析：'+e);}
  return value&&value.child?value.child:[];
}
function kwBangSong(dm){
  var id=String(dm.id||'').replace(/^MUSIC_/,''),name=lyricTools.entities(dm.name||''),artist=lyricTools.entities(dm.artist||'').replace(/&/g,'/')||'未知歌手';
  return {id:id,title:name,artist:artist,album:lyricTools.entities(dm.album||''),artwork:'',duration:Number(dm.song_duration||dm.duration||0)*1000,extra:{pay:dm.pay||''}};
}
var plugin={
  id:'mm.music.kuwo',name:'酷我音乐',version:'1.3.0',author:'AndyPlayer',description:'酷我音乐源：歌曲搜索，经车机接口按音质取链（无损 FLAC/320K/192K OGG/128K），歌词内置；推荐为榜单（官方/特色/场景/语言/全球排行榜），免登录免加密。可选 Cookie：在插件设置粘贴即可，可留空，仅转发到请求头。匿名不配置时一般能拿 128K–320K 完整播放（nmobi 车机接口），取链失败时降级 antiserver 128K。怪癖：周杰伦主专辑部分歌曲匿名只返回约 11 秒提示音，插件识别时长≤15 秒后报可读错误而不播提示音；无版权或需 VIP 的曲原样报错。',type:'music',
  userVariables:[{key:'cookie',name:'登录 Cookie（可选）',hint:'可留空；仅转发到请求头',secret:true,multiline:true}],
  search:function(keyword,page){
    var p=Math.max(1,Number(page)||1),body=kwGet('https://search.kuwo.cn/r.s?client=kt&all='+encodeURIComponent(keyword)+'&pn='+(p-1)+'&rn=20&vipver=1&newver=1&ft=music&cluster=0&strategy=2012&encoding=utf8&rformat=json&mobi=1','酷我搜索'),data;
    try{data=lyricTools.pseudoJson(body);}catch(e){throw new Error('酷我搜索返回无法解析：'+e);}
    var items=(data.abslist||[]).map(kwSong).filter(function(s){return !!s.id;}),total=Number(data.TOTAL)||0;
    return {items:items,hasMore:total?p*20<total:items.length>=20};
  },
  getRecommendCategories:function(){
    var groups=[];
    try{
      var list=kwBangList();
      (list||[]).forEach(function(group){
        var children=(group.child||[]).filter(function(b){return b.sourceid&&b.name;}).map(function(b){return {id:String(b.sourceid),name:lyricTools.entities(b.name)};});
        if(children.length)groups.push({id:'kw:'+group.id,name:lyricTools.entities(group.name||'榜单'),children:children});
      });
    }catch(error){console.warn('酷我榜单目录构建失败',String(error));}
    return groups;
  },
  recommend:function(page,categoryId){
    var sid=String(categoryId||'').replace(/^kw:/,'');
    if(!/^\d+$/.test(sid))throw new Error('酷我推荐需要榜单 id（getRecommendCategories 提供）');
    // 榜单歌曲：旧页面接口 www.kuwo.cn/bang/content 已失效（返回 500 错误页），改用 kbangserver 榜单服务。
    var p=Math.max(1,Number(page)||1),body=kwGet('http://kbangserver.kuwo.cn/ksong.s?from=pc&version=808&format=json&type=bang&data=content&id='+encodeURIComponent(sid)+'&pn='+p+'&rn=30','酷我榜单'),value;
    try{value=JSON.parse(body);}catch(e){throw new Error('酷我榜单返回无法解析：'+e);}
    var items=(value.musiclist||[]).map(kwBangSong).filter(function(s){return !!s.id;});
    return {items:items,hasMore:p*30<Number(value.num||items.length)};
  },
  getQualities:function(){return KW_QUALITIES.map(function(q){return {id:q.id,label:q.label};});},
  getMediaSource:function(song,qualityId){
    var start=0,i,tries=[],errors=[],got=null;
    for(i=0;i<KW_QUALITIES.length;i++)if(KW_QUALITIES[i].id===qualityId)start=i;
    tries=KW_QUALITIES.slice(start);
    for(i=0;i<tries.length&&!got;i++)try{
      var d=kwMobi(song.id,tries[i].br);
      if(Number(d.type)!==0||(Number(d.duration)>0&&Number(d.duration)<=15&&song.duration>30000)){errors.push('仅返回提示音/试听片段');break;}
      got=d;
    }catch(e){errors.push(String(e));break;}
    if(!got&&!errors.length)errors.push('无可用音质');
    if(!got&&errors[0].indexOf('提示音')<0)try{got=kwAnti(song.id);errors=[];}catch(e2){errors.push(String(e2));}
    if(!got)throw new Error('酷我无法播放：'+errors.join('；')+'（可能无版权或需要VIP）');
    var fmt=String(got.format||'mp3'),label=fmt==='flac'?'无损 FLAC':got.bitrate+'K '+fmt.toUpperCase();
    return {url:String(got.url),headers:{'User-Agent':KW_UA,Referer:'https://www.kuwo.cn/'},quality:{id:fmt==='flac'?'flac':got.bitrate+'k',label:label},
      mime:fmt==='flac'?'audio/flac':fmt==='ogg'?'audio/ogg':fmt==='aac'?'audio/mp4':'audio/mpeg',preview:false};
  },
  getLyric:function(song){return kwLyric(song.id);}
};
// spec v3 lines: 官方 (car API) and 第三方代理 (public LX-style mirrors, plays many VIP tracks anonymously).
plugin.getLines=function(){return [{id:'official',label:'酷我官方'},{id:'proxy',label:'第三方代理（VIP）'}];};
(function(){
  var raw=plugin.getMediaSource;if(typeof raw!=='function')return;
  plugin.getMediaSource=function(song,qualityId,lineId){
    if(lineId==='proxy'){var r=lxKw(song.id,qualityId,song);r.line={id:'proxy',label:'第三方代理（VIP）'};r.kind='audio';r.preview=false;return r;}
    try{return raw.call(plugin,song,qualityId);}
    catch(e){
      try{var f=lxKw(song.id,qualityId,song);f.line={id:'proxy',label:'第三方代理（VIP）'};f.kind='audio';f.preview=false;return f;}
      catch(e2){throw new Error(String(e.message||e)+'；'+String(e2.message||e2));}
    }
  };
})();

// ---- spec v2 (mmplayer-ex): normalise the getMediaSource result --------------------------------------
// Fields the host reads: url, kind, audioUrl, headers, backupUrls (quality / mime are informational).
// This plugin only returns audio, so kind is 'audio' and no audioUrl is used.
(function () {
  var raw = plugin.getMediaSource;
  if (typeof raw !== 'function') return;
  plugin.getMediaSource = function (song, qualityId) {
    var r = raw.call(plugin, song, qualityId);
    if (!r || typeof r !== 'object') return r;
    if (!r.kind) r.kind = 'audio';
    if (!r.quality) r.quality = {id: 'default', label: '默认'};
    if (!r.mime) {
      var ext = String(r.url || '').split('?')[0].split('.').pop().toLowerCase();
      r.mime = ext === 'flac' ? 'audio/flac' : ext === 'ogg' || ext === 'oga' ? 'audio/ogg' : ext === 'm4a' || ext === 'mp4' || ext === 'm4s' ? 'audio/mp4' : ext === 'wav' ? 'audio/wav' : ext === 'webm' ? 'audio/webm' : ext === 'aac' ? 'audio/aac' : 'audio/mpeg';
    }
    return r;
  };
})();
return plugin;
})(hubEnv('kw'));
// ---- platform kg: 酷狗音乐 (from music-kugou.js) ----
HUB.kg = (function (env) {
// Bundled plugin (mmplayer). Unofficial: uses third-party public Kugou web/mobile APIs that are unstable
// and may stop working at any time. Use at your own risk; see plugins/README.md.
// Works anonymously; the optional `cookie` setting (KugooID/kg_mid/token) is only forwarded as a header
// to m.kugou.com playInfo (where it can unlock VIP/higher quality); search, lyrics and rank hosts never receive it.
var KG_UA = 'Mozilla/5.0';
function kgHeaders(withCookie) {
  var h = {'User-Agent': KG_UA, Referer: 'https://www.kugou.com/'};
  var c = withCookie ? env.get('cookie') : '';
  if (c) h.Cookie = String(c).replace(/^Cookie:\s*/i, '').replace(/[\r\n]+/g, ';');
  return h;
}
function kgQuery(params) {
  return Object.keys(params).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(String(params[k])); }).join('&');
}
function kgGet(url, what, withCookie) {
  var r = http.get(url, kgHeaders(withCookie));
  if (r.status !== 200) throw new Error('酷狗' + what + ' HTTP ' + r.status + '，接口不可用或受限制');
  try { return JSON.parse(String(r.body).replace(/^\uFEFF/, '')); }
  catch (e) { throw new Error('酷狗' + what + '返回无法解析的数据'); }
}
function kgImg(u) { return String(u || '').replace('{size}', '400'); }
function kgSong(v) {
  var hash = v.FileHash || v.hash || '';
  var name = v.SongName || v.songname || '', artist = v.SingerName || '';
  var fn = v.FileName || v.filename || '';
  if (!artist && fn.indexOf(' - ') > 0) { artist = fn.split(' - ')[0]; if (!name) name = fn.slice(fn.indexOf(' - ') + 3); }
  if (!artist && v.authors) artist = v.authors.map(function (a) { return a.author_name; }).join('/');
  return {
    id: String(hash), title: name || fn, artist: artist || '未知歌手', album: v.AlbumName || '',
    artwork: kgImg(v.Image || v.album_sizable_cover || ''), duration: Number(v.Duration || v.duration || 0) * 1000,
    extra: {hash: hash, albumId: v.AlbumID || v.album_id || '', mixId: v.EMixSongID || v.MixSongID || ''}
  };
}
function kgQuality(rate) {
  rate = Number(rate) || 0;
  if (rate >= 900) return {id: 'sq', label: '无损'};
  if (rate >= 256) return {id: '320', label: '320K'};
  if (rate > 0) return {id: '128', label: '标准 ' + rate + 'K'};
  return {id: 'default', label: '标准'};
}
var plugin = {
  id:'mm.music.kugou', name: '酷狗音乐', version: '1.1.0', author: 'mmplayer',description:'酷狗音乐源：歌曲搜索、播放地址解析、歌词下载与内置榜单分类。可选 Cookie（KugooID=...; kg_mid=...; t=...，浏览器登录后从 F12 请求头复制）：仅随播放地址解析请求（m.kugou.com playInfo）转发，可解锁 VIP/更高音质；搜索、歌词、榜单请求不会收到它。匿名不配置时可播完整 128K 并带备用地址，榜单与歌词均可用；无版权或需 VIP 的曲报可读错误。怪癖：返回时长明显短于歌曲时标“试听”；接口受限时把错误码原样报出。', type: 'music', searchTypes: ['song'],
  userVariables: [{key: 'cookie', name: '登录 Cookie（可选）', hint: 'KugooID=...; kg_mid=...; t=...', secret: true, multiline: true}],
  search: function (keyword, page) {
    page = page || 1;
    var d = kgGet('https://songsearch.kugou.com/song_search_v2?' + kgQuery({keyword: keyword, page: page, pagesize: 30}), '搜索');
    if (d.error_code && d.error_code !== 0) throw new Error('酷狗搜索 ' + d.error_code + '：' + (d.error_msg || '请求失败'));
    var data = d.data || {}, list = data.lists || [], seen = {};
    var items = list.filter(function (v) { return v.FileHash && !seen[v.FileHash] && (seen[v.FileHash] = 1); }).map(kgSong);
    return {items: items, hasMore: page * 30 < (Number(data.total) || 0)};
  },
  getMediaSource: function (song) {
    var hash = (song.extra && song.extra.hash) || song.id;
    var d = kgGet('https://m.kugou.com/app/i/getSongInfo.php?' + kgQuery({cmd: 'playInfo', hash: hash}), '播放', true);
    var url = d.url || '';
    if (!url) {
      var priv = [];
      ['128privilege', '320privilege', 'sqprivilege', 'pay_type'].forEach(function (k) { if (d[k] !== undefined) priv.push(k + '=' + d[k]); });
      throw new Error('酷狗无法获取播放地址（errcode ' + (d.errcode !== undefined ? d.errcode : (d.status !== undefined ? d.status : '?')) +
        (d.error ? '：' + d.error : '') + (priv.length ? '；' + priv.join(' ') : '') + '），可能无版权或需要VIP');
    }
    var q = kgQuality(d.bitRate), len = Number(d.timeLength || 0), want = Number(song.duration || 0) / 1000;
    var preview = len > 0 && want > 0 && len < want - 5 && len < want * 0.8;
    if (preview) q = {id: q.id + '-trial', label: q.label + ' 试听'};
    var backups = [];
    (d.backup_url || []).forEach(function (u) { if (u && backups.indexOf(u) < 0) backups.push(u); });
    var res = {url: url, headers: {'User-Agent': KG_UA, Referer: 'https://www.kugou.com/'}, quality: q, mime: 'audio/mpeg', preview: preview};
    if (backups.length) res.backupUrls = backups;
    return res;
  },
  getLyric: function (song) {
    var hash = (song.extra && song.extra.hash) || song.id;
    var kw = song.artist && song.artist !== '未知歌手' ? song.artist + ' - ' + song.title : song.title;
    var s = kgGet('https://lyrics.kugou.com/search?' + kgQuery({ver: 1, man: 'yes', client: 'pc', keyword: kw, duration: song.duration || 0, hash: hash}), '歌词搜索');
    var c = (s.candidates || [])[0];
    if (!c) return null;
    var d = kgGet('https://lyrics.kugou.com/download?' + kgQuery({ver: 1, client: 'pc', id: c.id, accesskey: c.accesskey, fmt: 'lrc', charset: 'utf8'}), '歌词下载');
    if (!d.content) return null;
    return util.base64Decode(d.content).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  },
  getRecommendCategories: function () {
    var d = kgGet('https://m.kugou.com/rank/list&json=true', '榜单');
    var list = (d.rank && d.rank.list) || [];
    return list.filter(function (r) { return r.rankid; }).map(function (r) { return {id: String(r.rankid), name: r.rankname || String(r.rankid)}; });
  },
  recommend: function (page, category) {
    page = page || 1;
    var d = kgGet('https://m.kugou.com/rank/info/?' + kgQuery({rankid: category || 8888, page: page, json: 'true'}), '榜单');
    var s = d.songs || {}, list = s.list || [];
    var items = list.filter(function (v) { return v.hash; }).map(kgSong);
    var ps = Number(s.pagesize) || 30;
    return {items: items, hasMore: page * ps < (Number(s.total) || 0)};
  }
};

// ---- spec v2 (mmplayer-ex): normalise the getMediaSource result --------------------------------------
// Fields the host reads: url, kind, audioUrl, headers, backupUrls (quality / mime are informational).
// This plugin only returns audio, so kind is 'audio' and no audioUrl is used.
(function () {
  var raw = plugin.getMediaSource;
  if (typeof raw !== 'function') return;
  plugin.getMediaSource = function (song, qualityId) {
    var r = raw.call(plugin, song, qualityId);
    if (!r || typeof r !== 'object') return r;
    if (!r.kind) r.kind = 'audio';
    if (!r.quality) r.quality = {id: 'default', label: '默认'};
    if (!r.mime) {
      var ext = String(r.url || '').split('?')[0].split('.').pop().toLowerCase();
      r.mime = ext === 'flac' ? 'audio/flac' : ext === 'ogg' || ext === 'oga' ? 'audio/ogg' : ext === 'm4a' || ext === 'mp4' || ext === 'm4s' ? 'audio/mp4' : ext === 'wav' ? 'audio/wav' : ext === 'webm' ? 'audio/webm' : ext === 'aac' ? 'audio/aac' : 'audio/mpeg';
    }
    return r;
  };
})();
return plugin;
})(hubEnv('kg'));
// ---- platform tx: QQ音乐 (from music-qqmusic.js) ----
HUB.tx = (function (env) {
// QQ音乐 music plugin (anonymous-first; optional cookie unlocks VIP / higher quality).
// Uses unofficial third-party APIs that are unstable and may stop working at any time.
// Use at your own responsibility; see plugins/README.md.
var QQ_COOKIE='pgv_pvi=22038528; pgv_si=s3156287488; pgv_pvid=5535248600; yplayer_open=1; ts_last=y.qq.com/portal/player.html; ts_uid=4847550686; yq_index=0; qqmusic_fromtag=66; player_exist=1';
var QQ_UA='QQ%E9%9F%B3%E4%B9%90/54409 CFNetwork/901.1 Darwin/17.6.0 (x86_64)';
var QQ_TIERS=[
  {id:'flac',label:'无损 FLAC',prefix:'F000',ext:'.flac',size:'size_flac',mime:'audio/flac'},
  {id:'320',label:'极高 320K',prefix:'M800',ext:'.mp3',size:'size_320mp3',mime:'audio/mpeg'},
  {id:'192',label:'较高 AAC 192K',prefix:'C600',ext:'.m4a',size:'size_192aac',mime:'audio/mp4'},
  {id:'128',label:'标准 128K',prefix:'M500',ext:'.mp3',size:'size_128mp3',mime:'audio/mpeg'},
  {id:'96',label:'流畅 AAC 96K',prefix:'C400',ext:'.m4a',size:'size_96aac',mime:'audio/mp4'}
];
function qqCookie(){
  var pairs={},order=[];
  [QQ_COOKIE,env.get('cookie')].forEach(function(value){String(value||'').replace(/^Cookie:\s*/i,'').replace(/[\r\n]+/g,';').split(';').forEach(function(raw){
    var part=raw.trim(),at=part.indexOf('=');if(at<=0)return;var key=part.slice(0,at).trim();if(!Object.prototype.hasOwnProperty.call(pairs,key))order.push(key);pairs[key]=part.slice(at+1).trim();
  });});
  return order.map(function(key){return key+'='+pairs[key];}).join('; ');
}
function qqUin(){var m=qqCookie().match(/(?:^|; )(?:uin|wxuin|qqmusic_uin)=o?0*(\d+)/);return m?m[1]:'0';}
function qqHeaders(){return {'User-Agent':QQ_UA,Referer:'http://y.qq.com',Cookie:qqCookie(),'Content-Type':'application/json'};}
function qqJson(text){
  var s=String(text||'').replace(/^\uFEFF/,'').trim();
  if(s.charAt(0)!=='{'){var m=s.match(/^[\w.$]+\s*\(\s*([\s\S]*)\s*\)\s*;?$/);if(!m)throw new Error('QQ音乐返回了非 JSON 响应');s=m[1];}
  return JSON.parse(s);
}
function qqGet(url){var r=http.get(url,qqHeaders());if(r.status!==200)throw new Error('QQ音乐 HTTP '+r.status);return qqJson(r.body);}
function qqArtist(list){return (list||[]).map(function(a){return a.name||'';}).filter(function(a){return !!a;}).join('/')||'未知歌手';}
function qqSong(s){
  var album=s.album||{},mid=String(s.mid||s.songmid||''),amid=album.mid||s.albummid||'';
  return {id:mid,title:s.title||s.name||s.songname||'',artist:qqArtist(s.singer),album:album.name||s.albumname||'',
    artwork:amid?'https://y.gtimg.cn/music/photo_new/T002R300x300M000'+amid+'.jpg':'',duration:Number(s.interval||0)*1000,extra:{mediaMid:(s.file&&s.file.media_mid)||s.media_mid||''}};
}
function qqSearchNew(kw,page){
  var body={comm:{ct:'19',cv:'1859',uin:0,format:'json'},search:{module:'music.search.SearchCgiService',method:'DoSearchForQQMusicDesktop',param:{query:kw,num_per_page:20,page_num:page}}};
  var r=http.post('https://u.y.qq.com/cgi-bin/musicu.fcg',body,qqHeaders());
  if(r.status!==200)throw new Error('HTTP '+r.status);
  var d=qqJson(r.body),s=d.search;if(d.code!==0||!s||s.code!==0)throw new Error('接口返回 '+(s?s.code:d.code));
  var b=s.data&&s.data.body&&s.data.body.song,list=(b&&b.list)||[];
  var total=Number(s.data.meta&&s.data.meta.sum)||0;
  return {items:list.map(qqSong),hasMore:total?page*20<total:list.length>=20};
}
function qqSearchOld(kw,page){
  var d=qqGet('https://c.y.qq.com/soso/fcgi-bin/search_for_qq_cp?w='+encodeURIComponent(kw)+'&p='+page+'&n=20&format=json&inCharset=utf8&outCharset=utf-8');
  if(d.code!==0)throw new Error('QQ音乐搜索接口返回 '+d.code);
  var s=d.data&&d.data.song,list=(s&&s.list)||[];
  return {items:list.map(qqSong),hasMore:s&&s.totalnum?page*20<Number(s.totalnum):list.length>=20};
}
function qqRand(){var s='';for(var i=0;i<10;i++)s+=String(Math.floor(Math.random()*10));return s;}
function qqUniqueTiers(info){return QQ_TIERS.filter(function(t){var n=info&&info[t.size];return n===undefined||Number(n)>0;});}
function qqRankCategories(){
  var body={comm:{ct:'19',cv:'1859',uin:0,format:'json'},req_0:{module:'musicToplist.ToplistInfoServer',method:'GetAll',param:{}}};
  var r=http.post('https://u.y.qq.com/cgi-bin/musicu.fcg',body,qqHeaders());
  if(r.status!==200)throw new Error('HTTP '+r.status);
  var d=qqJson(r.body),r0=d.req_0;if(d.code!==0||!r0||r0.code!==0)throw new Error('QQ榜单目录返回 '+(r0?r0.code:d.code));
  return (r0.data&&r0.data.group)||[];
}
function qqRankSongDetail(songId){
  var body={comm:{ct:'19',cv:'1859',uin:0,format:'json'},req_0:{module:'music.pf_song_detail_svr',method:'get_song_detail_yqq',param:{song_id:songId,song_type:0}}};
  var d=qqGet('https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data='+encodeURIComponent(JSON.stringify(body)));
  var r0=d.req_0;if(d.code!==0||!r0||r0.code!==0)throw new Error('QQ歌曲详情返回 '+(r0?r0.code:d.code));
  var track=r0.data&&r0.data.track_info;if(!track)return null;
  var file=track.file||{},singer=(track.singer||[]).map(function(a){return a.name||'';}).filter(Boolean).join('/')||'未知歌手';
  var amid=track.album&&track.album.mid;
  return {id:String(track.mid||''),title:track.name||track.title||'',artist:singer,album:(track.album&&track.album.name)||'',
    artwork:amid?'https://y.gtimg.cn/music/photo_new/T002R300x300M000'+amid+'.jpg':'',duration:Number(track.interval||0)*1000,extra:{mediaMid:file.media_mid||''}};
}
var plugin={
  id:'mm.music.qqmusic',name:'QQ音乐',version:'1.2.0',author:'mmplayer',description:'QQ音乐源：歌曲搜索（新接口+旧接口降级）、五档音质（流畅 AAC 96K 至无损 FLAC）、歌词内置（原文+翻译合并）；推荐为榜单（巅峰/新歌/热歌等排行榜），免登录。可选 Cookie：可选 Cookie（如 uin=...; qqmusic_key=...，浏览器登录后从 F12 请求头复制，也可用内置 y.qq.com webview 登录）：解锁 VIP 歌曲与更高音质。匿名不配置时标准 128K 完整播放与歌词均可用；VIP 曲匿名会报可读错误（104003=VIP 歌曲需登录，101404=该音质需登录）。怪癖：取播放地址失败时把各档返回码拼进错误信息。',type:'music',searchTypes:['song'],
  userVariables:[{key:'cookie',name:'登录 Cookie（可选）',hint:'可留空；登录后可播放 VIP 歌曲/更高音质。例如 uin=...; qqmusic_key=...',secret:true,multiline:true}],
  login:{type:'webview',url:'https://y.qq.com/',cookieDomains:['qq.com','y.qq.com']},
  onConfigChanged:function(){},
  getQualities:function(){return QQ_TIERS.map(function(t){return {id:t.id,label:t.label};});},
  search:function(keyword,page,type){
    page=page||1;if(!String(keyword||'').trim())return {items:[],hasMore:false};
    try{var res=qqSearchNew(keyword,page);if(res.items.length||page>1)return res;}
    catch(error){console.warn('QQ 搜索降级',String(error));}
    return qqSearchOld(keyword,page);
  },
  getRecommendCategories:function(){
    var groups=[];
    try{
      var list=qqRankCategories();
      (list||[]).forEach(function(g){
        var children=(g.toplist||[]).filter(function(t){return t.topId&&t.title;}).map(function(t){return {id:String(t.topId),name:t.title};});
        if(children.length)groups.push({id:'qq:'+g.groupId,name:g.groupName||'榜单',children:children});
      });
    }catch(error){console.warn('QQ 榜单目录构建失败',String(error));}
    return groups;
  },
  recommend:function(page,categoryId){
    var topId=String(categoryId||'').replace(/^qq:/,'');
    if(!/^\d+$/.test(topId))throw new Error('QQ推荐需要榜单 id（getRecommendCategories 提供）');
    var offset=(Number(page)||1)-1,num=20;
    var body={detail:{module:'musicToplist.ToplistInfoServer',method:'GetDetail',param:{topId:Number(topId),offset:offset,num:num}}};
    var d=qqGet('https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data='+encodeURIComponent(JSON.stringify(body)));
    var det=d.detail;if(d.code!==0||!det||det.code!==0)throw new Error('QQ榜单歌曲返回 '+(det?det.code:d.code));
    var data=(det.data&&det.data.data)||{},songs=data.song||[],total=Number(data.totalNum||0);
    var items=[];
    songs.forEach(function(s){try{var song=qqRankSongDetail(s.songId);if(song&&song.id)items.push(song);}catch(e){console.warn('QQ榜单歌曲详情跳过',String(e));}});
    return {items:items,hasMore:total?offset+num<total:items.length>=num};
  },
  getMediaSource:function(song,qualityId){
    var mid=String(song.id),info=null;
    try{var dr=http.get('https://c.y.qq.com/v8/fcg-bin/fcg_play_single_song.fcg?songmid='+encodeURIComponent(mid)+'&platform=yqq&format=json',{'User-Agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',Referer:'http://y.qq.com'},{timeoutMs:5000});if(dr.status!==200)throw new Error('HTTP '+dr.status);var det=qqJson(dr.body);info=det.data&&det.data[0]&&det.data[0].file;}
    catch(error){console.warn('QQ 详情失败',String(error));}
    var mediaMid=(info&&info.media_mid)||(song.extra&&song.extra.mediaMid)||mid;
    var tiers=qqUniqueTiers(info),want=-1;
    QQ_TIERS.forEach(function(t,i){if(t.id===qualityId)want=i;});
    if(want>=0){tiers=tiers.filter(function(t){return QQ_TIERS.indexOf(t)>=want;});if(!tiers.length)tiers=QQ_TIERS.filter(function(t,i){return i>=want;});}
    if(!tiers.length)tiers=QQ_TIERS;
    var uin=qqUin();
    var data={req_0:{module:'vkey.GetVkeyServer',method:'CgiGetVkey',param:{guid:qqRand(),songmid:tiers.map(function(){return mid;}),filename:tiers.map(function(t){return t.prefix+mediaMid+t.ext;}),songtype:tiers.map(function(){return 0;}),uin:uin,loginflag:1,platform:'20'}}};
    var d=qqGet('https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&platform=yqq.json&needNewCode=0&data='+encodeURIComponent(JSON.stringify(data)));
    var r0=d.req_0;if(d.code!==0||!r0||r0.code!==0||!r0.data)throw new Error('QQ音乐取播放地址失败（返回码 '+(r0?r0.code:d.code)+'）');
    var infos=r0.data.midurlinfo||[],sips=(r0.data.sip||[]).filter(function(x){return !!x;}),codes=[];
    if(!sips.length)sips=['http://aqqmusic.tc.qq.com/'];
    for(var i=0;i<tiers.length;i++){
      var m=infos[i];if(!m){continue;}
      if(m.purl){
        var label=tiers[i].label;
        return {url:sips[0]+m.purl,backupUrls:sips.slice(1).map(function(s){return s+m.purl;}),headers:{'User-Agent':'Mozilla/5.0',Referer:'https://y.qq.com/'},quality:{id:tiers[i].id,label:label},mime:tiers[i].mime};
      }
      codes.push(tiers[i].id+':'+m.result);
    }
    throw new Error('QQ音乐无法获取播放地址（需登录/VIP 歌曲或无版权，返回码 '+(codes.join(', ')||'无')+'；104003=VIP歌曲需登录，101404=该音质需登录）。可在插件设置中填写可选的 QQ 音乐 Cookie。');
  },
  getLyric:function(song){
    var d=qqGet('https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid='+encodeURIComponent(String(song.id))+'&format=json&nobase64=1&g_tk=5381&inCharset=utf8&outCharset=utf-8');
    if(d.code!==0)throw new Error('QQ歌词接口 '+d.code);
    function dec(v){var t=String(v||'').replace(/&(#\d+|amp|quot|apos|lt|gt|nbsp);/gi,function(a,k){var n={amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '}[k.toLowerCase()];if(n)return n;return k.charAt(0)==='#'?String.fromCharCode(Number(k.slice(1))):a;});
      if(!/\[\d+:\d/.test(t)&&/^[A-Za-z0-9+/=\r\n]+$/.test(t)&&t.length)try{t=util.base64Decode(t);}catch(ignore){}return t;}
    function parse(text){var out=[];text.split(/\r?\n/).forEach(function(line){var re=/\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g,m,ts=[],end=0;
      while((m=re.exec(line))){var f=String(m[3]||'');while(f.length<3)f+='0';ts.push(Number(m[1])*60000+Number(m[2])*1000+Number(f));end=re.lastIndex;}
      var c=line.slice(end).trim();ts.forEach(function(t){out.push({time:t,text:c});});});return out.sort(function(a,b){return a.time-b.time;});}
    function stamp(ms){var mi=Math.floor(ms/60000),s=Math.floor(ms/1000)%60,f=ms%1000;return '['+('0'+mi).slice(-2)+':'+('0'+s).slice(-2)+'.'+('00'+f).slice(-3)+']';}
    var main=parse(dec(d.lyric)),tr=parse(dec(d.trans));
    if(!main.length)return null;
    var used={},lines=[];
    main.forEach(function(l){lines.push(stamp(l.time)+l.text);var n=-1,best=251;
      tr.forEach(function(t,i){var dl=Math.abs(t.time-l.time);if(!used[i]&&t.text&&dl<best){n=i;best=dl;}});
      if(n>=0){used[n]=true;if(tr[n].text!==l.text)lines.push(stamp(l.time)+tr[n].text);}});
    return lines.join('\n');
  }
};
// spec v3 lines: 官方 (vkey API) and 第三方代理 (public LX-style mirrors, plays many VIP tracks anonymously).
plugin.getLines=function(){return [{id:'official',label:'QQ音乐官方'},{id:'proxy',label:'第三方代理（VIP）'}];};
(function(){
  var raw=plugin.getMediaSource;if(typeof raw!=='function')return;
  plugin.getMediaSource=function(song,qualityId,lineId){
    if(lineId==='proxy'){var r=lxTx(song.id,qualityId,song);r.line={id:'proxy',label:'第三方代理（VIP）'};r.kind='audio';r.preview=false;return r;}
    try{return raw.call(plugin,song,qualityId);}
    catch(e){
      try{var f=lxTx(song.id,qualityId,song);f.line={id:'proxy',label:'第三方代理（VIP）'};f.kind='audio';f.preview=false;return f;}
      catch(e2){throw new Error(String(e.message||e)+'；'+String(e2.message||e2));}
    }
  };
})();

// ---- spec v2 (mmplayer-ex): normalise the getMediaSource result --------------------------------------
// Fields the host reads: url, kind, audioUrl, headers, backupUrls (quality / mime are informational).
// This plugin only returns audio, so kind is 'audio' and no audioUrl is used.
(function () {
  var raw = plugin.getMediaSource;
  if (typeof raw !== 'function') return;
  plugin.getMediaSource = function (song, qualityId) {
    var r = raw.call(plugin, song, qualityId);
    if (!r || typeof r !== 'object') return r;
    if (!r.kind) r.kind = 'audio';
    if (!r.quality) r.quality = {id: 'default', label: '默认'};
    if (!r.mime) {
      var ext = String(r.url || '').split('?')[0].split('.').pop().toLowerCase();
      r.mime = ext === 'flac' ? 'audio/flac' : ext === 'ogg' || ext === 'oga' ? 'audio/ogg' : ext === 'm4a' || ext === 'mp4' || ext === 'm4s' ? 'audio/mp4' : ext === 'wav' ? 'audio/wav' : ext === 'webm' ? 'audio/webm' : ext === 'aac' ? 'audio/aac' : 'audio/mpeg';
    }
    return r;
  };
})();
return plugin;
})(hubEnv('tx'));

// ---- hub ----------------------------------------------------------------------------------------------------
var HUB_ORDER = ['wy', 'kw', 'kg', 'tx'];
var HUB_NAMES = {wy: '网易云', kw: '酷我', kg: '酷狗', tx: 'QQ音乐'};
function hubErr(e) {return String((e && e.message) || e);}
function hubCopy(o) {var c = {}, k; for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) c[k] = o[k]; return c;}
function hubPrefix(src, it) { // module item / album -> hub item (ids carry the platform)
  var c = hubCopy(it);
  c.id = src + ':' + it.id;
  if (it.albumRef && it.albumRef.id != null) {c.albumRef = hubCopy(it.albumRef); c.albumRef.id = src + ':' + it.albumRef.id;}
  return c;
}
function hubSplit(id) {var s = String(id == null ? '' : id), i = s.indexOf(':'); return i > 0 && HUB[s.slice(0, i)] ? {src: s.slice(0, i), id: s.slice(i + 1)} : {src: 'wy', id: s};}
function hubStrip(o) { // hub item / album -> module item (+ which platform)
  var p = hubSplit(o && o.id), c = hubCopy(o || {});
  c.id = p.id;
  if (c.albumRef && c.albumRef.id != null) {c.albumRef = hubCopy(c.albumRef); c.albumRef.id = hubSplit(c.albumRef.id).id;}
  return {src: p.src, obj: c};
}
function hubNorm(s) {return String(s == null ? '' : s).toLowerCase().replace(/[\(（\[【].*?[\)）\]】]/g, '').replace(/[\s\u3000·•・:：,，.。!！?？'"“”‘’\-_~&\/]+/g, '');}
// Merge the platforms' result lists: round-robin, drop repeats of the same title + artist (earlier platform wins).
function hubMerge(lists) {
  var out = [], seen = {}, i = 0, more = true, j, it, key;
  while (more) {
    more = false;
    for (j = 0; j < lists.length; j++) {
      if (i >= lists[j].length) continue;
      more = true;
      it = lists[j][i];
      key = hubNorm(it.title) + '|' + hubNorm(it.artist);
      if (seen[key]) continue;
      seen[key] = 1;
      out.push(it);
    }
    i++;
  }
  return out;
}
function hubSrcOf(sourceId, dflt) {return HUB[sourceId] ? String(sourceId) : dflt;}
var plugin = {
  id: 'mm.music.hub', name: '音乐聚合', version: '1.1.0', author: 'MMPlayerEx',
  description: '常见音乐平台聚合（参考洛雪的音源列表）：网易云（含无损镜像）、酷我、酷狗、QQ音乐。VIP / 无版权歌：网易云 / 酷我 / QQ 音乐另有“第三方代理（VIP）”线路（参考热门洛雪自定义源的公开接口，匿名播放；官方线路失败时也会自动回退到它），酷狗暂无代理。在线页的“站点 / 平台”下拉选平台，也可选“聚合”同时搜索全部平台，按歌名 + 歌手去重后交错显示；歌曲 id 带平台前缀，播放器的“换源”会在其他平台按名字找同一首歌。推荐 / 榜单 / 专辑 / 歌单跟随所选平台（聚合时显示网易云的）。各平台的登录 Cookie 在设置里分别填写（可选，只转发到请求头，用于会员 / 高音质）。怪癖：全部是非官方第三方接口，随时可能失效；各平台音质档位不同，“音质”菜单按当前歌曲所属平台给出，选择按本插件统一记忆，不适用的档位会回落到该平台的最高可用。',
  type: 'music',
  userVariables: [
    {key: 'cookie_wy', name: '网易云 Cookie（可选）', hint: 'MUSIC_U=...; __csrf=...', secret: true, multiline: true},
    {key: 'cookie_kw', name: '酷我 Cookie（可选）', hint: '可留空；仅转发到请求头', secret: true, multiline: true},
    {key: 'cookie_kg', name: '酷狗 Cookie（可选）', hint: 'KugooID=...; kg_mid=...; t=...', secret: true, multiline: true},
    {key: 'cookie_tx', name: 'QQ音乐 Cookie（可选）', hint: 'uin=...; qqmusic_key=...', secret: true, multiline: true}
  ],
  onConfigChanged: function () {
    var i, m;
    for (i = 0; i < HUB_ORDER.length; i++) {m = HUB[HUB_ORDER[i]]; if (m && typeof m.onConfigChanged === 'function') m.onConfigChanged();}
  },
  getSources: function () {
    var out = [{id: 'all', label: '聚合（全部平台）'}], i;
    for (i = 0; i < HUB_ORDER.length; i++) out.push({id: HUB_ORDER[i], label: HUB_NAMES[HUB_ORDER[i]]});
    return out;
  },
  search: function (keyword, page, type, sourceId) {
    var kind = type || 'song', src = sourceId ? String(sourceId) : 'all', lists = [], more = false, errors = [], i, r, items, albums, k;
    if (HUB[src]) { // one platform
      r = HUB[src].search(keyword, page, kind) || {};
      return {items: (r.items || []).map(function (x) {return hubPrefix(src, x);}), albums: r.albums ? r.albums.map(function (x) {return hubPrefix(src, x);}) : undefined, hasMore: !!r.hasMore};
    }
    if (kind !== 'song') return plugin.search(keyword, page, kind, 'wy'); // albums / playlists: one platform (the first)
    for (i = 0; i < HUB_ORDER.length; i++) { // all platforms: partial results beat an error
      k = HUB_ORDER[i];
      try {
        r = HUB[k].search(keyword, page, 'song') || {};
        items = (r.items || []).map(function (x) {return hubPrefix(k, x);});
        if (items.length) lists.push(items);
        if (r.hasMore) more = true;
      } catch (e) {errors.push(HUB_NAMES[k] + '：' + hubErr(e));}
    }
    if (!lists.length && errors.length) throw new Error('全部平台搜索失败：' + errors.join('；'));
    return {items: hubMerge(lists), hasMore: more};
  },
  getRecommendCategories: function (sourceId) {
    var m = HUB[hubSrcOf(sourceId, 'wy')];
    return typeof m.getRecommendCategories === 'function' ? m.getRecommendCategories() : [];
  },
  recommend: function (page, category, sourceId) {
    var src = hubSrcOf(sourceId, 'wy'), r = HUB[src].recommend(page, category) || {};
    return {items: (r.items || []).map(function (x) {return hubPrefix(src, x);}), albums: r.albums ? r.albums.map(function (x) {return hubPrefix(src, x);}) : undefined, hasMore: !!r.hasMore};
  },
  getAlbumInfo: function (album, page) {
    var s = hubStrip(album), r = HUB[s.src].getAlbumInfo(s.obj, page) || {};
    if (r.album) r.album = hubPrefix(s.src, r.album);
    r.items = (r.items || []).map(function (x) {return hubPrefix(s.src, x);});
    return r;
  },
  resolveUrl: function (text) {
    var i, m, r, k;
    for (i = 0; i < HUB_ORDER.length; i++) {
      k = HUB_ORDER[i]; m = HUB[k];
      if (typeof m.resolveUrl !== 'function') continue;
      try {
        r = m.resolveUrl(text);
        if (r && r.song) r.song = hubPrefix(k, r.song);
        if (r && r.album) r.album = hubPrefix(k, r.album);
        if (r) return r;
      } catch (e) { /* not this platform's link */ }
    }
    throw new Error('无法识别的链接'); // host falls back to search
  },
  getQualities: function (song) {
    var s = hubStrip(song), m = HUB[s.src];
    return typeof m.getQualities === 'function' ? m.getQualities(s.obj) : [];
  },
  getLines: function (song) {
    var s = hubStrip(song), m = HUB[s.src];
    return typeof m.getLines === 'function' ? m.getLines(s.obj) : [];
  },
  getMediaSource: function (song, qualityId, lineId) {
    var s = hubStrip(song);
    return HUB[s.src].getMediaSource(s.obj, qualityId, lineId);
  },
  getLyric: function (song) {
    var s = hubStrip(song), m = HUB[s.src];
    return typeof m.getLyric === 'function' ? m.getLyric(s.obj) : '';
  }
};
