# mmplayer-plugins

> 插件存放仓库（Plugin repository for **MMPlayer** / **MMPlayerEx**）。
> **已发布的插件代码不放在主分支**，而是存放在各应用对应的命名分支中；主分支只提供说明、规范和示例。

## 想写插件？

| 内容 | 位置 |
|---|---|
| **插件规范**（音频 / 视频 / 歌词：清单、条目与结果结构、`getMediaSource` 返回值、宿主行为、编写清单） | [`PLUGIN-SPEC.md`](PLUGIN-SPEC.md) |
| **示例**（音频 / 视频 / 歌词各一个可运行 demo，逐行注释） | [`examples/`](examples/) |
| 参考实现（B 站音频 / 视频插件等完整插件） | [`mmplayer-ex` 分支](https://github.com/BBDXF/mmplayer-plugins/tree/mmplayer-ex/plugins) |

一个插件就是一个自包含的 ES5 脚本，定义全局 `var plugin = { id, name, version, type, ...函数 }`：

```js
var plugin = {
  id: 'mm.music.demo', name: 'Demo', version: '1.0.0',
  type: 'music',                                   // 'music' | 'video' | 'lyrics'
  search: function (keyword, page, type) { return {items: [], hasMore: false}; },
  getMediaSource: function (item, qualityId) { return {url: 'https://...'}; }
};
```

## 插件分支

| 分支 | 适用应用 | 内容 |
|---|---|---|
| `mmplayer` | **MMPlayer**（音乐播放器） | 音乐类插件（在线音乐源、歌词源） |
| `mmplayer-ex` | **MMPlayerEx**（音乐 + 视频媒体播放器） | 音乐 + 视频 + 歌词插件 |

- `main` 分支**不存放已发布的插件**，只有本说明、规范与示例。
- 后续如需新增应用分支，按其应用名新建命名分支即可。

## 使用

各应用通过其对应分支拉取插件：

```bash
# MMPlayer
git clone --branch mmplayer https://github.com/BBDXF/mmplayer-plugins.git

# MMPlayerEx
git clone --branch mmplayer-ex https://github.com/BBDXF/mmplayer-plugins.git
```

MMPlayerEx 的插件页也有“官方插件仓库”按钮，可一键安装 `mmplayer-ex` 分支里的插件。

## 说明

插件代码存于独立命名分支，避免对仓库主体的干扰与违规扫描。示例插件的 id 以 `example.` 开头，默认停用，不属于发布插件。
