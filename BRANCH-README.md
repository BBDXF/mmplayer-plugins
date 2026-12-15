# mmplayer-plugins · `mmplayer-ex` 分支

> 本分支存放 **MMPlayerEx**（音乐 + 视频混合媒体播放器）的插件。
> MMPlayerEx 在 MMPlayer 基础上扩展视频播放能力，因此本分支以 MMPlayer 的音乐插件为基础，
> 并将在其中加入**视频类插件**（如 Bilibili 视频流等）。

## 插件

| 插件 | id | 类型 | 说明 |
|---|---|---|---|
| `music-*.js` | `mm.music.*` | music | 继承自 MMPlayer 的音乐插件（24 个） |
| `video-*.js`（规划中） | `mm.video.*` | video | MMPlayerEx 视频类插件（待加入） |

## 使用

MMPlayerEx 通过本分支拉取插件：

```bash
git clone --branch mmplayer-ex https://github.com/BBDXF/mmplayer-plugins.git
```

插件代码存于独立命名分支，避免对仓库主体的干扰与违规扫描。
