<div align="center">

<h1>Omi</h1>

<p>桌面时钟 · 温湿度 · 可编程灯光 · Codex 任务与周额度</p>

<p><em>An ESP32-S3 desktop companion with a clock, environmental sensors,<br>15 RGB LEDs and a live Codex task display.</em></p>

<p>
  <img src="https://img.shields.io/badge/platform-Windows-0078D4" alt="桌面软件平台 Windows">
  <img src="https://img.shields.io/badge/hardware-ESP32--S3-orange" alt="硬件 ESP32-S3">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--2.0-green" alt="软件许可 GPL-2.0"></a>
</p>

<p>
  <a href="https://github.com/ZoeGet/Omi/releases/latest">上位机下载</a> ·
  <a href="Tools/Desktop/QUICK_START.md">使用指南</a> ·
  <a href="#可以做什么--features">功能介绍</a> ·
  <a href="Firmware/README.md">固件开发</a> ·
  <a href="#硬件资料--hardware-resources">硬件资料</a> ·
  <a href="CONTRIBUTING.md">参与贡献</a>
</p>

</div>

**Omi 是一款基于 ESP32-S3 的桌面摆件。** 平时，428 × 142 的屏幕显示时钟和温湿度。开启 Codex 监控后，短按 Function 就能查看哪些任务还在运行、哪些需要你回答。你可以手动设置 15 颗 RGB 灯的灯效，也可以让灯光随任务状态变化。

| 仪表盘 | Codex 任务页 |
| :---: | :---: |
| ![黑底仪表盘显示日期、时间、温湿度和电量](Docs/dashboard.png) | ![三个示例任务中一个等待操作，两个正在处理](Docs/tasks.png) |

两张图由固件绘制，读数、额度和任务标题均为示例。实物亮度及黑边观感会受 LCD 背光和面板装配影响。

## 开始使用 / Getting started

| 我想做什么 | 从这里开始 |
| --- | --- |
| 只用时钟和温湿度 | 长按 Power 开机。看到“配网中”后，用手机[连接配网热点](Tools/Desktop/QUICK_START.md#首次配网)。校时后显示 UTC+8 时间 |
| 用电脑控制灯光 | 用 USB 数据线连接，在 Windows 控制中心的“设备概览”选择串口，点击“连接设备”。[试用本地灯光](Tools/Desktop/QUICK_START.md#用-usb-连接和调灯)无需 Codex |
| 不接 USB 数据线控制 | 让电脑与设备加入可互通的局域网，长按 Function 约 3 秒，按屏幕上的 IP 和六位码[无线配对](Tools/Desktop/QUICK_START.md#无线连接与重新配对) |
| 查看任务与周额度 | 在电脑上[安装并确认监控组件](Tools/Desktop/QUICK_START.md#开启-codex-任务监控)，连接设备后开启“Codex 监控”，短按 Function 切页 |
| 没有硬件，先看看界面 | 在便携包的 `Omi` 目录运行 `./Omi.exe --demo`。模拟设备可用于体验界面，无法验证实物连接 |

**版本与获取方式**　本页对应 PCB_1、固件 `0.1.0` 和 Windows x64 控制中心 `1.0.2` 的仓库源码。已有便携包请看[快速开始](Tools/Desktop/QUICK_START.md)。公开下载以 [GitHub Releases](https://github.com/ZoeGet/Omi/releases) 中实际列出的版本和附件为准。要使用当前源码的全部功能，请按[桌面构建说明](Tools/Desktop/README.md#源码结构与构建)生成便携包。桌面程序和设备固件分别更新。

## 可以做什么 / Features

### 离开电脑也能用

- **黑底橘猫仪表盘**显示时间、日期、星期、温度和相对湿度。设备通过 Wi-Fi 联网校时，未同步时显示 `--:--`。温湿度由 AHT20 采集，采用[装壳补偿](Firmware/README.md#温湿度补偿说明--sensor-compensation)。
  - 温度不准时，可在 [aht20.h](Firmware/include/drivers/aht20.h#L34) 中调整对应版本的 `kTemperatureCalibrationOffsetC`。请先看[校准步骤与版本选择](Firmware/README.md#温湿度补偿说明--sensor-compensation)，修改后重新编译并烧录。
- **电量和供电**在两页都能看到。百分比是估算值，闪电表示检测到外接电源，不能据此判断是否充满。
- **开机灯光**为 50% 亮度的彩虹。设备另存上次应用的本地偏好，关灯和重新开机都不会覆盖它。日常固件 `omi` 支持持续点亮，诊断版 `omi-debug` 在首次亮灯 10 分钟后自动关灯。

### 连接 Windows 控制中心

本地模式支持常亮、彩虹、呼吸、往返跑马、中心扩散和关灯。彩虹自动变色，其他灯效可以选色。亮度百分比按设备允许的上限换算。桌面模型用于预览，“当前灯效”来自固件回读，实际发光仍需观察灯珠。

监控模式下，单个任务用两行以内的大字显示。多个任务按行排列，等待操作的任务优先入选，已有任务保留相对顺序。任务结束后其余行自动补位。电脑显示本周剩余额度和重置时间，设备只显示剩余百分比。

## 监控状态与隐私 / Monitoring and privacy

| 看到的提示 | 含义 |
| --- | --- |
| 红灯、黄灯、绿灯 | 默认分别对应运行、等待操作、空闲或结束。来源异常和会话离线也可能亮绿灯，请在 Codex 确认结果。五种状态都可单独设置灯效 |
| “暂无活动任务” | 收到了有效状态，目前没有运行或等待中的任务 |
| “无任务” | 暂无可用任务数据。检查连接、监控开关和 Hook 事件 |
| `0%` 或 `--%` | 前者表示周额度用尽，后者表示没有有效读数。开启监控后约每 5 分钟刷新，空闲时也可显示 |

USB 和无线监控同时有效时，USB 优先。USB 释放后，仍有效的无线监控可以接续。所有监控来源断开或超时后，监控灯光熄灭。若 Codex 结束事件丢失，任务可能继续显示，详见[状态判断与边界](Tools/CodexMonitor/README.md)。

**请留意屏幕上可见的聊天标题。** 任务屏会显示由本机标题索引生成的可读位图。设备不接收提示词、工具参数或回复正文。电脑会保存会话标识、工作目录、事件和宿主关联等元数据。分享日志或照片前请遮盖聊天标题、配对码、设备地址和个人路径。详见[本地数据与隐私](Tools/Desktop/QUICK_START.md#本地数据与隐私)。

### 监控会话数量限制

| 范围 | 限制 |
| --- | --- |
| 设备屏幕 | 最多四行活动任务；超过四个提示额外数量 |
| 当前监控视图 | 最多 16 条会话，包含运行、等待、未知及保留的最新结束记录。超限时提示来源异常 |
| 本机事件记录 | 独立存储，容量取决于磁盘空间。详见[会话容量](Tools/CodexMonitor/README.md#会话容量) |

## 硬件资料 / Hardware Resources

PCB_1 使用 **ESP32-S3-WROOM-1-N16R8**、NV3007 `142×428` LCD、AHT20、15 颗 WS2812B-2020-V6、Function 和 Power 两个按键及无源蜂鸣器。引脚及供电见[固件接线表](Firmware/README.md#引脚与供电)。

**公开原理图与 PCB_1 的接线有差异，请勿直接用于 PCB_1 投板。** 复刻前请阅读[板次与装配说明](Hardware/README.md)。

| 已公开资料 | 用途 |
| --- | --- |
| [原理图 PDF](Hardware/Schematic/Omi_Schematic.pdf) | 查看参考样板的电路连接 |
| [焊接照片](Hardware/Images/Welding.jpg) | 查看元件布局和安装方向 |

<details>
<summary>查看参考样板焊接照片</summary>

<img src="Hardware/Images/Welding.jpg" alt="Omi 参考样板 PCB 正反面焊接照片" width="520">

</details>

### 外壳模型 / Enclosure

| 零件 | STEP 文件 | 外形尺寸（X × Y × Z，单位 mm） |
| --- | --- | --- |
| 前盖 | [Omi_Front.step](Hardware/Enclosure/Omi_Front.step) | 89.00 × 44.29 × 14.90 |
| 后盖 | [Omi_Back.step](Hardware/Enclosure/Omi_Back.step) | 85.10 × 40.12 × 18.60 |

表中尺寸按单个零件在模型坐标轴上的最大跨度计算。打印或加工前，请结合实际电路板和屏幕复核开孔位置及装配间隙。

## 从源码构建 / Build from source

安装 Git 和 PlatformIO，在终端运行以下命令。最后一步只编译日常固件，不写入设备。

```powershell
git clone https://github.com/ZoeGet/Omi.git
cd Omi
pio run -d Firmware -e omi
```

首次烧录或更换板型前，请先核对[引脚、分区和烧录说明](Firmware/README.md#选择固件与烧录)。Windows 便携包使用独立的[构建流程](Tools/Desktop/README.md#源码结构与构建)。

## 目录与贡献 / Repository and contributions

| 目录 | 内容 |
| --- | --- |
| [Firmware](Firmware/README.md) | 正式版和诊断版固件、硬件驱动及构建说明 |
| [Hardware](Hardware/README.md) | 原理图、参考样板照片和[前盖、后盖的 STEP 模型](Hardware/Enclosure/) |
| [Tools/Desktop](Tools/Desktop/README.md) | Windows 界面、后台与便携包构建 |
| [Tools/CodexMonitor](Tools/CodexMonitor/README.md) | Hook 采集、宿主关联和状态判断 |
| [Tools/DeviceBridge](Tools/DeviceBridge/README.md) | USB/WSS 协议、配对、模拟及验证工具 |
| [Tools/Repository](Tools/Repository/README.md) | 源码发布检查 |

欢迎通过 Issue 报告问题或提交 Pull Request。请提供版本、设备/环境、复现步骤与预期结果，并对日志脱敏。测试、注释格式和提交范围见[贡献指南](CONTRIBUTING.md)。

## 许可与素材 / License and assets

项目软件许可见 [GPL-2.0 LICENSE](LICENSE)。第三方组件适用各自许可，详见[第三方说明](Tools/Desktop/THIRD_PARTY_NOTICES.md)。软件许可不涵盖角色形象的使用权。使用或分发相关图案与应用图标前，请单独核对授权，详见[图标说明](Tools/Desktop/src-tauri/icons/README.md)。
