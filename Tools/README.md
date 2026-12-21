# Omi 桌面端与配套工具

[Windows 控制中心](Desktop/QUICK_START.md)通过 USB 或局域网连接 Omi，提供灯光控制、无线配对、Codex 任务监控和周额度显示。

| 目录 | 职责 | 依赖方向 |
|---|---|---|
| [Desktop](Desktop/README.md) | 界面、Python 后台、周额度查询、灯光回读、监控配置和打包 | 调用 DeviceBridge 和 CodexMonitor |
| [CodexMonitor](CodexMonitor/README.md) | Hook 采集、宿主关联、任务状态与前台待选问题判断 | 不依赖界面或设备传输 |
| [DeviceBridge](DeviceBridge/README.md) | USB/WSS、配对、能力协商、任务卡和设备会话 | 读取 CodexMonitor 状态 |
| [Repository](../CONTRIBUTING.md#每批执行) | 源码发布检查 | 开发时运行 |

## 选择入口

- 想连接实物或体验演示模式，请先看[快速开始](Desktop/QUICK_START.md)。
- 要排查“电脑已连接，任务页却没更新”，请按[监控诊断](CodexMonitor/README.md#监控诊断)分别检查 Hook、宿主进程和任务数据。
- 要开发其他客户端，请从[握手与确认](DeviceBridge/README.md#握手与确认--handshake-and-acknowledgements)及[无线配对](DeviceBridge/PAIRING.md)开始。
- 要检查提交内容，请从仓库根目录运行[公开文件检查](Repository/README.md)。

## 桌面应用

完整解压便携包后运行 `Omi.exe`。同目录的 `omi-device/` 提供后台及内置 Python 环境。开发者可按[构建说明](Desktop/README.md#源码结构与构建)运行 `Desktop/build_windows.ps1`，生成 `Desktop/release/<版本>/Omi-Windows-<版本>.zip`。

## 监控与本机数据

后台通过 `--collect-hook` 接收 Codex 事件。安装时备份并合并用户级 Hook，使用前请在 Codex 中审查并信任 Omi Hook。开启监控后，设备最多显示四张任务卡，详见[会话容量](CodexMonitor/README.md#会话容量)。

本机数据保存在 `%LOCALAPPDATA%/Omi/`。请妥善保管配对凭据、监控记录与备份。软件和素材的许可范围见[仓库首页](../README.md#许可与素材--license-and-assets)。
