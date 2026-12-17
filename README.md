# mmplayer-plugins

> 插件存放仓库（Plugin repository for **MMPlayer** / **MMPlayerEx**）。
> 已发布的插件代码不放在主分支，而是存放在各应用对应的命名分支中；主分支提供说明、规范和示例。

## 规范与示例

| 内容 | 位置 |
|---|---|
| **插件规范**（音频 / 视频 / 歌词：清单、条目与结果结构、`getMediaSource` 返回值、宿主行为） | [`PLUGIN-SPEC.md`](PLUGIN-SPEC.md) |
| **示例**（音频 / 视频 / 歌词各一个可运行 demo，逐行注释） | [`examples/`](examples/) |

一个插件就是一个自包含的 ES5 脚本，定义全局 `var plugin = { id, name, version, type, ...函数 }`：

```js
var plugin = {
  id: 'mm.music.demo', name: 'Demo', version: '1.0.0',
  type: 'music',                                   // 'music' | 'video' | 'lyrics'
  search: function (keyword, page, type) { return {items: [], hasMore: false}; },
  getMediaSource: function (item, qualityId) { return {url: 'https://...'}; }
};
```

## 说明

- `main` 分支不存放已发布的插件，只有本说明、规范与示例。
- 插件代码存于独立命名分支，避免对仓库主体的干扰与违规扫描。
- 示例插件的 id 以 `example.` 开头，默认停用，不属于发布插件。
