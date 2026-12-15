# mmplayer-plugins

> 插件存放仓库（Plugin repository for **MMPlayer** / **MMPlayerEx**）。
> 本仓库的**插件代码不放在主分支**，而是存放在各应用对应的命名分支中。

## 插件分支

| 分支 | 适用应用 | 内容 |
|---|---|---|
| `mmplayer` | **MMPlayer**（音乐播放器） | 音乐类插件（在线音乐源、歌词源） |
| `mmplayer-ex` | **MMPlayerEx**（音乐 + 视频媒体播放器） | 音乐 + 视频类插件 |

- `main` 分支**不存放任何插件代码**，仅提供本说明。
- 后续如需新增应用分支，按其应用名新建命名分支即可。

## 使用

各应用通过其对应分支拉取插件：

```bash
# MMPlayer
git clone --branch mmplayer https://github.com/BBDXF/mmplayer-plugins.git

# MMPlayerEx
git clone --branch mmplayer-ex https://github.com/BBDXF/mmplayer-plugins.git
```

## 说明

插件代码存于独立命名分支，避免对仓库主体的干扰与违规扫描。
